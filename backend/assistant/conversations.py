"""The conversation index: one Conversation row per assistant thread.

record_turn() runs on every turn once its message is checkpointed (so a turn turned away
before that leaves no row); the first one creates the row with a title taken from the
message (no model call) and links it to the record on screen. Later turns only bump
last_message_at, so a rename or a changed link is never undone.
"""

import re

from django.db import IntegrityError, transaction
from django.utils import timezone

from tracker.models import Company, Contact, JobApplication

from . import history as threads
from .models import Conversation

TITLE_LENGTH = 60
FALLBACK_TITLE = "Conversation"


def default_title(text, references=()):
    """The first message, on one line and cut at TITLE_LENGTH; else the first file's name."""
    title = re.sub(r"\s+", " ", text or "").strip()
    if not title and references:
        title = references[0]["name"].strip()
    if len(title) > TITLE_LENGTH:
        title = title[: TITLE_LENGTH - 1].rstrip() + "…"
    return title or FALLBACK_TITLE


def links_for(entity):
    """The FKs to prefill for a page entity ({"type", "id"}); unknown records link nothing."""
    if not entity:
        return {}
    kind, pk = entity["type"], entity["id"]
    if kind == "application":
        application = JobApplication.objects.filter(pk=pk).first()
        return {"application": application, "company_id": application.company_id} if application else {}
    if kind == "company":
        return {"company_id": pk} if Company.objects.filter(pk=pk).exists() else {}
    if kind == "contact":
        contact = Contact.objects.filter(pk=pk).first()
        return {"contact": contact, "company_id": contact.company_id} if contact else {}
    return {}


def create(thread_id, title, entity, *, created_at=None, last_message_at=None):
    """Creates the row unless the thread already has one. Returns (row, created)."""
    now = timezone.now()
    defaults = {
        "title": title,
        "created_at": created_at or now,
        "last_message_at": last_message_at or now,
        **links_for(entity),
    }
    try:
        with transaction.atomic():
            return Conversation.objects.get_or_create(thread_id=thread_id, defaults=defaults)
    except IntegrityError:  # created meanwhile by another process
        return Conversation.objects.get(thread_id=thread_id), False


def record_turn(thread_id, text, context, references=(), *, history=(), started_at=None):
    """Indexes a turn whose message was just checkpointed on `thread_id`.

    `history` is the thread before this turn. A thread that already had messages but no
    row (started before the index, not backfilled yet) is indexed as the backfill would:
    title and links from its first turn, created_at from `started_at()`, its first
    checkpoint's time.
    """
    row = Conversation.objects.filter(thread_id=thread_id).first()
    if row is None:
        entity, created_at = context.get("entity"), None
        first = threads.first_user_turn(history)
        if first is not None:
            text, entity, references = first
            created_at = started_at() if started_at else None
        row, created = create(thread_id, default_title(text, references), entity, created_at=created_at)
        if created:
            return row
    now = timezone.now()
    Conversation.objects.filter(pk=row.pk).update(last_message_at=now, updated_at=now)
    return row
