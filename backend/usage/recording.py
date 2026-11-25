"""Stores what each Claude call used. Never fatal: a failure is logged and ignored.

The assistant calls this once per turn, after the turn, from its worker thread. The CRM
database lets a write wait up to 20 seconds for SQLite's lock; this write waits at most
LOCK_WAIT_SECONDS instead, and a lost write is logged at WARNING with everything it held
so the rows can be rebuilt by hand.
"""

import logging
from contextlib import contextmanager

from django.db import connection
from django.utils import timezone

from . import repositories
from .models import DEFAULT_KIND, THREAD_ID_MAX_LENGTH, TOKEN_FIELDS, UNKNOWN_MODEL, UsageRecord
from .pricing import PriceBook

logger = logging.getLogger(__name__)

LOCK_WAIT_SECONDS = 2
# Models whose price this process has already checked (each is warned about once).
_checked_models = set()


@contextmanager
def _lock_wait(seconds):
    """SQLite's busy timeout of this thread's connection set to `seconds` for one write."""
    if connection.vendor != "sqlite":
        yield
        return
    with connection.cursor() as cursor:
        cursor.execute("PRAGMA busy_timeout")
        previous = int(cursor.fetchone()[0])
        cursor.execute(f"PRAGMA busy_timeout = {int(seconds * 1000)}")
    try:
        yield
    finally:
        try:
            with connection.cursor() as cursor:
                cursor.execute(f"PRAGMA busy_timeout = {previous}")
        except Exception:
            logger.exception("Could not restore SQLite's busy timeout")


def record_calls(thread_id, calls, now=None):
    """One UsageRecord per entry of `calls` ({"model", "kind", token fields}).

    Returns the records created, or [] when recording failed.
    """
    if not calls:
        return []
    try:
        now = now or timezone.now()
        records = [
            UsageRecord(
                created_at=now,
                model=str(call.get("model") or UNKNOWN_MODEL),
                kind=str(call.get("kind") or DEFAULT_KIND),
                thread_id=(thread_id or "")[:THREAD_ID_MAX_LENGTH],
                **{name: max(int(call.get(name) or 0), 0) for name in TOKEN_FIELDS},
            )
            for call in calls
        ]
        with _lock_wait(LOCK_WAIT_SECONDS):
            created = repositories.bulk_create_records(records)
    except Exception:
        logger.warning(
            "Could not record Claude usage (thread %s); calls not stored: %r", thread_id, calls, exc_info=True
        )
        return []
    _warn_unpriced({record.model for record in created}, now)
    return created


def _warn_unpriced(models, at):
    """Warns once per process about each model no price version covers: its cost reads as 0."""
    unchecked = models - _checked_models
    if not unchecked:
        return
    _checked_models.update(unchecked)
    try:
        book = PriceBook()
        for model in sorted(unchecked):
            if book.resolve(model, at) is None:
                logger.warning(
                    "No price for Claude model %s: its usage is recorded but costs nothing in the "
                    "reports until a price version covers it (Usage > Prices).",
                    model,
                )
    except Exception:
        logger.exception("Could not check the prices of %s", sorted(unchecked))
