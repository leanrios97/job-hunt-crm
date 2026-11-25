"""Persistence of the assistant app: the ORM queries behind conversations."""

from django.db import IntegrityError, transaction

from .models import Conversation


def conversation_queryset():
    return Conversation.objects.select_related("application__company", "company", "contact")


def find_conversation(thread_id):
    return Conversation.objects.filter(thread_id=thread_id).first()


def get_or_create_conversation(thread_id, defaults):
    """(row, created); a row created meanwhile by another process counts as existing."""
    try:
        with transaction.atomic():
            return Conversation.objects.get_or_create(thread_id=thread_id, defaults=defaults)
    except IntegrityError:
        return Conversation.objects.get(thread_id=thread_id), False


def touch_conversation(row, now):
    Conversation.objects.filter(pk=row.pk).update(last_message_at=now, updated_at=now)


def delete_conversation_and(conversation, also):
    """Delete the row and run `also()` inside the same transaction: if it raises, the row stays."""
    with transaction.atomic():
        conversation.delete()
        also()
