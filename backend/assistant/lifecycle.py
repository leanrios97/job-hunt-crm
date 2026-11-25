"""Deleting a conversation: the row and its checkpointed history, unless a turn is running."""

import logging
import sqlite3

from . import history, repositories
from .leases import SqliteLeases
from .service import LEASE_SECONDS

logger = logging.getLogger(__name__)


class ConversationBusy(Exception):
    """A turn is running on the thread, so it cannot be deleted now."""


def delete_conversation(conversation):
    """Deletes the row and the thread's checkpoints, unless a turn is running on it.

    Order: the row is deleted inside a transaction, the checkpoints are deleted (in
    their own SQLite transaction) before it commits. A failed checkpoint delete rolls
    the row back, so both stay as they were and the delete can be retried. The other
    order could leave a listed row with an empty history, or checkpoints without a
    row that the startup backfill would bring back. Only a failed commit after the
    checkpoints are gone leaves a row without history; retrieve flags it.

    Files sent in the thread are left alone: attachments.py keeps the bytes of every
    file a conversation received, and only hides them when they are deleted.

    Raises ConversationBusy.
    """
    thread_id = conversation.thread_id
    path = history.db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        leases = SqliteLeases(path, ttl=LEASE_SECONDS)
        token = leases.acquire(thread_id)
    except sqlite3.OperationalError:
        # The lease table is locked for longer than the timeout: a turn is busy writing.
        logger.warning("Lease table busy while deleting thread %s", thread_id, exc_info=True)
        token = None
    if token is None:
        raise ConversationBusy
    try:

        def delete_checkpoints():
            with history.checkpointer() as saver:
                history.delete(saver, thread_id)

        repositories.delete_conversation_and(conversation, delete_checkpoints)
    finally:
        try:
            leases.release(thread_id, token)
        except Exception:
            # The lease expires on its own; the delete itself already happened (or not).
            logger.exception("Could not release the delete lease (thread %s)", thread_id)
