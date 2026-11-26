"""Use cases of the tracker app: what the views, and the other apps, call.

Queries live in repositories.py; nothing here touches the ORM directly.
"""

import datetime as dt

from django.db import transaction

from . import metrics, prospects, repositories
from .models import (
    ApplicationEvent,
    ApplicationSource,
    ApplicationStage,
    ApplicationStatus,
    Company,
    JobApplication,
    local_today,
    sync_stale_notifications,
)
from .repositories import (  # noqa: F401  (querysets handed to the CRUD viewsets)
    attachment_queryset,
    application_queryset,
    catalog_queryset,
    company_queryset,
    contact_queryset,
    event_queryset,
    notification_queryset,
    prospect_queryset,
)

WEEKS_IN_DASHBOARD = 8
STALE_IN_DASHBOARD = 20
NEXT_ACTIONS_IN_DASHBOARD = 10
NEXT_ACTIONS_HORIZON_DAYS = 7
RECENT_EVENTS_IN_DASHBOARD = 10


# Runs the decorated function in one database transaction (for the serializers' multi-write saves).
in_transaction = transaction.atomic


# --- Lookups for other apps (they never import the tracker models) ---


def find_application(pk):
    return repositories.find_application(pk)


def company_exists(pk):
    return repositories.company_exists(pk)


def find_contact(pk):
    return repositories.find_contact(pk)


def visible_attachments_by_id(ids):
    return repositories.visible_attachments_by_id(ids)


def claim_attachments(ids):
    """Flag the attachments as sent to the assistant; returns how many rows matched."""
    return repositories.claim_attachments(ids)


# --- Applications ---


def contact_activity(contact):
    """(applications that involve the contact, events that mention it)."""
    return repositories.applications_of_contact(contact), repositories.events_of_contact(contact)


def record_status_change(application, previous_status):
    # Keys, not labels: they are stable even if the status is renamed later.
    repositories.record_note(
        application,
        f"Status changed: {previous_status} → {application.status_id}",
        local_today(),
    )


def complete_next_action(application):
    """Log the next step as done on the timeline and clear it."""
    with transaction.atomic():
        repositories.record_note(application, f"Next step done: {application.next_action}", local_today())
        repositories.clear_next_action(application)
    return application


# --- Attachments ---


def remove_attachment(attachment):
    attachment.remove()


# --- Prospects ---


def prospect_events(prospect):
    return repositories.prospect_events(prospect)


def convert_prospect(prospect, position_title):
    """(application with its related rows loaded, created). Raises prospects.TransitionError."""
    application, created = prospects.convert(prospect.pk, position_title)
    return repositories.application_with_related(application.pk), created


# --- Catalogs and settings ---


def catalog_choices(model, *extra):
    """Every item, inactive ones included: they still label existing applications.

    `label` is blank for built-ins, meaning "use the UI translation for the key".
    """
    fields = ("key", "label", *extra, "is_active", "is_default")
    return [
        {"value": row["key"], **{k: v for k, v in row.items() if k != "key"}}
        for row in repositories.catalog_rows(model, *fields)
    ]


def all_catalog_choices():
    return {
        "status": catalog_choices(ApplicationStatus, "color", "counts_as_active", "is_closed"),
        "stage_reached": catalog_choices(ApplicationStage),
        "source": catalog_choices(ApplicationSource),
    }


def save_catalog_item(serializer):
    """Save in a transaction. IntegrityError means another request changed the default."""
    with transaction.atomic():
        serializer.save()


def delete_catalog_item(item):
    item.delete()


class ReorderMismatch(Exception):
    """The ids sent are not exactly the catalog's items."""


def reorder_catalog(model, ids):
    if len(ids) != len(set(ids)) or set(ids) != repositories.catalog_ids(model):
        raise ReorderMismatch
    repositories.set_catalog_order(model, ids)


def load_settings():
    return repositories.load_settings()


# --- Notifications ---


def list_notifications():
    """Generate the due notifications, then return (visible rows, total, unread)."""
    with transaction.atomic():
        sync_stale_notifications()
    visible = repositories.notification_queryset().visible()
    return visible, visible.count(), visible.unread().count()


def mark_notification_read(notification):
    notification.mark_read()
    return notification


def dismiss_notification(notification):
    notification.dismiss()
    return notification


def mark_all_notifications_read():
    return repositories.mark_all_notifications_read()


# --- Metrics (definitions in metrics.py) ---


def conversion_metrics(period, group_by, min_age_days):
    return metrics.conversion(period, group_by, min_age_days)


def prospect_metrics(period):
    return metrics.prospects(period)


# --- Dashboard ---


def applications_per_week(today):
    current_week_start = today - dt.timedelta(days=today.weekday())
    first_week_start = current_week_start - dt.timedelta(weeks=WEEKS_IN_DASHBOARD - 1)
    buckets = {first_week_start + dt.timedelta(weeks=i): 0 for i in range(WEEKS_IN_DASHBOARD)}
    for week, count in repositories.sent_applications_per_week(first_week_start):
        week = week.date() if isinstance(week, dt.datetime) else week
        if week in buckets:
            buckets[week] += count
    return [{"week_start": week.isoformat(), "count": n} for week, n in buckets.items()]


def next_actions(today):
    """Open applications with a next step, soonest (so overdue) first: counts and the top rows."""
    week_end = today + dt.timedelta(days=NEXT_ACTIONS_HORIZON_DAYS)
    counts, applications = repositories.next_action_summary(today, week_end, NEXT_ACTIONS_IN_DASHBOARD)
    return {**counts, "applications": applications}


def status_counts():
    """Applications per status, every catalog status in board order (zeros included)."""
    counts = repositories.application_status_counts()
    # The dict keeps the catalog order in the JSON.
    return {key: counts.get(key, 0) for key in repositories.catalog_keys(ApplicationStatus)}


def dashboard(today=None):
    """Everything the dashboard shows, as model instances and plain values (not serialized)."""
    today = today or local_today()
    status_counts_by_key = status_counts()
    stale_page, stale_count = repositories.stale_applications(STALE_IN_DASHBOARD)
    ghosting_count, ghosting_days = metrics.ghosting(today)
    return {
        "status_counts": status_counts_by_key,
        "active_count": metrics.active_count(),
        "stale_count": stale_count,
        "stale_applications": stale_page,
        "ghosting_count": ghosting_count,
        "ghosting_days": ghosting_days,
        "response_rate_90d": metrics.response_rate_90d(today),
        "prospects": metrics.prospects_summary(today),
        "next_actions": next_actions(today),
        "applications_per_week": applications_per_week(today),
        "recent_events": repositories.recent_events(RECENT_EVENTS_IN_DASHBOARD),
    }


# --- Public interface for the opportunities app ---


def tracked_job_urls():
    """Job URLs of every application that has one."""
    return repositories.job_urls()


def applications_with_job_url():
    """[(id, job_url)] of the applications that have a job URL, oldest first."""
    return repositories.applications_with_job_url()


def _fit(model, values):
    """`values` with every string cut to the model field's max_length."""
    fitted = {}
    for name, value in values.items():
        max_length = getattr(model._meta.get_field(name), "max_length", None)
        fitted[name] = value[:max_length] if isinstance(value, str) and max_length else value
    return fitted


def create_draft_application(
    *, company_name, fallback_company, source_key, source_label, preferred_status_key, texts, **fields
):
    """A new application from a posting: company found by name (or created), catalog source
    created when missing, `preferred_status_key` when it exists (else the default status).

    `texts` holds position_title, job_url and location, cut to the model's limits.
    """
    name = _fit(Company, {"name": (company_name or "").strip()})["name"] or fallback_company
    company = repositories.find_company_by_name(name) or repositories.create_company(name)
    source = repositories.find_source(source_key) or repositories.create_source(source_key, source_label)
    status_key = (
        preferred_status_key
        if repositories.status_exists(preferred_status_key)
        else ApplicationStatus.default_key()
    )
    return repositories.create_application(
        company=company,
        source_id=source.key,
        status_id=status_key,
        applied_at=None,
        **_fit(JobApplication, texts),
        **fields,
    )
