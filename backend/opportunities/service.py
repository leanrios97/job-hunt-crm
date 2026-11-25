"""The opportunities pipeline: fetch, deduplicate, filter, score, store, notify; and the
inbox actions (save, dismiss, restore, apply)."""

import datetime as dt
import logging
import time
import traceback
from collections import Counter, namedtuple
from dataclasses import dataclass, field
from decimal import Decimal

from django.conf import settings
from django.db import DatabaseError, IntegrityError, transaction
from django.utils import timezone

from resume import services as resume
from tracker import services as tracker
from tracker.models import notify_new_opportunities

from . import (
    analysis, apify_linkedin, apify_posts, dismissals, getonboard, matching, post_analysis, repositories, rules,
    tunables,
)
from .links import comparable_url
from .models import FetchRun, Opportunity, SearchPreferences, Source, max_age_days, recency_cutoff

logger = logging.getLogger(__name__)

# New postings at or above this rule score ring the bell. The UI colors scores with these
# thresholds too (the summary sends them): high from HIGH_SCORE, medium from MEDIUM_SCORE.
HIGH_SCORE = 70
MEDIUM_SCORE = 40
# A whole run (every keyword, every page) stops reading the source after this long. The
# "Search now" request waits for it, so it stays well below nginx's 300 s proxy timeout.
RUN_BUDGET_SECONDS = 90
# Hard wall-clock budget of a whole "Search now" request (Get on Board + LinkedIn), below the
# 300 s proxy_read_timeout of frontend/nginx.conf and the backend worker timeout.
MANUAL_BUDGET_SECONDS = 270
# Not worth starting a LinkedIn run that the budget would abort almost at once.
LINKEDIN_MIN_SECONDS = 30
# The posts source reads posts with Claude after its Apify run: that work must also end inside the
# "Search now" request (minus this margin) and, for the scheduler, before RUN_STALE_MINUTES.
POSTS_EXTRACTION_MARGIN_SECONDS = 5
POSTS_SCHEDULED_DEADLINE_SECONDS = 480
# Posts look back a day only when the last good posts run is this recent.
POSTS_RECENT_RUN = dt.timedelta(hours=48)
# A run still open after this long was killed mid-way: it no longer blocks a new one.
RUN_STALE_MINUTES = settings.OPPORTUNITY_RUN_STALE_MINUTES
# The scheduler checks every hour; a successful run counts as "today's" within this slack.
DUE_SLACK = dt.timedelta(hours=1)
# After a run that did not succeed, the scheduler tries again no sooner than this (at most
# once per hourly check). After a 429, also no sooner than the source's Retry-After.
RETRY_BACKOFF = dt.timedelta(hours=1)

# Applications created from the inbox use the catalog source with the posting's source key
# ("getonboard" is seeded by migration 0002, "linkedin" by the built-in catalog).
# Status of an application created from the inbox: the user still has to send it.
DRAFT_STATUS_KEY = "draft"
UNKNOWN_COMPANY = "Unknown company"
# FetchRun.error is a TextField: an unexpected error's text is cut here to keep it readable.
MAX_ERROR_CHARS = 500
# How much of an unreadable job payload the log shows.
LOG_SNIPPET_CHARS = 200


class RunInProgress(Exception):
    """Another run started a moment ago and has not finished."""


class InvalidTransition(Exception):
    """The action does not apply to the opportunity's status."""


def fetch_interval():
    return dt.timedelta(hours=settings.OPPORTUNITY_FETCH_INTERVAL_HOURS)


def is_too_old(published_at, now=None, days=None):
    """Whether a posting published at `published_at` is outside the recency window (`days` when the
    caller already read it). No date is unknown, not old: such a posting is kept (its effective
    date is when it was fetched)."""
    return published_at is not None and published_at < recency_cutoff(now, days)


def scheduled_due_at(source, now=None):
    """When the scheduler may next run `source` (a Source key), or None when it may run right away
    (it never ran, or its wait is over). The scheduler's own rules (is_due, _apify_due), read only:
    the daily interval after a good run, the retry backoff after a failed one."""
    now = now or timezone.now()
    last = repositories.latest_run(source)
    if last is None:
        return None
    if source == Source.GETONBOARD:
        success = repositories.last_success_started_at(source)
        bounds = []
        if success is not None:
            bounds.append(success + fetch_interval() - DUE_SLACK)
        if not last.ok:
            bounds.append(_retry_not_before(last))
        due_at = max(bounds, default=None)
    elif last.ok or last.fetched_count > 0:
        due_at = last.started_at + fetch_interval() - DUE_SLACK
    else:
        backoff = last.started_at + dt.timedelta(minutes=settings.APIFY_FAILURE_BACKOFF_MINUTES)
        due_at = max(backoff, last.retry_at) if last.retry_at else backoff
    return due_at if due_at is not None and due_at > now else None


def _retry_not_before(run):
    """When the scheduler may try again after `run`, which did not succeed."""
    earliest = run.started_at + RETRY_BACKOFF
    return max(earliest, run.retry_at) if run.retry_at else earliest


def is_due(now=None):
    """Whether the scheduled run should happen now.

    Only a successful run counts toward the daily interval. After a failed, partial, stale
    or rate limited one the next hourly check tries again, but no sooner than RETRY_BACKOFF
    after it started (or its retry_at, after a 429).
    """
    if not repositories.load_preferences().enabled:
        return False
    now = now or timezone.now()
    close_stale_runs(now)
    # Only Get on Board runs drive the schedule: a LinkedIn run never makes the day "done".
    last_success = repositories.last_success_started_at(Source.GETONBOARD)
    if last_success is not None and now - last_success < fetch_interval() - DUE_SLACK:
        return False
    last = repositories.latest_run(Source.GETONBOARD)
    return last is None or last.ok or now >= _retry_not_before(last)


def fetch_due(clock=time.monotonic):
    """The scheduler's run: each source is judged on its own, so one source being not due, in
    progress, failed or backing off never holds the others back. Returns the Get on Board, the
    LinkedIn jobs and the LinkedIn posts FetchRun that ran, each None when it did not (not due,
    skipped or already open)."""
    if not repositories.load_preferences().enabled:
        return None, None, None
    getonboard_run = None
    if is_due():
        try:
            getonboard_run = _fetch_getonboard(FetchRun.Trigger.SCHEDULED, clock)
        except RunInProgress:
            pass
    return (
        getonboard_run,
        _isolated(_fetch_linkedin, "LinkedIn", FetchRun.Trigger.SCHEDULED, clock),
        _isolated(_fetch_posts, "LinkedIn posts", FetchRun.Trigger.SCHEDULED, clock),
    )


def fit_to_fields(model, values):
    """`values` with every string cut to its `model` field's max_length (fields without one,
    like TextField, are left whole). Keeps the limits in the models, not in literals here."""
    fitted = {}
    for name, value in values.items():
        max_length = getattr(model._meta.get_field(name), "max_length", None)
        fitted[name] = value[:max_length] if isinstance(value, str) and max_length else value
    return fitted


def clean_keywords(prefs):
    """The preferences' keywords, trimmed, without blank or non-text entries."""
    return [k.strip() for k in prefs.keywords if isinstance(k, str) and k.strip()]


def cv_skills():
    """The master CV's skill names, the vocabulary of the "cv_skills" reason."""
    return resume.skill_names()



STALE_ERROR = "The run stopped before finishing (its process ended or was killed)."


def close_stale_runs(now=None):
    """Closes the runs still open RUN_STALE_MINUTES after they started. Returns how many."""
    now = now or timezone.now()
    cutoff = now - dt.timedelta(minutes=RUN_STALE_MINUTES)
    return repositories.close_stale_runs(
        cutoff, finished_at=now, ok=False, error_code=FetchRun.ErrorCode.STALE, error=STALE_ERROR
    )


def _start_run(trigger, source=Source.GETONBOARD, billed_items=0):
    """Inserts the run's open row; the one_open_run_per_source constraint is the lock. An Apify run
    is born with its provisional `billed_items` (the most it may be billed), in the same insert, so
    a process killed mid-run leaves its spend recorded; `_finish` replaces it with the real figure."""
    close_stale_runs()
    try:
        return repositories.create_run(trigger=trigger, source=source, billed_items=billed_items)
    except IntegrityError as exc:
        raise RunInProgress() from exc


# What a run counted: still worth saving on a run that close_stale_runs closed in the meantime.
_COUNTER_FIELDS = ("fetched_count", "billed_items", "new_count", "filtered_count", "high_score_count", "rejected_by_rule")


def _finish(run, **fields):
    """Closes the open run with `fields`. The update only touches a row that is still open: a run
    that close_stale_runs already closed (its process was slow, not dead) keeps its STALE status and
    only gets the counters, which are still true (and billed_items the real figure, not the
    provisional one)."""
    now = timezone.now()
    for name, value in fields.items():
        setattr(run, name, value)
    run.finished_at = now
    if repositories.finish_run_if_open(run.pk, finished_at=now, **fields):
        return run
    logger.warning("Run %s was already closed (stale) when it finished: only its counters were updated.", run.pk)
    counters = {name: value for name, value in fields.items() if name in _COUNTER_FIELDS}
    if counters:
        repositories.update_run(run.pk, **counters)
    run.refresh_from_db()
    return run


@dataclass
class _Reading:
    """What the source returned for every keyword, and why reading stopped early, if it did."""

    postings: dict = field(default_factory=dict)  # external_id -> normalized posting
    errors: list = field(default_factory=list)
    timed_out: bool = False
    rate_limited: getonboard.RateLimited | None = None
    returned: int = 0  # Apify only: items the source really returned (FetchRun.fetched_count)
    billed: int = 0  # Apify only: items Apify bills (returned, plus the maximum of a run that failed)
    unreached: list = field(default_factory=list)  # LinkedIn only: keywords never started this run


def _read_source(prefs, deadline, clock):
    remote = prefs.work_modes == ["remote"] or None
    reading = _Reading()
    now = timezone.now()
    days = max_age_days(prefs)
    for keyword in prefs.keywords:
        try:
            jobs = getonboard.search(keyword, remote=remote, deadline=deadline, clock=clock)
        except getonboard.RateLimited as exc:
            # The source asked to slow down: the other keywords wait for the next run.
            logger.warning("Get on Board rate limited the search for %r (Retry-After %s)", keyword, exc.retry_after)
            reading.errors.append(f"{keyword}: {exc}")
            reading.rate_limited = exc
            break
        except getonboard.SourceError as exc:
            logger.warning("Get on Board search for %r failed: %s", keyword, exc)
            reading.errors.append(f"{keyword}: {exc}")
            continue
        except getonboard.DeadlineReached as exc:
            jobs, reading.timed_out = exc.partial, True
        for raw in jobs:
            try:
                posting = getonboard.normalize(raw)
            except (KeyError, TypeError, ValueError, AttributeError):
                logger.warning("Skipped an unreadable Get on Board job: %r", str(raw)[:LOG_SNIPPET_CHARS])
                continue
            if is_too_old(posting["published_at"], now, days):
                # Outside the recency window: never stored, scored, counted or notified.
                continue
            reading.postings.setdefault(posting["external_id"], posting)
        if reading.timed_out:
            break
    return reading


def _error_code(reading):
    if reading.rate_limited:
        return FetchRun.ErrorCode.RATE_LIMITED
    if reading.timed_out:
        return FetchRun.ErrorCode.TIME_BUDGET
    return FetchRun.ErrorCode.SOURCE_ERROR if reading.errors else ""


def _retry_at(reading, now):
    """After a 429: Retry-After, but never sooner than RETRY_BACKOFF."""
    if not reading.rate_limited:
        return None
    wait = dt.timedelta(seconds=reading.rate_limited.retry_after or 0)
    return now + max(wait, RETRY_BACKOFF)


# Hiring posts are judged later (before the model reads them, see post_analysis.process), once the
# author's text and the extracted company are known; their rows are stored dismissed.
RULES_RUN_LATER = frozenset({Source.LINKEDIN_POST})
# A rejected job is stored (dismissed, hidden, restorable, with the evidence of the rule) so that
# dedup excludes it next run and a wrong rejection can be seen and restored in one click. For
# LinkedIn it also keeps the actor's skip list honest: Apify bills every item it returns, rejected
# or not. Get on Board is free, but the detector can be wrong and a silently lost job is the worst
# failure, so it is stored too.
STORE_REJECTED = frozenset({Source.GETONBOARD, Source.LINKEDIN})
# How much of a rejected job's description is kept (enough to restore it and judge it by eye).
REJECTED_DESCRIPTION_CHARS = 1000

Screened = namedtuple("Screened", "new filtered rejected rule_errors")


def _candidates(postings, prefs, source=Source.GETONBOARD):
    """Screened(new opportunities, filtered, rejected, rule_errors) of postings not seen before.

    `new` holds the unsaved rows to insert; for a source in STORE_REJECTED it also holds the
    rejected ones (already dismissed). `filtered` counts everything the filters and the rules
    dropped, `rejected` is a Counter per rule reason and `rule_errors` the postings the rules could
    not evaluate (kept, level unknown)."""
    known = repositories.known_external_ids(source, postings)
    tracked = {comparable_url(u) for u in tracker.tracked_job_urls()}
    skills = cv_skills()
    new, filtered, rule_errors = [], 0, 0
    rejected = Counter()
    for external_id, posting in postings.items():
        if external_id in known or comparable_url(posting["url"]) in tracked:
            continue
        if not matching.passes_filters(posting, prefs):
            filtered += 1
            continue
        # What the posting requires, stored on every row so the UI can show it.
        screening = rules.screen(posting, prefs)
        rule_errors += screening.failed
        posting = {**posting, "english_level": screening.level}
        reason = None if source in RULES_RUN_LATER else screening.reason
        fields = fit_to_fields(Opportunity, {k: v for k, v in posting.items() if k != "remote_modality"})
        if reason:
            filtered += 1
            rejected[reason] += 1
            if source in STORE_REJECTED:
                fields["description"] = fields.get("description", "")[:REJECTED_DESCRIPTION_CHARS]
                new.append(Opportunity(
                    source=source, **dismissals.dismissed_fields(reason), rule_evidence=screening.evidence, **fields,
                ))
            continue
        score, reasons = matching.score(posting, prefs, skills)
        new.append(Opportunity(source=source, score=score, reasons=reasons, **fields))
    if rejected:
        logger.info(
            "%s: %s postings rejected by the exclusion rules (%s)", source, sum(rejected.values()),
            ", ".join(f"{reason}={count}" for reason, count in sorted(rejected.items())),
        )
    if rule_errors:
        logger.warning("%s: %s postings could not be evaluated by the exclusion rules (rule_errors=%s)", source, rule_errors, rule_errors)
    return Screened(new, filtered, rejected, rule_errors)


@transaction.atomic
def _insert(candidates):
    """The candidates this run actually inserted.

    Each insert is its own savepoint: a row another writer stored after `_candidates` looked
    (unique_opportunity_per_source) is skipped and never counted or notified. bulk_create
    with ignore_conflicts would hide which rows were skipped.
    """
    inserted = []
    for opportunity in candidates:
        if not repositories.insert_opportunity(opportunity):
            logger.info("Opportunity %s was stored by another writer first", opportunity.external_id)
            continue
        inserted.append(opportunity)
    return inserted


def _notify(high):
    """The bell is best effort: a failure here never turns a good run into an error."""
    if not high:
        return
    try:
        notify_new_opportunities(high)
    except DatabaseError:
        logger.exception("Could not add %s good matches to the new opportunities notification", high)


MANUAL_SOURCES = (Source.GETONBOARD, Source.LINKEDIN, Source.LINKEDIN_POST)


def fetch_opportunities(trigger=FetchRun.Trigger.MANUAL, clock=time.monotonic):
    """One run of every source; returns the Get on Board FetchRun (see `search`)."""
    return search(trigger, clock)[0]


def search(trigger=FetchRun.Trigger.MANUAL, clock=time.monotonic, sources=None):
    """One run of the selected `sources` (all by default), in this order: Get on Board, LinkedIn
    jobs, LinkedIn posts. Returns (the Get on Board FetchRun or None when it was not selected,
    one outcome per selected source). Never raises for source or data problems: they end up in
    the FetchRun; only a Get on Board run already in progress raises RunInProgress. Apify sources
    are isolated from Get on Board and from each other.

    For "Search now" the whole call has MANUAL_BUDGET_SECONDS: each source gets what the
    previous ones left, and a source with less than LINKEDIN_MIN_SECONDS left is skipped."""
    selected = [s for s in MANUAL_SOURCES if sources is None or s in sources]
    started = clock()
    manual = trigger == FetchRun.Trigger.MANUAL
    getonboard_run, outcomes = None, []
    if Source.GETONBOARD in selected:
        getonboard_run = _fetch_getonboard(trigger, clock)
        outcomes.append(_outcome(Source.GETONBOARD, getonboard_run, {}))
    for source, fetch, label in ((Source.LINKEDIN, _fetch_linkedin, "LinkedIn"), (Source.LINKEDIN_POST, _fetch_posts, "LinkedIn posts")):
        if source not in selected:
            continue
        info = {}
        # Only "Search now" is a request with a hard budget; the scheduler has no proxy in front.
        run = _isolated(fetch, label, trigger, clock, clock() - started if manual else None, info)
        outcomes.append(_outcome(source, run, info))
    return getonboard_run, outcomes


def _outcome(source, run, info):
    """What the UI shows for one source of a manual search."""
    outcome = {"source": str(source), "status": "skipped", "reason": info.get("reason"), "fetched_count": 0, "new_count": 0}
    if "retry_after_seconds" in info:
        outcome["retry_after_seconds"] = info["retry_after_seconds"]
    if run is None:
        if info.get("crashed"):
            outcome["status"] = "failed"
        return outcome
    outcome.update(fetched_count=run.fetched_count, new_count=run.new_count, reason=None)
    if run.ok:
        outcome["status"] = "ran"
        return outcome
    # fetched_count (what really came back), not billed_items: a run that was only charged for
    # failing returned nothing and is reported failed, not partial.
    outcome["status"] = "partial" if run.fetched_count > 0 else "failed"
    outcome["reason"] = "time" if run.error_code == FetchRun.ErrorCode.TIME_BUDGET else "error"
    return outcome


def _log_unexpected(message, exc, *args):
    """Logs an unexpected error as its class name plus the traceback FRAMES (file, line, function and
    the source line: code, not data). Never the exception's text or any local variable: either may
    carry a token or the text of a post."""
    frames = "".join(traceback.format_tb(exc.__traceback__))
    logger.error(message + " (%s)\n%s", *args, exc.__class__.__name__, frames)


def _isolated(fetch, label, trigger, clock, elapsed=None, outcome=None):
    """`fetch` (an Apify source) isolated from the others: nothing it raises reaches them."""
    try:
        return fetch(trigger, clock, elapsed, outcome)
    except Exception as exc:
        _log_unexpected("The %s source failed unexpectedly", exc, label)
        if outcome is not None:
            outcome.update(reason="error", crashed=True)
        return None


def _fetch_getonboard(trigger, clock):
    run = _start_run(trigger)
    # The counts known so far: an unexpected error after storing still records them.
    stats = {}
    try:
        prefs = repositories.load_preferences()
        prefs.keywords = clean_keywords(prefs)
        if not prefs.keywords:
            return _finish(run, ok=False, error_code=FetchRun.ErrorCode.NO_KEYWORDS, error="No keywords to search.")
        deadline = clock() + RUN_BUDGET_SECONDS
        reading = _read_source(prefs, deadline, clock)
        # Postings already inside the recency window: older ones never reach `reading.postings`.
        stats["fetched_count"] = len(reading.postings)
        screened = _candidates(reading.postings, prefs)
        stats["filtered_count"], stats["rejected_by_rule"] = screened.filtered, dict(screened.rejected)
        new = _insert(screened.new)
        _count_new(new, stats)
        _notify(stats["high_score_count"])
        if reading.timed_out:
            reading.errors.append(f"Stopped after {RUN_BUDGET_SECONDS} s; the rest is read on the next run.")
        return _finish(
            run,
            ok=not reading.errors,
            error_code=_error_code(reading),
            error="; ".join(reading.errors),
            retry_at=_retry_at(reading, timezone.now()),
            **stats,
        )
    except Exception as exc:
        logger.exception("Opportunities run %s failed", run.pk)
        return _finish(run, ok=False, error_code=FetchRun.ErrorCode.UNEXPECTED, error=str(exc)[:MAX_ERROR_CHARS], **stats)


# --- Apify (LinkedIn jobs and hiring posts) -----------------------------------------
#
# The two Apify sources share ONE money policy, kept in the helpers of this section:
#
#   FetchRun.fetched_count  what the source really handed over (never a charge). It says whether
#                           the run produced anything: partial success is success for the due
#                           check, the "recent" window of posts and the UI text.
#   FetchRun.billed_items   what Apify bills: the items returned on success, the requested maximum
#                           when a run that started failed, timed out or raised, and that same
#                           maximum as a provisional value from the moment the run starts (a killed
#                           process leaves its spend recorded). Every credit guard reads this one.

# Fixed fees Apify charges besides the items (USD). The posts actor is pay per event: an event for
# each run start and one for each query that finds nothing. The jobs actor is pay per result with a
# small start fee. month_spend_usd adds one start fee per started run; the empty-query fee is only
# part of the cap sent with each posts run (it cannot be known afterwards).
POSTS_START_FEE_USD = Decimal("0.00005")
POSTS_EMPTY_QUERY_FEE_USD = Decimal("0.001")
JOBS_START_FEE_USD = Decimal("0.00005")


def _safe_text(exc, token):
    """An error's text, cut, without the token (defense in depth: the client never adds it)."""
    return str(exc).replace(token, "[redacted]")[:MAX_ERROR_CHARS]


def _month_start(now):
    local = timezone.localtime(now or timezone.now())
    return local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def month_items_used(now, source):
    """Items billed to the `source` runs started this calendar month: the item cap's input. It sums
    billed_items (what Apify charges), not fetched_count (what came back). Apify bills on its own
    billing period, which is not necessarily the calendar month: keep the caps a little under the
    plan's allowance."""
    return repositories.month_billed_items(source, _month_start(now))


def _price(source):
    return Decimal(str(settings.APIFY_PRICE_LINKEDIN_POST_USD if source == Source.LINKEDIN_POST else settings.APIFY_PRICE_LINKEDIN_JOB_USD))


def _start_fee(source):
    return POSTS_START_FEE_USD if source == Source.LINKEDIN_POST else JOBS_START_FEE_USD


def month_spend_usd(now=None):
    """Estimated Apify spend of this calendar month: billed items per Apify source times its price
    (a failed run was charged its maximum when it was recorded) plus one start fee per run that
    started. Apify's own billing period may differ from the calendar month."""
    total = Decimal(0)
    for source in (Source.LINKEDIN, Source.LINKEDIN_POST):
        items, started = repositories.month_figures(source, _month_start(now))
        total += items * _price(source) + started * _start_fee(source)
    return total


def _affordable_items(source, now=None):
    """How many more items of `source` fit in APIFY_MONTHLY_BUDGET_USD (shared by both sources)."""
    left = Decimal(str(settings.APIFY_MONTHLY_BUDGET_USD)) - month_spend_usd(now)
    return max(int(left // _price(source)), 0)


def _apify_due(trigger, now, source, outcome=None):
    """Scheduled runs search an Apify source at most once per interval and honor its retry
    backoff (the scheduler also re-runs after a Get on Board failure, which must not spend
    credits). "Search now" searches unless the source's last run started within the manual
    cooldown (then `outcome`, when given, gets the reason and the seconds left)."""
    last = repositories.latest_run(source)
    if trigger != FetchRun.Trigger.SCHEDULED:
        cooldown = dt.timedelta(minutes=settings.APIFY_MANUAL_COOLDOWN_MINUTES)
        if last is not None and now - last.started_at < cooldown:
            logger.info(
                "APIFY_MANUAL_COOLDOWN_MINUTES (%s): the last %s run was too recent, skipping it.",
                settings.APIFY_MANUAL_COOLDOWN_MINUTES, source,
            )
            if outcome is not None:
                left = int((cooldown - (now - last.started_at)).total_seconds()) + 1
                outcome.update(reason="cooldown", retry_after_seconds=max(left, 1))
            return False
        return True
    if last is None:
        return True
    # fetched_count, not billed_items: a run that was only charged (it started, then failed) returned
    # nothing, so it is a failure with a backoff, not a completed run that waits the whole interval.
    if last.ok or last.fetched_count > 0:
        # Partial success is success: items were fetched (and billed), so waiting the normal
        # interval avoids re-billing every keyword just because one of them failed.
        return now - last.started_at >= fetch_interval() - DUE_SLACK
    backoff = last.started_at + dt.timedelta(minutes=settings.APIFY_FAILURE_BACKOFF_MINUTES)
    return now >= (max(backoff, last.retry_at) if last.retry_at else backoff)


def _manual_timeout(elapsed, configured, label, outcome):
    """Seconds an Apify source may use in a "Search now" request that has used `elapsed` already,
    or None (reason "time") when under LINKEDIN_MIN_SECONDS are left."""
    # After the deadline, an HTTP call in flight, the abort and one more call can each take
    # a full HTTP timeout: reserve them so the request ends inside MANUAL_BUDGET_SECONDS.
    reserve = 3 * apify_linkedin.HTTP_TIMEOUT_SECONDS
    timeout = min(configured, int(MANUAL_BUDGET_SECONDS - elapsed - reserve))
    if timeout < LINKEDIN_MIN_SECONDS:
        logger.info("Only %s s of the Search now time left: the %s source is skipped.", max(timeout, 0), label)
        outcome["reason"] = "time"
        return None
    return timeout


@dataclass
class _Gate:
    """What an Apify source may use for this run."""

    items: int  # how many more items the monthly item cap and the USD budget both allow
    timeout_seconds: int


def _apify_token(label, outcome):
    token = apify_linkedin.api_token()
    if not token:
        logger.info("APIFY_TOKEN is not set: the %s source is skipped.", label)
        outcome["reason"] = "no_token"
    return token


def _apify_gate(source, trigger, now, outcome, *, elapsed, label, cap_name, cap, manual_timeout, scheduled_timeout):
    """Every check an Apify run passes before it may start, in the one place the money rules live:
    stale runs closed, due (interval, failure backoff or manual cooldown), the monthly item cap
    (`cap`, named `cap_name` in the log), the USD budget and, for "Search now" (`elapsed` is not
    None), the time left. Returns a _Gate, or None after leaving the reason in `outcome`."""
    close_stale_runs(now)
    if not _apify_due(trigger, now, source, outcome):
        return None
    remaining = cap - month_items_used(now, source)
    if remaining <= 0:
        logger.info("%s (%s) reached: the %s source is skipped until next month.", cap_name, cap, label)
        outcome["reason"] = "budget"
        return None
    affordable = _affordable_items(source, now)
    if affordable <= 0:
        logger.info("APIFY_MONTHLY_BUDGET_USD (%s) reached: the %s source is skipped.", settings.APIFY_MONTHLY_BUDGET_USD, label)
        outcome["reason"] = "budget"
        return None
    timeout_seconds = scheduled_timeout
    if elapsed is not None:
        timeout_seconds = _manual_timeout(elapsed, manual_timeout, label, outcome)
        if timeout_seconds is None:
            return None
    return _Gate(min(remaining, affordable), timeout_seconds)


def _start_apify_run(trigger, source, provisional_items, outcome):
    """The run's open row with its provisional charge already on it, or None (reason "in_progress")."""
    try:
        return _start_run(trigger, source, billed_items=provisional_items)
    except RunInProgress:
        outcome["reason"] = "in_progress"
        return None


def _count_new(inserted, stats):
    """A post dismissed as not hiring or by the filters never reaches the inbox: only new ones count."""
    new = [o for o in inserted if o.status == Opportunity.Status.NEW]
    stats["new_count"] = len(new)
    stats["high_score_count"] = sum(1 for o in new if o.score >= HIGH_SCORE)


def _store_postings(reading, prefs, source, stats, analyze=None):
    """Filters, scores and stores what was read, then (posts) reads it with `analyze(inserted)`, then
    counts what is still new and notifies the good matches."""
    screened = _candidates(reading.postings, prefs, source)
    stats["filtered_count"], stats["rejected_by_rule"] = screened.filtered, dict(screened.rejected)
    inserted = _insert(screened.new)
    _count_new(inserted, stats)
    if analyze is not None:
        try:
            analyze(inserted)
        finally:
            # Also when reading crashed: the rows are stored, so the run must say how many.
            _count_new(inserted, stats)
    _notify(stats["high_score_count"])


def _finish_reading(run, reading, stats):
    """Closes the run of an Apify source that read without an unexpected error. fetched_count is what
    came back, billed_items what Apify charges (see the policy above)."""
    return _finish(
        run,
        ok=not reading.errors,
        error_code=_error_code(reading),
        error="; ".join(reading.errors),
        retry_at=_retry_at(reading, timezone.now()),
        fetched_count=reading.returned,
        billed_items=reading.billed,
        **stats,
    )


def _finish_unexpected(run, reading, stats, label, exc, message):
    """Closes the run of an Apify source after an unexpected error. Whatever was returned and
    billed before the error still counts. The log gets the class and the traceback frames, never the
    exception text (it may not be free of secrets); `message` is what the run stores."""
    _log_unexpected("%s run %s failed", exc, label, run.pk)
    return _finish(
        run, ok=False, error_code=FetchRun.ErrorCode.UNEXPECTED, error=message,
        fetched_count=reading.returned, billed_items=reading.billed, **stats,
    )


# --- LinkedIn jobs through Apify -------------------------------------------------------


NOT_REACHED = "Not reached: "


def _unreached_last_time(keywords):
    """The keywords the last LinkedIn run did not get to (its error text lists them), in order."""
    last = repositories.latest_run(Source.LINKEDIN)
    if last is None:
        return []
    for part in last.error.split("; "):
        if part.startswith(NOT_REACHED):
            names = part[len(NOT_REACHED):].split(", ")
            return [k for k in keywords if k in names]
    return []


def _rotated(keywords):
    """Keywords the last run did not reach go first, so none is starved run after run."""
    first = _unreached_last_time(keywords)
    return first + [k for k in keywords if k not in first]


def linkedin_location(prefs):
    """The place sent to the actor: the preferences' only country; omitted for none, several
    or a region such as "latam" (the filters and the score handle those afterwards)."""
    places = list(prefs.countries or [])
    if len(places) != 1 or places[0] == matching.LATAM:
        return ""
    return places[0].replace("_", " ").title()


def _charge(reading, error, amount):
    """Charges `amount` items for a keyword whose run failed, pessimistically, when the run had
    started (an unknown error counts as started). Returns what was charged."""
    charged = amount if getattr(error, "run_started", True) else 0
    reading.billed += charged
    return charged


def _read_linkedin(prefs, keywords, token, remaining, clock, timeout_seconds, reading):
    deadline = clock() + timeout_seconds
    limit = apify_linkedin.clamp_limit(tunables.effective("jobs_limit_per_keyword", prefs))
    days = max_age_days(prefs)
    location = linkedin_location(prefs)
    skip_ids = repositories.recent_external_ids(Source.LINKEDIN, apify_linkedin.MAX_SKIP_IDS)
    now = timezone.now()
    skipped = 0
    for index, keyword in enumerate(keywords):
        left = deadline - clock()
        if left < LINKEDIN_MIN_SECONDS:
            # Not worth starting a run the budget would abort almost at once (and Apify would bill).
            reading.timed_out = True
            reading.unreached = keywords[index:]
            break
        keyword_limit = min(limit, remaining)
        if keyword_limit <= 0:
            logger.info("APIFY_MAX_ITEMS_PER_MONTH reached during the run: the other keywords wait.")
            break
        actor_input = apify_linkedin.build_input(keyword, location, days, keyword_limit, skip_ids)
        try:
            items = apify_linkedin.run_actor(
                actor_input, token, timeout_seconds=max(1, int(min(left, settings.APIFY_KEYWORD_TIMEOUT_SECONDS))), max_items=keyword_limit, clock=clock
            )
        except apify_linkedin.RateLimited as exc:
            _charge(reading, exc, keyword_limit)
            logger.warning("Apify rate limited the LinkedIn search for %r (Retry-After %s)", keyword, exc.retry_after)
            reading.errors.append(f"{keyword}: {_safe_text(exc, token)}")
            reading.rate_limited = exc
            reading.unreached = keywords[index + 1:]
            break
        except apify_linkedin.ApifyError as exc:
            remaining -= _charge(reading, exc, keyword_limit)
            message = _safe_text(exc, token)
            logger.warning("LinkedIn search for %r failed: %s", keyword, message)
            reading.errors.append(f"{keyword}: {message}")
            continue
        except Exception as exc:
            _charge(reading, exc, keyword_limit)  # the caller records the run as unexpected
            raise
        # maxItems caps what Apify bills, so the requested limit also caps what is counted.
        items = items[:keyword_limit]
        reading.returned += len(items)
        reading.billed += len(items)
        remaining -= len(items)
        for raw in items:
            try:
                posting = apify_linkedin.normalize(raw)
            except apify_linkedin.UnreadableItem:
                skipped += 1
                continue
            if is_too_old(posting["published_at"], now, days):
                continue
            reading.postings.setdefault(posting["external_id"], posting)
    if skipped:
        logger.warning("Skipped %s unreadable LinkedIn items", skipped)
    return reading


def _fetch_linkedin(trigger, clock, elapsed=None, outcome=None):
    """One LinkedIn run (its own FetchRun), or None when it is skipped: no APIFY_TOKEN
    (silently), no keywords, not due for a scheduled run, the manual cooldown, the monthly caps,
    too little time left in a "Search now" request, or a run already open. `outcome`, when
    given, receives the reason ("no_token", "cooldown", "budget", "time", "in_progress").

    `elapsed` is how long a "Search now" request has already used; None for the scheduler,
    which has APIFY_SCHEDULED_TIMEOUT_SECONDS as its total budget."""
    outcome = {} if outcome is None else outcome
    token = _apify_token("LinkedIn", outcome)
    if not token:
        return None
    prefs = repositories.load_preferences()
    keywords = _rotated(clean_keywords(prefs)[: tunables.effective("max_keywords_per_run", prefs)])
    if not keywords:
        return None
    now = timezone.now()
    gate = _apify_gate(
        Source.LINKEDIN, trigger, now, outcome, elapsed=elapsed, label="LinkedIn",
        cap_name="APIFY_MAX_ITEMS_PER_MONTH", cap=settings.APIFY_MAX_ITEMS_PER_MONTH,
        manual_timeout=settings.APIFY_RUN_TIMEOUT_SECONDS, scheduled_timeout=settings.APIFY_SCHEDULED_TIMEOUT_SECONDS,
    )
    if gate is None:
        return None
    # The most this run may be billed: every keyword at the limit, within what the caps allow.
    provisional = min(gate.items, apify_linkedin.clamp_limit(tunables.effective("jobs_limit_per_keyword", prefs)) * len(keywords))
    run = _start_apify_run(trigger, Source.LINKEDIN, provisional, outcome)
    if run is None:
        return None
    stats = {}
    reading = _Reading()
    try:
        _read_linkedin(prefs, keywords, token, gate.items, clock, gate.timeout_seconds, reading)
        _store_postings(reading, prefs, Source.LINKEDIN, stats)
        if reading.timed_out:
            reading.errors.append(f"Stopped after {gate.timeout_seconds} s; the rest is read on the next run.")
        if reading.unreached:
            reading.errors.append(NOT_REACHED + ", ".join(reading.unreached))
        return _finish_reading(run, reading, stats)
    except Exception as exc:
        return _finish_unexpected(run, reading, stats, "LinkedIn", exc, _safe_text(exc, token))


# --- LinkedIn hiring posts through Apify --------------------------------------------


def _read_posts(token, actor_input, max_items, max_charge_usd, timeout_seconds, clock, reading, days=None):
    """One actor run for every query; fills `reading` (postings, returned and billed items, errors)."""
    try:
        items = apify_posts.run(
            actor_input, token, timeout_seconds=timeout_seconds, max_items=max_items, max_charge_usd=max_charge_usd, clock=clock
        )
    except apify_linkedin.RateLimited as exc:
        _charge(reading, exc, max_items)
        logger.warning("Apify rate limited the LinkedIn posts search (Retry-After %s)", exc.retry_after)
        reading.errors.append(f"posts: {_safe_text(exc, token)}")
        reading.rate_limited = exc
        return
    except apify_linkedin.ApifyError as exc:
        _charge(reading, exc, max_items)
        message = _safe_text(exc, token)
        logger.warning("LinkedIn posts search failed: %s", message)
        reading.errors.append(f"posts: {message}")
        return
    except Exception as exc:
        _charge(reading, exc, max_items)  # the caller records the run as unexpected
        raise
    # The actor may return more than asked: only queries x maxPosts are kept (and counted).
    items = items[:max_items]
    reading.returned += len(items)
    reading.billed += len(items)
    now = timezone.now()
    unreadable = reposts = 0
    for raw in items:
        try:
            posting = apify_posts.normalize(raw)
        except apify_posts.IsRepost:
            reposts += 1
            continue
        except apify_posts.UnreadableItem:
            unreadable += 1
            continue
        if is_too_old(posting["published_at"], now, days):
            continue
        reading.postings.setdefault(posting["external_id"], posting)
    if unreadable or reposts:
        logger.info("Skipped %s unreadable LinkedIn posts and %s reposts", unreadable, reposts)


def _posts_deadline(clock, elapsed):
    """When the posts source must stop starting analyses: inside the "Search now" request (minus a
    margin) or, for the scheduler, well before RUN_STALE_MINUTES."""
    if elapsed is not None:
        return clock() + MANUAL_BUDGET_SECONDS - elapsed - POSTS_EXTRACTION_MARGIN_SECONDS
    return clock() + POSTS_SCHEDULED_DEADLINE_SECONDS


def _read_stored_posts(queue, prefs, deadline, clock):
    """Reads `queue` (stored posts, fresh ones first) with Claude, within the per-run analysis cap
    and the deadline. Returns the stats."""
    read = post_analysis.process(queue, prefs, cv_skills(), settings.APIFY_POSTS_MAX_ANALYSES_PER_RUN, deadline, clock)
    logger.info(
        "LinkedIn posts: %s analyzed, %s dismissed, %s rejected by the rules, %s waiting for analysis%s",
        read.analyzed, read.dismissed, read.rejected, read.over_cap, f" (stopped: {read.stopped})" if read.stopped else "",
    )
    return read


def _drain_backlog(prefs, clock, elapsed):
    """Apify was skipped (not due, cooldown, a credit cap or no time): the posts stored earlier and
    never read are read now when the AI is available, so a skipped search does not leave them waiting."""
    pending = post_analysis.backlog()
    if pending and analysis.ai_available():
        _read_stored_posts(pending, prefs, _posts_deadline(clock, elapsed), clock)


def _fetch_posts(trigger, clock, elapsed=None, outcome=None):
    """One LinkedIn posts run (its own FetchRun), or None when it is skipped: switched off, no
    APIFY_TOKEN (silently), no usable queries ("no_queries"), not due, the manual cooldown, a credit
    cap, too little time left in "Search now", no AI to read the posts ("no_ai": paying Apify for
    posts that could not be read would be wasted) or a run already open. A single Apify run serves
    every query; afterwards each new post (and any stored one still unread) is read with Claude
    (post_analysis). When Apify is skipped, the stored backlog is still read. See `_fetch_linkedin`."""
    outcome = {} if outcome is None else outcome
    if not settings.APIFY_POSTS_ENABLED:
        return None
    token = _apify_token("LinkedIn posts", outcome)
    if not token:
        return None
    prefs = repositories.load_preferences()
    queries, skipped = apify_posts.queries_for(prefs.post_queries, clean_keywords(prefs), tunables.effective("posts_max_queries", prefs))
    if skipped:
        logger.info("Skipped %s invalid LinkedIn post queries (too long or too many operators)", skipped)
    if not queries:
        logger.info("No valid LinkedIn post queries: the LinkedIn posts source is skipped.")
        outcome["reason"] = "no_queries"
        return None
    now = timezone.now()
    gate = _apify_gate(
        Source.LINKEDIN_POST, trigger, now, outcome, elapsed=elapsed, label="LinkedIn posts",
        cap_name="APIFY_POSTS_MAX_ITEMS_PER_MONTH", cap=settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH,
        manual_timeout=settings.APIFY_RUN_TIMEOUT_SECONDS, scheduled_timeout=settings.APIFY_KEYWORD_TIMEOUT_SECONDS,
    )
    if gate is None:
        _drain_backlog(prefs, clock, elapsed)
        return None
    # Preflight: Apify is paid per post, so it is not called when the posts could not be read.
    if not analysis.ai_available(now):
        logger.info("No AI available today (no ANTHROPIC_API_KEY or the daily cap is spent): the LinkedIn posts source is skipped.")
        outcome["reason"] = "no_ai"
        return None
    # Shrink to what both caps allow: fewer posts per query first, then fewer queries.
    per_query = apify_posts.clamp_posts(tunables.effective("posts_per_query", prefs))
    if gate.items < len(queries) * per_query:
        if gate.items >= len(queries):
            per_query = gate.items // len(queries)
        else:
            queries, per_query = queries[: gate.items], 1
    max_items = len(queries) * per_query
    # Per-event pricing: the posts, the empty-query fee of each query and the start of the run.
    max_charge = _price(Source.LINKEDIN_POST) * max_items + POSTS_EMPTY_QUERY_FEE_USD * len(queries) + POSTS_START_FEE_USD
    deadline = _posts_deadline(clock, elapsed)
    # Only a run that returned posts proves the last window was covered (a charged failure did not).
    recent = repositories.has_productive_run_since(Source.LINKEDIN_POST, now - POSTS_RECENT_RUN)
    posted_limit = apify_posts.posted_limit(trigger == FetchRun.Trigger.SCHEDULED, recent, max_age_days(prefs))
    actor_input = apify_posts.build_input(queries, per_query, posted_limit)
    run = _start_apify_run(trigger, Source.LINKEDIN_POST, max_items, outcome)
    if run is None:
        return None
    stats = {}
    reading = _Reading()

    def analyze(inserted):
        # Fresh posts first, then the backlog (visible, new, never read), newest first.
        queue = inserted + post_analysis.backlog(exclude=[o.pk for o in inserted])
        read = _read_stored_posts(queue, prefs, deadline, clock)
        stats["filtered_count"] += read.filtered + read.rejected
        merged = Counter(stats.get("rejected_by_rule", {}))
        merged.update(read.rejected_by_rule)
        stats["rejected_by_rule"] = dict(merged)

    try:
        _read_posts(token, actor_input, max_items, float(max_charge), gate.timeout_seconds, clock, reading, days=max_age_days(prefs))
        _store_postings(reading, prefs, Source.LINKEDIN_POST, stats, analyze)
        return _finish_reading(run, reading, stats)
    except Exception as exc:
        # The class only: an error's text is not trusted to be free of secrets.
        return _finish_unexpected(run, reading, stats, "LinkedIn posts", exc, exc.__class__.__name__)


# --- Inbox actions ----------------------------------------------------------

TRANSITIONS = {
    "save": ({Opportunity.Status.NEW, Opportunity.Status.DISMISSED}, Opportunity.Status.SAVED),
    "dismiss": ({Opportunity.Status.NEW, Opportunity.Status.SAVED}, Opportunity.Status.DISMISSED),
    "restore": ({Opportunity.Status.SAVED, Opportunity.Status.DISMISSED}, Opportunity.Status.NEW),
}


def has_lost_its_application(opportunity):
    """Applied, but its application was deleted (the FK is SET_NULL): restore or apply again."""
    return opportunity.status == Opportunity.Status.APPLIED and opportunity.application_id is None


def _allowed(action, opportunity):
    allowed, _ = TRANSITIONS[action]
    return opportunity.status in allowed or (action == "restore" and has_lost_its_application(opportunity))


@transaction.atomic
def transition(opportunity, action, reason="", category=""):
    """Save, dismiss or restore. A dismissal needs a DismissCategory value; `reason` is the user's
    optional note. Leaving "dismissed" clears the reason, the category, the failed filters and
    dismissed_at."""
    _, target = TRANSITIONS[action]
    if action == "dismiss" and category not in Opportunity.DismissCategory.values:
        raise ValueError(f"Unknown dismiss category: {category!r}.")
    current = repositories.lock_opportunity(opportunity.pk)
    if not _allowed(action, current):
        raise InvalidTransition(f"Cannot {action} an opportunity that is {current.status}.")
    current.status = target
    if action == "dismiss":
        current.dismiss_reason, current.dismiss_category, current.dismissed_at = reason.strip(), category, timezone.now()
        current.dismiss_filters = []  # the user's decision: no filter failed
    else:
        for name, value in dismissals.CLEARED.items():
            setattr(current, name, value)
    # Whatever a rule said about the row no longer holds once the user decided.
    current.rule_evidence = ""
    fields = ["status", *dismissals.CLEARED, "rule_evidence", "updated_at"]
    if action == "restore":
        # The user overruled whatever dismissed it: the exclusion rules never judge this row again.
        current.rules_exempt = True
        fields.append("rules_exempt")
    repositories.save_fields(current, fields)
    return current


# A hiring post is tracked under the same catalog source as a LinkedIn job.
APPLICATION_SOURCE_OF = {Source.LINKEDIN_POST: Source.LINKEDIN}
# How much of a post goes into the application's notes.
NOTES_POST_CHARS = 1500


def _application_source(opportunity_source):
    """The catalog source of the application: the posting's own board (created if missing)."""
    opportunity_source = APPLICATION_SOURCE_OF.get(opportunity_source, opportunity_source)
    return opportunity_source, Source(opportunity_source).label


def _tracked_application(url):
    """The oldest application whose job URL is this posting's (see links.comparable_url)."""
    key = comparable_url(url)
    if not key:
        return None
    for pk, job_url in tracker.applications_with_job_url():
        if comparable_url(job_url) == key:
            return tracker.find_application(pk)
    return None


def post_notes(current):
    """The notes of an application created from a post: where it is, who wrote it, how to reach
    them and the start of the text (plain text, built the same way every time)."""
    lines = [f"LinkedIn post: {current.url}"]
    author = " - ".join(p for p in (current.author_name, current.author_headline) if p)
    if author:
        lines.append(f"Author: {author}")
    contact = " ".join(p for p in (current.contact_channel, current.contact_value) if p)
    lines.append(f"Contact: {contact}")
    return "\n".join(lines) + "\n\n" + current.description[:NOTES_POST_CHARS]


def _draft_application(current):
    source_key, source_label = _application_source(current.source)
    return tracker.create_draft_application(
        company_name=current.company_name,
        fallback_company=UNKNOWN_COMPANY,
        source_key=source_key,
        source_label=source_label,
        preferred_status_key=DRAFT_STATUS_KEY,
        texts={"position_title": current.title, "job_url": current.url, "location": current.location},
        salary_min=current.salary_min,
        salary_max=current.salary_max,
        salary_currency=current.salary_currency,
        salary_period=current.salary_period,
        work_mode=current.work_mode,
        seniority=current.seniority,
        job_description=current.description,
        notes=post_notes(current) if current.kind == Opportunity.Kind.POST else "",
    )


@transaction.atomic
def apply(opportunity):
    """(opportunity, created): links the posting to its application, creating a prefilled
    draft unless an application already tracks the same URL."""
    current = repositories.lock_opportunity(opportunity.pk)
    if current.status == Opportunity.Status.APPLIED and not has_lost_its_application(current):
        raise InvalidTransition("This opportunity already has an application.")
    application = _tracked_application(current.url)
    created = application is None
    if created:
        application = _draft_application(current)
    current.status = Opportunity.Status.APPLIED
    current.application = application
    for name, value in dismissals.CLEARED.items():
        setattr(current, name, value)
    repositories.save_fields(current, ["status", "application", *dismissals.CLEARED, "updated_at"])
    return current, created


# --- Reads for the API layer ---


def inbox_queryset():
    return repositories.opportunity_queryset()


def filter_inbox(rows, *, status=None, kind=None, sources=None, work_mode=None, min_score=None):
    """`rows` narrowed by the inbox filters that were given (already validated)."""
    return repositories.inbox_rows(
        rows, status=status, kind=kind, sources=sources, work_mode=work_mode, min_score=min_score
    )


def latest_run(source):
    return repositories.latest_run(source)


def inbox_summary(sources=None):
    """Counts of the visible rows: per status, per kind and status, per source, plus the posts
    the model has not read yet. The source filter narrows the first two, not the split by source."""
    visible = repositories.visible_opportunities()
    shown = repositories.only_sources(visible, sources)
    counts = dict.fromkeys(Opportunity.Status.values, 0)
    counts.update(repositories.status_counts(shown))
    # The same visible rows (and source filter), per kind: the list filtered by kind agrees with it.
    by_kind = {kind: dict.fromkeys(Opportunity.Status.values, 0) for kind in Opportunity.Kind.values}
    for kind, status, n in repositories.kind_status_counts(shown):
        by_kind[kind][status] = n
    # How the visible rows split by source; not narrowed by the source filter itself.
    by_source = dict.fromkeys(Source.values, 0)
    by_source.update(repositories.source_counts(visible))
    return {
        "counts": counts,
        "by_kind": by_kind,
        "by_source": by_source,
        "posts_pending_analysis": repositories.pending_post_count(visible),
    }


def load_preferences():
    return repositories.load_preferences()


def peek_preferences():
    return repositories.peek_preferences()
