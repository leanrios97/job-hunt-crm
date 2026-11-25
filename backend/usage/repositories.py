"""Persistence of the usage app: every ORM query lives here."""

from django.apps import apps

from .models import ModelPrice, UsageRecord


def all_prices():
    return ModelPrice.objects.all()


def create_price(**fields):
    return ModelPrice.objects.create(**fields)


def records_between(start, end):
    """Records created in [start, end), oldest first."""
    return UsageRecord.objects.filter(created_at__gte=start, created_at__lt=end).order_by("created_at")


def records_with_thread_prefix(prefix, since):
    return UsageRecord.objects.filter(thread_id__startswith=prefix, created_at__gte=since)


def bulk_create_records(records):
    return UsageRecord.objects.bulk_create(records)


def conversations_by_thread(thread_ids):
    """{thread_id: conversation} for the assistant conversations that still exist.

    The model is resolved by label so usage never imports the assistant app.
    """
    conversation_model = apps.get_model("assistant", "Conversation")
    return {c.thread_id: c for c in conversation_model.objects.filter(thread_id__in=list(thread_ids))}
