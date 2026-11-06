"""The opportunities pipeline: fetch, deduplicate, filter, score, store, notify; and the
inbox actions (save, dismiss, restore, apply)."""

import datetime as dt
import logging
import time
from dataclasses import dataclass, field

from django.conf import settings
from django.db import DatabaseError, IntegrityError, transaction
from django.db.models import Max
from django.utils import timezone

from resume.models import Skill
from tracker.models import (
    ApplicationSource,
    ApplicationStatus,
    Company,
    JobApplication,
    notify_new_opportunities,
)

from . import getonboard, matching
from .links import comparable_url
from .models import FetchRun, Opportunity, SearchPreferences, Source

logger = logging.getLogger(__name__)

# New postings at or above this rule score ring the bell. The UI colors scores with these
# thresholds too (the summary sends them): high from HIGH_SCORE, medium from MEDIUM_SCORE.
HIGH_SCORE = 70
MEDIUM_SCORE = 40
# A whole run (every keyword, every page) stops reading the source after this long. The
# "Search now" request waits for it, so it stays well below nginx's 300 s proxy timeout.
RUN_BUDGET_SECONDS = 90
# A run still open after this long was killed mid-way: it no longer blocks a new one.
RUN_STALE_MINUTES = 10
# The scheduler checks every hour; a successful run counts as "today's" within this slack.
DUE_SLACK = dt.timedelta(hours=1)
# After a run that did not succeed, the scheduler tries again no sooner than this (at most
# once per hourly check). After a 429, also no sooner than the source's Retry-After.
RETRY_BACKOFF = dt.timedelta(hours=1)

# The catalog source applications created from Get on Board use (seeded by migration 0002).
GETONBOARD_SOURCE_KEY = "getonboard"
GETONBOARD_SOURCE_LABEL = "Get on Board"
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
    if not SearchPreferences.load().enabled:
        return False
    now = now or timezone.now()
    close_stale_runs(now)
    last_success = FetchRun.objects.filter(ok=True).order_by("-started_at").values_list("started_at", flat=True).first()
    if last_success is not None and now - last_success < fetch_interval() - DUE_SLACK:
        return False
    last = FetchRun.objects.order_by("-started_at", "-id").first()
    return last is None or last.ok or now >= _retry_not_before(last)


def fit_to_fields(model, values):
    """`values` with every string cut to its `model` field's max_length (fields without one,
    like TextField, are left whole). Keeps the limits in the models, not in literals here."""
    fitted = {}
    for name, value in values.items():
        max_length = getattr(model._meta.get_field(name), "max_length", None)
        fitted[name] = value[:max_length] if isinstance(value, str) and max_length else value
    return fitted


def _clean_keywords(prefs):
    """The preferences' keywords, trimmed, without blank or non-text entries."""
    return [k.strip() for k in prefs.keywords if isinstance(k, str) and k.strip()]


def cv_skills():
    """The master CV's skill names, the vocabulary of the "cv_skills" reason."""
    return list(Skill.objects.order_by("order", "id").values_list("name", flat=True))



STALE_ERROR = "The run stopped before finishing (its process ended or was killed)."


def close_stale_runs(now=None):
    """Closes the runs still open RUN_STALE_MINUTES after they started. Returns how many."""
    now = now or timezone.now()
    cutoff = now - dt.timedelta(minutes=RUN_STALE_MINUTES)
    return FetchRun.objects.filter(finished_at__isnull=True, started_at__lt=cutoff).update(
        finished_at=now, ok=False, error_code=FetchRun.ErrorCode.STALE, error=STALE_ERROR
    )


def _start_run(trigger):
    """Inserts the run's open row; the one_open_run_per_source constraint is the lock."""
    close_stale_runs()
    try:
        with transaction.atomic():
            return FetchRun.objects.create(trigger=trigger, source=Source.GETONBOARD)
    except IntegrityError as exc:
        raise RunInProgress() from exc


def _finish(run, **fields):
    for name, value in fields.items():
        setattr(run, name, value)
    run.finished_at = timezone.now()
    run.save()
    return run


@dataclass
class _Reading:
    """What the source returned for every keyword, and why reading stopped early, if it did."""

    postings: dict = field(default_factory=dict)  # external_id -> normalized posting
    errors: list = field(default_factory=list)
    timed_out: bool = False
    rate_limited: getonboard.RateLimited | None = None


def _read_source(prefs, deadline, clock):
    remote = prefs.work_modes == ["remote"] or None
    reading = _Reading()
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


def _candidates(postings, prefs):
    """(unsaved new opportunities, how many the filters dropped) of postings not seen before."""
    known = set(
        Opportunity.objects.filter(source=Source.GETONBOARD, external_id__in=list(postings)).values_list(
            "external_id", flat=True
        )
    )
    tracked = {comparable_url(u) for u in JobApplication.objects.exclude(job_url="").values_list("job_url", flat=True)}
    skills = cv_skills()
    new, filtered = [], 0
    for external_id, posting in postings.items():
        if external_id in known or comparable_url(posting["url"]) in tracked:
            continue
        if not matching.passes_filters(posting, prefs):
            filtered += 1
            continue
        score, reasons = matching.score(posting, prefs, skills)
        fields = fit_to_fields(Opportunity, {k: v for k, v in posting.items() if k != "remote_modality"})
        new.append(Opportunity(source=Source.GETONBOARD, score=score, reasons=reasons, **fields))
    return new, filtered


@transaction.atomic
def _insert(candidates):
    """The candidates this run actually inserted.

    Each insert is its own savepoint: a row another writer stored after `_candidates` looked
    (unique_opportunity_per_source) is skipped and never counted or notified. bulk_create
    with ignore_conflicts would hide which rows were skipped.
    """
    inserted = []
    for opportunity in candidates:
        try:
            with transaction.atomic():
                opportunity.save(force_insert=True)
        except IntegrityError:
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


def fetch_opportunities(trigger=FetchRun.Trigger.MANUAL, clock=time.monotonic):
    """One run. Never raises for source or data problems: they end up in the FetchRun."""
    run = _start_run(trigger)
    # The counts known so far: an unexpected error after storing still records them.
    stats = {}
    try:
        prefs = SearchPreferences.load()
        prefs.keywords = _clean_keywords(prefs)
        if not prefs.keywords:
            return _finish(run, ok=False, error_code=FetchRun.ErrorCode.NO_KEYWORDS, error="No keywords to search.")
        deadline = clock() + RUN_BUDGET_SECONDS
        reading = _read_source(prefs, deadline, clock)
        stats["fetched_count"] = len(reading.postings)
        candidates, stats["filtered_count"] = _candidates(reading.postings, prefs)
        new = _insert(candidates)
        stats["new_count"] = len(new)
        stats["high_score_count"] = sum(1 for o in new if o.score >= HIGH_SCORE)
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
def transition(opportunity, action, reason=""):
    _, target = TRANSITIONS[action]
    current = Opportunity.objects.select_for_update().get(pk=opportunity.pk)
    if not _allowed(action, current):
        raise InvalidTransition(f"Cannot {action} an opportunity that is {current.status}.")
    current.status = target
    current.dismiss_reason = reason.strip() if action == "dismiss" else ""
    current.save(update_fields=["status", "dismiss_reason", "updated_at"])
    return current


def _getonboard_source():
    source = ApplicationSource.objects.filter(key=GETONBOARD_SOURCE_KEY).first()
    if source is None:
        order = (ApplicationSource.objects.aggregate(top=Max("order"))["top"] or 0) + 1
        source = ApplicationSource.objects.create(key=GETONBOARD_SOURCE_KEY, label=GETONBOARD_SOURCE_LABEL, order=order)
    return source


def _draft_status_key():
    if ApplicationStatus.objects.filter(key=DRAFT_STATUS_KEY).exists():
        return DRAFT_STATUS_KEY
    return ApplicationStatus.default_key()


def _company(name):
    name = fit_to_fields(Company, {"name": (name or "").strip()})["name"] or UNKNOWN_COMPANY
    return Company.objects.filter(name__iexact=name).first() or Company.objects.create(name=name)


def _tracked_application(url):
    """The oldest application whose job URL is this posting's (see links.comparable_url)."""
    key = comparable_url(url)
    if not key:
        return None
    for application in JobApplication.objects.exclude(job_url="").order_by("id").only("id", "job_url"):
        if comparable_url(application.job_url) == key:
            return application
    return None


def _draft_application(current):
    texts = fit_to_fields(
        JobApplication, {"position_title": current.title, "job_url": current.url, "location": current.location}
    )
    return JobApplication.objects.create(
        company=_company(current.company_name),
        source_id=_getonboard_source().key,
        status_id=_draft_status_key(),
        applied_at=None,
        salary_min=current.salary_min,
        salary_max=current.salary_max,
        salary_currency=current.salary_currency,
        salary_period=current.salary_period,
        work_mode=current.work_mode,
        seniority=current.seniority,
        job_description=current.description,
        **texts,
    )


@transaction.atomic
def apply(opportunity):
    """(opportunity, created): links the posting to its application, creating a prefilled
    draft unless an application already tracks the same URL."""
    current = Opportunity.objects.select_for_update().get(pk=opportunity.pk)
    if current.status == Opportunity.Status.APPLIED and not has_lost_its_application(current):
        raise InvalidTransition("This opportunity already has an application.")
    application = _tracked_application(current.url)
    created = application is None
    if created:
        application = _draft_application(current)
    current.status = Opportunity.Status.APPLIED
    current.application = application
    current.dismiss_reason = ""
    current.save(update_fields=["status", "application", "dismiss_reason", "updated_at"])
    return current, created
