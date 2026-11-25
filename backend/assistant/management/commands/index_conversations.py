"""Adds a Conversation row for every checkpointed thread that has none.

For threads started before the conversation index existed. Safe to run again: existing
rows (and their edited titles or links) are left as they are. The container runs it on
every start, after the migrations. A thread that cannot be read is logged and skipped,
the others are still indexed, and the command then fails (non-zero exit).
"""

import logging

from django.core.management.base import BaseCommand, CommandError

from assistant import conversations, history

logger = logging.getLogger(__name__)

# Assistant threads are bare UUIDs; other agents on the same checkpointer (e.g. the profile
# interviewer) key theirs "<origin>:<id>", the convention usage reports also rely on.
OTHER_AGENT_SEPARATOR = ":"


class Command(BaseCommand):
    help = "Index assistant threads already in the checkpointer as conversations."

    def handle(self, *args, **options):
        if not history.db_path().exists():
            self.stdout.write("No assistant database: nothing to index.")
            return
        created = skipped = failed = 0
        with history.checkpointer() as saver:
            for thread_id in history.thread_ids(saver):
                if OTHER_AGENT_SEPARATOR in thread_id:
                    continue  # another agent's thread ("<origin>:<id>"), not a conversation
                try:
                    was_created = self._index(saver, thread_id)
                except Exception:
                    logger.exception("Could not index assistant thread %s", thread_id)
                    self.stderr.write(f"Could not index thread {thread_id}.")
                    failed += 1
                    continue
                if was_created is None:
                    skipped += 1
                else:
                    created += was_created
        self.stdout.write(
            f"Indexed {created} new conversation(s); {skipped} thread(s) without messages skipped; {failed} failed."
        )
        if failed:
            raise CommandError(f"{failed} thread(s) could not be indexed.")

    def _index(self, saver, thread_id):
        """True when a row was created, False when it existed, None for a thread without messages."""
        first = history.first_user_turn(history.messages(saver, thread_id))
        if first is None:
            return None
        text, entity, references = first
        started, last = history.first_and_last_time(saver, thread_id)
        _, created = conversations.create(
            thread_id,
            conversations.default_title(text, references),
            entity,
            created_at=started,
            last_message_at=last,
        )
        return created
