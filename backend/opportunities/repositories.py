"""Persistence of the opportunities app: every ORM query lives here.

Services, views and read models call these functions; they hold no business rules.
"""

from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import Substr

from .models import FetchRun, Lease, Opportunity, SearchPreferences, Source

# --- Fetch runs ---


def runs_of(source):
    return FetchRun.objects.filter(source=source)


def latest_run(source):
    return runs_of(source).order_by("-started_at", "-id").first()


def last_success_started_at(source):
    return runs_of(source).filter(ok=True).order_by("-started_at").values_list("started_at", flat=True).first()


def close_stale_runs(cutoff, **fields):
    """Close the runs still open that started before `cutoff`; returns how many."""
    return FetchRun.objects.filter(finished_at__isnull=True, started_at__lt=cutoff).update(**fields)


def create_run(**fields):
    """Insert an open run; the one_open_run_per_source constraint is the lock (IntegrityError)."""
    with transaction.atomic():
        return FetchRun.objects.create(**fields)


def finish_run_if_open(run_pk, **fields):
    """Update the run only when it is still open; True when this call closed it."""
    return bool(FetchRun.objects.filter(pk=run_pk, finished_at__isnull=True).update(**fields))


def update_run(run_pk, **fields):
    FetchRun.objects.filter(pk=run_pk).update(**fields)


def month_billed_items(source, since):
    return runs_of(source).filter(started_at__gte=since).aggregate(n=Sum("billed_items"))["n"] or 0


def month_figures(source, since):
    """(billed items, number of runs that started a billed Apify run) since `since`."""
    figures = runs_of(source).filter(started_at__gte=since).aggregate(
        items=Sum("billed_items"), started=Count("id", filter=Q(billed_items__gt=0))
    )
    return figures["items"] or 0, figures["started"]


def has_productive_run_since(source, since):
    """A finished run of `source` that returned items and started at or after `since`."""
    return runs_of(source).filter(finished_at__isnull=False, started_at__gte=since, fetched_count__gt=0).exists()


# --- Preferences ---


def load_preferences():
    return SearchPreferences.load()


def peek_preferences():
    return SearchPreferences.peek()


# --- Opportunities ---


def opportunity_queryset():
    return Opportunity.objects.all()


def inbox_rows(rows, *, status=None, kind=None, sources=None, work_mode=None, min_score=None):
    """`rows` narrowed by the inbox filters that were given."""
    if status:
        rows = rows.filter(status=status)
    if kind:
        rows = rows.filter(kind=kind)
    if sources:
        rows = rows.filter(source__in=sources)
    if work_mode:
        rows = rows.filter(work_mode=work_mode)
    if min_score is not None:
        rows = rows.filter(score__gte=min_score)
    return rows


def visible_opportunities():
    return Opportunity.objects.visible().order_by()


def status_counts(rows):
    return {row["status"]: row["n"] for row in rows.values("status").annotate(n=Count("id"))}


def kind_status_counts(rows):
    return [(row["kind"], row["status"], row["n"]) for row in rows.values("kind", "status").annotate(n=Count("id"))]


def source_counts(rows):
    return {row["source"]: row["n"] for row in rows.values("source").annotate(n=Count("id"))}


def only_sources(rows, sources):
    return rows.filter(source__in=sources) if sources else rows


def pending_post_count(rows):
    """Visible new posts the model has not read yet."""
    return rows.filter(
        kind=Opportunity.Kind.POST, status=Opportunity.Status.NEW, extracted_at__isnull=True
    ).count()


def known_external_ids(source, external_ids):
    return set(
        Opportunity.objects.filter(source=source, external_id__in=list(external_ids)).values_list(
            "external_id", flat=True
        )
    )


def recent_external_ids(source, limit):
    return list(
        Opportunity.objects.filter(source=source).order_by("-fetched_at", "-id").values_list(
            "external_id", flat=True
        )[:limit]
    )


def insert_opportunity(opportunity):
    """Insert in its own savepoint; False when another writer stored the same row first."""
    try:
        with transaction.atomic():
            opportunity.save(force_insert=True)
    except IntegrityError:
        return False
    return True


def lock_opportunity(pk):
    return Opportunity.objects.select_for_update().get(pk=pk)


def save_fields(opportunity, fields):
    opportunity.save(update_fields=fields)


def unread_posts(exclude, limit):
    """Stored posts that are still new, visible in the inbox and never read, newest first."""
    rows = Opportunity.objects.visible().filter(
        kind=Opportunity.Kind.POST, status=Opportunity.Status.NEW, extracted_at__isnull=True
    )
    return list(rows.exclude(pk__in=list(exclude)).order_by("-_effective_date", "-id")[:limit])


def store_analysis(opportunity_pk, **fields):
    Opportunity.objects.filter(pk=opportunity_pk).update(**fields)


def count_rule_dismissed(reasons):
    return Opportunity.objects.visible().filter(
        status=Opportunity.Status.DISMISSED, dismiss_reason__in=reasons
    ).count()


def dismissed_rows(lower=None, upper=None, sources=None):
    rows = Opportunity.objects.filter(status=Opportunity.Status.DISMISSED).order_by()
    if lower:
        rows = rows.filter(dismissed_at__gte=lower)
    if upper:
        rows = rows.filter(dismissed_at__lt=upper)
    if sources:
        rows = rows.filter(source__in=sources)
    return rows


# --- Exclusion rules (bulk reads and chunked updates) ---


def new_rows_for_rules(max_chars):
    """Iterator of dicts of the new, visible, unlinked, not-restored rows the rules judge,
    newest first, with the description cut to `max_chars` (as `text`)."""
    return (
        Opportunity.objects.visible()
        .filter(status=Opportunity.Status.NEW, application__isnull=True, rules_exempt=False)
        .order_by("-id")
        .values(
            "id", "source", "kind", "title", "company_name", "author_name", "author_url", "english_level",
            text=Substr("description", 1, max_chars),
        )
    )


def update_new_rows(ids, **update):
    """Apply `update` to the rows among `ids` that are still new and not exempt."""
    return Opportunity.objects.filter(pk__in=ids, status=Opportunity.Status.NEW, rules_exempt=False).update(**update)


def store_rule_evidence(chunk, reasons, now):
    """Store evidence only on rows this apply dismissed (at `now`, without evidence yet)."""
    Opportunity.objects.filter(
        status=Opportunity.Status.DISMISSED, dismiss_reason__in=reasons, rule_evidence="", updated_at=now
    ).bulk_update(chunk, ["rule_evidence"])


def rule_dismissed_rows(reasons):
    """Iterator of (id, reason) of the visible rows the rules dismissed."""
    return (
        Opportunity.objects.visible()
        .filter(status=Opportunity.Status.DISMISSED, dismiss_reason__in=reasons)
        .order_by("id")
        .values_list("id", "dismiss_reason")
    )


def restore_rule_dismissed(ids, reasons, **update):
    return Opportunity.objects.filter(
        pk__in=ids, status=Opportunity.Status.DISMISSED, dismiss_reason__in=reasons
    ).update(**update)


# --- Analysis lease ---


def release_expired_leases(name, now):
    Lease.objects.filter(name=name, expires_at__lte=now).delete()


def create_lease(**fields):
    """Insert the lease; IntegrityError means another holder has it."""
    with transaction.atomic():
        Lease.objects.create(**fields)


def delete_lease(name, token):
    Lease.objects.filter(name=name, token=token).delete()
