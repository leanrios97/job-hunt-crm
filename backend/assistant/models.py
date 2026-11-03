from django.db import models
from django.utils import timezone

from tracker.models import Company, Contact, JobApplication

TITLE_MAX_LENGTH = 120


class Conversation(models.Model):
    """An index row for one assistant thread, so threads can be listed, renamed and linked.

    The messages themselves stay in the LangGraph checkpointer (assistant.sqlite3), keyed
    by the same thread_id; this row only holds what the list needs.
    """

    thread_id = models.CharField(max_length=64, unique=True)
    title = models.CharField(max_length=TITLE_MAX_LENGTH)
    application = models.ForeignKey(
        JobApplication, null=True, blank=True, on_delete=models.SET_NULL, related_name="conversations"
    )
    company = models.ForeignKey(
        Company, null=True, blank=True, on_delete=models.SET_NULL, related_name="conversations"
    )
    contact = models.ForeignKey(
        Contact, null=True, blank=True, on_delete=models.SET_NULL, related_name="conversations"
    )
    # Not auto_now_add: the backfill sets it from the thread's first checkpoint.
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)
    last_message_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-last_message_at", "-id"]

    def __str__(self):
        return self.title
