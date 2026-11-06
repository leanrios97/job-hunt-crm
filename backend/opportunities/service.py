"""The opportunities pipeline: fetch, deduplicate, filter, score, store, notify; and the
inbox actions (save, dismiss, restore, apply)."""

import datetime as dt
import logging
import time

from django.conf import settings
from django.db import IntegrityError, transaction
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
from .models import FetchRun, Opportunity, SearchPreferences, Source

logger = logging.getLogger(__name__)

# New postings at or above this rule score ring the bell.
HIGH_SCORE = 70
# A whole run (every keyword, every page) stops reading the source after this long. The
# "Search now" request waits for it, so it stays well below nginx's 300 s proxy timeout.
RUN_BUDGET_SECONDS = 90
# A run still open after this long was killed mid-way: it no longer blocks a new one.
RUN_STALE_MINUTES = 10
# The scheduler checks every hour; a run counts as "today's" within this slack.
DUE_SLACK = dt.timedelta(hours=1)

# The catalog source applications created from Get on Board use (seeded by migration 0002).
GETONBOARD_SOURCE_KEY = "getonboard"
GETONBOARD_SOURCE_LABEL = "Get on Board"
# Status of an application created from the inbox: the user still has to send it.
DRAFT_STATUS_KEY = "draft"
UNKNOWN_COMPANY = "Unknown company"


class RunInProgress(Exception):
    """Another run started a moment ago and has not finished."""


class InvalidTransition(Exception):
    """The action does not apply to the opportunity's status."""


def fetch_interval():
    return dt.timedelta(hours=settings.OPPORTUNITY_FETCH_INTERVAL_HOURS)


def is_due(now=None):
    """Whether the daily run should happen now: enabled, and no run in the last interval."""
    if not SearchPreferences.load().enabled:
        return False
    now = now or timezone.now()
    last = FetchRun.objects.order_by("-started_at").values_list("started_at", flat=True).first()
    return last is None or now - last >= fetch_interval() - DUE_SLACK


def cv_skills():
    """The master CV's skill names, the vocabulary of the "cv_skills" reason."""
    return list(Skill.objects.order_by("order", "id").values_list("name", flat=True))


def _comparable_url(url):
    return (url or "").split("#")[0].split("?")[0].rstrip("/").lower()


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


def _read_source(prefs, deadline, clock):
    """({external_id: posting}, errors, timed_out) for every keyword."""
    remote = prefs.work_modes == ["remote"] or None
    postings, errors, timed_out = {}, [], False
    for keyword in prefs.keywords:
        try:
            jobs = getonboard.search(keyword, remote=remote, deadline=deadline, clock=clock)
        except getonboard.SourceError as exc:
            logger.warning("Get on Board search for %r failed: %s", keyword, exc)
            errors.append(f"{keyword}: {exc}")
            continue
        except getonboard.DeadlineReached as exc:
            jobs, timed_out = exc.partial, True
        for raw in jobs:
            try:
                posting = getonboard.normalize(raw)
            except (KeyError, TypeError, ValueError, AttributeError):
                logger.warning("Skipped an unreadable Get on Board job: %r", str(raw)[:200])
                continue
            postings.setdefault(posting["external_id"], posting)
        if timed_out:
            break
    return postings, errors, timed_out


def _store(postings, prefs):
    """(new opportunities, how many the filters dropped) of postings not seen before."""
    known = set(
        Opportunity.objects.filter(source=Source.GETONBOARD, external_id__in=list(postings)).values_list(
            "external_id", flat=True
        )
    )
    tracked = {_comparable_url(u) for u in JobApplication.objects.exclude(job_url="").values_list("job_url", flat=True)}
    skills = cv_skills()
    new, filtered = [], 0
    for external_id, posting in postings.items():
        if external_id in known or _comparable_url(posting["url"]) in tracked:
            continue
        if not matching.passes_filters(posting, prefs):
            filtered += 1
            continue
        score, reasons = matching.score(posting, prefs, skills)
        fields = {k: v for k, v in posting.items() if k != "remote_modality"}
        new.append(Opportunity(source=Source.GETONBOARD, score=score, reasons=reasons, **fields))
    # A concurrent run may have stored some of them first: those rows are skipped.
    Opportunity.objects.bulk_create(new, ignore_conflicts=True)
    return new, filtered


def fetch_opportunities(trigger=FetchRun.Trigger.MANUAL, clock=time.monotonic):
    """One run. Never raises for source or data problems: they end up in the FetchRun."""
    run = _start_run(trigger)
    try:
        prefs = SearchPreferences.load()
        prefs.keywords = [k.strip() for k in prefs.keywords if isinstance(k, str) and k.strip()]
        if not prefs.keywords:
            return _finish(run, ok=False, error_code=FetchRun.ErrorCode.NO_KEYWORDS, error="No keywords to search.")
        deadline = clock() + RUN_BUDGET_SECONDS
        postings, errors, timed_out = _read_source(prefs, deadline, clock)
        new, filtered = _store(postings, prefs)
        high = sum(1 for o in new if o.score >= HIGH_SCORE)
        if high:
            notify_new_opportunities(high)
        if timed_out:
            errors.append(f"Stopped after {RUN_BUDGET_SECONDS} s; the rest is read on the next run.")
        code = FetchRun.ErrorCode.TIME_BUDGET if timed_out else FetchRun.ErrorCode.SOURCE_ERROR if errors else ""
        return _finish(
            run,
            ok=not errors,
            fetched_count=len(postings),
            new_count=len(new),
            filtered_count=filtered,
            high_score_count=high,
            error_code=code,
            error="; ".join(errors),
        )
    except Exception as exc:
        logger.exception("Opportunities run %s failed", run.pk)
        return _finish(run, ok=False, error_code=FetchRun.ErrorCode.UNEXPECTED, error=str(exc)[:500])


# --- Inbox actions ----------------------------------------------------------

TRANSITIONS = {
    "save": ({Opportunity.Status.NEW, Opportunity.Status.DISMISSED}, Opportunity.Status.SAVED),
    "dismiss": ({Opportunity.Status.NEW, Opportunity.Status.SAVED}, Opportunity.Status.DISMISSED),
    "restore": ({Opportunity.Status.SAVED, Opportunity.Status.DISMISSED}, Opportunity.Status.NEW),
}


@transaction.atomic
def transition(opportunity, action, reason=""):
    allowed, target = TRANSITIONS[action]
    current = Opportunity.objects.select_for_update().get(pk=opportunity.pk)
    if current.status not in allowed:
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
    name = (name or "").strip()[:200] or UNKNOWN_COMPANY
    return Company.objects.filter(name__iexact=name).first() or Company.objects.create(name=name)


@transaction.atomic
def apply(opportunity):
    """Creates a draft application prefilled from the posting and links it back."""
    current = Opportunity.objects.select_for_update().get(pk=opportunity.pk)
    if current.status == Opportunity.Status.APPLIED:
        raise InvalidTransition("This opportunity already has an application.")
    application = JobApplication.objects.create(
        company=_company(current.company_name),
        position_title=current.title[:200],
        job_url=current.url[:500],
        source_id=_getonboard_source().key,
        status_id=_draft_status_key(),
        applied_at=None,
        salary_min=current.salary_min,
        salary_max=current.salary_max,
        salary_currency=current.salary_currency,
        salary_period=current.salary_period,
        work_mode=current.work_mode,
        location=current.location[:120],
        seniority=current.seniority,
        job_description=current.description,
    )
    current.status = Opportunity.Status.APPLIED
    current.application = application
    current.dismiss_reason = ""
    current.save(update_fields=["status", "application", "dismiss_reason", "updated_at"])
    return current
