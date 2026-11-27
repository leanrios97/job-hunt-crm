"""Persistence of the tracker app: the ORM queries behind views, serializers and services.

Reporting queries over many rows live in metrics.py (a read model); the notification sync
stays next to the Notification model.
"""

from django.db import transaction
from django.db.models import Count, Exists, Max, OuterRef, Prefetch, Q
from django.db.models.functions import TruncWeek
from django.utils import timezone

from . import metrics
from .models import (
    AppSettings,
    ApplicationEvent,
    ApplicationSource,
    ApplicationStage,
    ApplicationStatus,
    Attachment,
    Company,
    Contact,
    JobApplication,
    Notification,
    Prospect,
    ProspectEvent,
)

# The catalog FKs are rendered by key, which needs the related rows.
APPLICATION_RELATED = ("company", "cv_variant", "status", "source", "stage_reached")


# --- Querysets backing the CRUD viewsets ---


def company_queryset():
    # Meta.ordering is dropped for aggregate queries, so order explicitly.
    return Company.objects.annotate(application_count=Count("applications")).order_by("name")


def contact_queryset():
    # `has_prospect` feeds the serializer and the `contacted` filter in one query.
    return Contact.objects.select_related("company").annotate(
        has_prospect=Exists(Prospect.objects.filter(contact=OuterRef("pk")))
    )


def application_queryset():
    return JobApplication.objects.select_related(*APPLICATION_RELATED).prefetch_related(
        Prefetch("contacts", queryset=Contact.objects.order_by("full_name"))
    )


def event_queryset():
    return ApplicationEvent.objects.select_related("application__company", "contact")


def attachment_queryset():
    return Attachment.objects.visible()


def prospect_queryset():
    return Prospect.objects.select_related("company", "contact", "application")


def notification_queryset():
    return Notification.objects.select_related(
        "application__company", "prospect__company", "prospect__contact"
    )


def catalog_queryset(model):
    """Catalog items in settings order, each with the number of applications using it."""
    # Meta.ordering is dropped for aggregate queries, so order explicitly.
    return model.objects.annotate(usage_count=Count("applications")).order_by("order", "id")


def all_catalog_items(model):
    return model.objects.all()


def all_applications():
    return JobApplication.objects.all()


# --- Applications ---


def detailed_applications():
    """Applications with everything the serializer renders, loaded up front."""
    return JobApplication.objects.select_related(*APPLICATION_RELATED).prefetch_related("contacts")


def application_with_related(pk):
    return detailed_applications().get(pk=pk)


def applications_of_contact(contact):
    return detailed_applications().filter(contacts=contact)


def events_of_contact(contact):
    return ApplicationEvent.objects.filter(contact=contact).select_related(
        "application__company", "contact"
    )


def find_application(pk):
    return JobApplication.objects.filter(pk=pk).first()


def record_note(application, description, date):
    """A bookkeeping note on the timeline.

    bulk_create skips ApplicationEvent.save(), so the note does not count as contact and
    leaves last_contact_at (and staleness) untouched.
    """
    ApplicationEvent.objects.bulk_create(
        [
            ApplicationEvent(
                application=application,
                date=date,
                event_type=ApplicationEvent.EventType.NOTE,
                description=description,
            )
        ]
    )


def clear_next_action(application):
    application.next_action = ""
    application.next_action_due = None
    application.save(update_fields=["next_action", "next_action_due", "updated_at"])


# --- Companies and contacts ---


def company_exists(pk):
    return Company.objects.filter(pk=pk).exists()


def find_contact(pk):
    return Contact.objects.filter(pk=pk).first()


# --- Catalogs ---


def catalog_key_exists(model, key):
    return model.objects.filter(key=key).exists()


def next_catalog_order(model):
    top = model.objects.aggregate(top=Max("order"))["top"]
    return 0 if top is None else top + 1


def catalog_rows(model, *fields):
    return list(model.objects.values(*fields))


def catalog_keys(model):
    return list(model.objects.values_list("key", flat=True))


def catalog_ids(model):
    return set(model.objects.values_list("id", flat=True))


def set_catalog_order(model, ids):
    with transaction.atomic():
        for position, pk in enumerate(ids):
            model.objects.filter(pk=pk).update(order=position)


# --- Settings ---


def load_settings():
    return AppSettings.load()


# --- Attachments ---


def visible_attachments_by_id(ids):
    return Attachment.objects.visible().in_bulk(set(ids))


def claim_attachments(ids):
    """Flag visible attachments as sent to the assistant; returns how many rows matched."""
    return Attachment.objects.visible().filter(pk__in=ids).update(sent_to_assistant=True)


# --- Prospects ---


def prospect_events(prospect):
    return prospect.events.select_related("contact")


def add_prospect_event(prospect, **fields):
    return ProspectEvent.objects.create(prospect=prospect, contact_id=prospect.contact_id, **fields)


def lock_prospect(pk):
    return Prospect.objects.select_for_update().get(pk=pk)


def find_status(key):
    return ApplicationStatus.objects.filter(key=key).first()


def outreach_source(key):
    """The source with `key`, created blank and ordered last when the database lacks it."""
    source, _ = ApplicationSource.objects.get_or_create(
        key=key, defaults={"label": "", "order": next_catalog_order(ApplicationSource)}
    )
    return source


def create_application(**fields):
    return JobApplication.objects.create(**fields)


def link_contact(application, contact_id):
    application.contacts.add(contact_id)


# --- Notifications ---


def mark_all_notifications_read():
    return Notification.objects.visible().unread().update(read_at=timezone.now())


# --- Dashboard ---


def application_status_counts():
    return dict(JobApplication.objects.values_list("status").annotate(n=Count("id")).order_by())


def stale_applications(limit):
    """(the first `limit` stale applications, oldest reference date first; total stale count)."""
    queryset = detailed_applications().stale().order_by("reference_date")
    page = list(queryset[:limit])
    # Evaluate the list once; only a full page needs a COUNT for the real total.
    return page, (len(page) if len(page) < limit else queryset.count())


def recent_events(limit):
    return list(
        ApplicationEvent.objects.select_related("application__company", "contact").order_by(
            "-date", "-id"
        )[:limit]
    )


def next_action_summary(today, week_end, limit):
    """(counts of open applications with a next step, the `limit` soonest of them)."""
    pending = JobApplication.objects.with_next_action()
    counts = pending.aggregate(
        total=Count("id"),
        overdue_count=Count("id", filter=Q(next_action_due__lt=today)),
        today_count=Count("id", filter=Q(next_action_due=today)),
        next_7_days_count=Count(
            "id", filter=Q(next_action_due__gt=today, next_action_due__lte=week_end)
        ),
    )
    applications = (
        pending.select_related(*APPLICATION_RELATED)
        .prefetch_related("contacts")
        .order_by("next_action_due", "id")[:limit]
    )
    return counts, list(applications)


def sent_applications_per_week(first_week_start):
    """[(week start date or datetime, count)] of sent applications (no drafts) since the date."""
    weekly = (
        metrics.population(first_week_start)
        .annotate(week=TruncWeek("applied_at"))
        .values("week")
        .annotate(n=Count("id"))
        .order_by()
    )
    return [(row["week"], row["n"]) for row in weekly]


# --- Lookups for the opportunities app ---


def job_urls():
    return list(JobApplication.objects.exclude(job_url="").values_list("job_url", flat=True))


def applications_with_job_url():
    rows = JobApplication.objects.exclude(job_url="").order_by("id").only("id", "job_url")
    return [(row.id, row.job_url) for row in rows]


def find_company_by_name(name):
    return Company.objects.filter(name__iexact=name).first()


def create_company(name):
    return Company.objects.create(name=name)


def find_source(key):
    return ApplicationSource.objects.filter(key=key).first()


def create_source(key, label):
    return ApplicationSource.objects.create(
        key=key, label=label, order=(ApplicationSource.objects.aggregate(top=Max("order"))["top"] or 0) + 1
    )


def status_exists(key):
    return ApplicationStatus.objects.filter(key=key).exists()
