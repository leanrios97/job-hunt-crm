"""Compact JSON rows the tools return: ids, names and the fields the model acts on."""

from tracker.models import AppSettings, JobApplication, Prospect
from tracker.services import contact_queryset

from .. import attachments as files
from .registry import ToolError

DEFAULT_LIMIT = 20
MAX_LIMIT = 50
MAX_EVENTS = 30

# Catalog items come along so rows can carry their human label next to the key.
APPLICATIONS = JobApplication.objects.select_related("company", "status", "stage_reached", "source")
PROSPECTS = Prospect.objects.select_related("company", "contact")
# Annotated with `has_prospect` (whether any prospect targets the contact).
CONTACTS = contact_queryset()

# Tool inputs name foreign keys `<thing>_id`; the serializers call them `<thing>`.
RENAMES = {
    "company_id": "company",
    "contact_id": "contact",
    "contact_ids": "contacts",
    "cv_variant_id": "cv_variant",
    "application_id": "application",
}


def payload(arguments, exclude=("id",)):
    return {RENAMES.get(k, k): v for k, v in arguments.items() if k not in exclude}


def get(queryset, pk, label):
    try:
        return queryset.get(pk=pk)
    except queryset.model.DoesNotExist:
        raise ToolError(f"{label} {pk} not found.") from None


def save(serializer):
    if not serializer.is_valid():
        raise ToolError(serializer.errors)
    return serializer.save()


def limit(arguments):
    return max(1, min(arguments.get("limit") or DEFAULT_LIMIT, MAX_LIMIT))


def page(queryset, arguments, row):
    return {"count": queryset.count(), "results": [row(item) for item in queryset[: limit(arguments)]]}


def attachment_row(attachment):
    return {
        "id": attachment.id,
        "name": attachment.original_name,
        "media_type": attachment.media_type,
        "size": attachment.size,
        "application_id": attachment.application_id,
        "readable": files.read_problem(attachment) is None,
    }


def application_row(app, stale_after_days=None):
    if stale_after_days is None:
        stale_after_days = AppSettings.current_stale_after_days()
    return {
        "id": app.pk,
        "position_title": app.position_title,
        "company_id": app.company_id,
        "company": app.company.name,
        "status": app.status_id,
        "status_label": str(app.status),
        "stage_reached": app.stage_reached_id,
        "stage_reached_label": str(app.stage_reached),
        "applied_at": app.applied_at,
        "last_contact_at": app.last_contact_at,
        "next_action": app.next_action,
        "next_action_due": app.next_action_due,
        "is_stale": app.is_stale_after(stale_after_days),
    }


def application_rows():
    """Row builder that reads the stale setting once for a whole list."""
    stale_after_days = AppSettings.current_stale_after_days()
    return lambda app: application_row(app, stale_after_days)


def company_row(company):
    return {
        "id": company.pk,
        "name": company.name,
        "industry": company.industry,
        "location": company.location,
        "website": company.website,
    }


def contact_row(contact):
    return {
        "id": contact.pk,
        "full_name": contact.full_name,
        "role": contact.role,
        "level": contact.level,
        "level_label": contact.get_level_display(),
        "email": contact.email,
        "company_id": contact.company_id,
        "company": contact.company.name if contact.company_id else None,
        "has_prospect": _has_prospect(contact),
    }


def _has_prospect(contact):
    # Rows read through CONTACTS carry the annotation; a just-saved contact does not.
    annotated = getattr(contact, "has_prospect", None)
    return annotated if annotated is not None else contact.prospects.exists()


def prospect_row(prospect):
    return {
        "id": prospect.pk,
        "company_id": prospect.company_id,
        "company": prospect.company.name,
        "contact_id": prospect.contact_id,
        "contact": prospect.contact.full_name if prospect.contact_id else None,
        "segment": prospect.segment,
        "segment_label": prospect.get_segment_display(),
        "channel": prospect.channel,
        "channel_label": prospect.get_channel_display(),
        "status": prospect.status,
        "status_label": prospect.get_status_display(),
        "close_reason": prospect.close_reason,
        "close_reason_label": prospect.get_close_reason_display(),
        "next_action": prospect.next_action,
        "next_action_due": prospect.next_action_due,
        "application_id": prospect.application_id,
    }


def event_row(event):
    return {
        "id": event.pk,
        "date": event.date,
        "event_type": event.event_type,
        "description": event.description,
        "contact": event.contact.full_name if event.contact_id else None,
    }
