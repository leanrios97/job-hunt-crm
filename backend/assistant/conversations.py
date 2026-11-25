"""The conversation index: one Conversation row per assistant thread.

record_turn() runs on every turn once its message is checkpointed (so a turn turned away
before that leaves no row); the first one creates the row with a title taken from the
message (no model call) and links it to the record on screen. Later turns only bump
last_message_at, so a rename or a changed link is never undone.
"""

import re

from django.utils import timezone

from tracker import services as tracker

from . import history as threads
from . import repositories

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
        application = tracker.find_application(pk)
        return {"application": application, "company_id": application.company_id} if application else {}
    if kind == "company":
        return {"company_id": pk} if tracker.company_exists(pk) else {}
    if kind == "contact":
        contact = tracker.find_contact(pk)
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
    return repositories.get_or_create_conversation(thread_id, defaults)


def record_turn(thread_id, text, context, references=(), *, history=(), started_at=None):
    """Indexes a turn whose message was just checkpointed on `thread_id`.

    `history` is the thread before this turn. A thread that already had messages but no
    row (started before the index, not backfilled yet) is indexed as the backfill would:
    title and links from its first turn, created_at from `started_at()`, its first
    checkpoint's time.
    """
    row = repositories.find_conversation(thread_id)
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
    repositories.touch_conversation(row, now)
    return row
