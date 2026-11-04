"""Stores what each Claude call used. Never fatal: a failure is logged and ignored."""

import logging

from django.utils import timezone

from .models import UsageRecord

logger = logging.getLogger(__name__)

TOKEN_FIELDS = (
    "input_tokens",
    "output_tokens",
    "cache_creation_5m_input_tokens",
    "cache_creation_1h_input_tokens",
    "cache_read_input_tokens",
)


def record_calls(thread_id, calls, now=None):
    """One UsageRecord per entry of `calls` ({"model", "kind", token fields}).

    Returns the records created, or [] when recording failed.
    """
    if not calls:
        return []
    try:
        from assistant.models import Conversation

        now = now or timezone.now()
        conversation_id = (
            Conversation.objects.filter(thread_id=thread_id).values_list("id", flat=True).first()
            if thread_id
            else None
        )
        records = [
            UsageRecord(
                created_at=now,
                model=str(call.get("model") or "unknown"),
                kind=str(call.get("kind") or "message"),
                thread_id=thread_id or "",
                conversation_id=conversation_id,
                **{name: max(int(call.get(name) or 0), 0) for name in TOKEN_FIELDS},
            )
            for call in calls
        ]
        return UsageRecord.objects.bulk_create(records)
    except Exception:
        logger.exception("Could not record Claude usage (thread %s)", thread_id)
        return []
