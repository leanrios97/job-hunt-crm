"""Usage reports for a period: totals, by model, by day and top conversations.

Costs are computed here from the price versions, never stored. Days are local dates
(settings.TIME_ZONE), like every other date in the app.
"""

import datetime as dt
from collections import defaultdict
from decimal import Decimal

from django.apps import apps
from django.utils import timezone

from .models import CURRENCY, TOKEN_FIELDS, UsageRecord
from .pricing import PriceBook, cost

DEFAULT_TOP = 10
MAX_TOP = 50
COST_DECIMALS = 6


def _bounds(first, last):
    start = timezone.make_aware(dt.datetime.combine(first, dt.time.min))
    end = timezone.make_aware(dt.datetime.combine(last + dt.timedelta(days=1), dt.time.min))
    return start, end


def _empty():
    return {"cost_usd": Decimal(0), "calls": 0, **dict.fromkeys(TOKEN_FIELDS, 0)}


def _add(bucket, record, amount):
    bucket["cost_usd"] += amount
    bucket["calls"] += 1
    for name in TOKEN_FIELDS:
        bucket[name] += getattr(record, name)


def _out(bucket):
    data = dict(bucket)
    # Money leaves as a JSON number rounded once, here, to six decimals: a float holds that
    # exactly well below $1e9, and the frontend formats and charts numbers.
    data["cost_usd"] = float(round(bucket["cost_usd"], COST_DECIMALS))
    data["cache_creation_input_tokens"] = (
        bucket["cache_creation_5m_input_tokens"] + bucket["cache_creation_1h_input_tokens"]
    )
    prompt = data["input_tokens"] + data["cache_creation_input_tokens"] + data["cache_read_input_tokens"]
    # Share of the prompt tokens served from the cache.
    data["cache_hit_share"] = round(data["cache_read_input_tokens"] / prompt, 4) if prompt else 0.0
    return data


def _aggregate(first, last, book):
    """Unrounded buckets of the period: totals, by model, by day, by thread, unpriced models."""
    start, end = _bounds(first, last)
    records = UsageRecord.objects.filter(created_at__gte=start, created_at__lt=end).order_by("created_at")
    totals = _empty()
    by_model = defaultdict(_empty)
    by_day = {first + dt.timedelta(days=n): _empty() for n in range((last - first).days + 1)}
    by_thread = defaultdict(_empty)
    unpriced = set()
    for record in records.iterator():
        price = book.resolve(record.model, record.created_at)
        if price is None:
            unpriced.add(record.model)
        amount = cost(record, price) if price is not None else Decimal(0)
        _add(totals, record, amount)
        _add(by_model[record.model], record, amount)
        day = timezone.localtime(record.created_at).date()
        if day in by_day:
            _add(by_day[day], record, amount)
        if record.thread_id:
            _add(by_thread[record.thread_id], record, amount)
    return totals, by_model, by_day, by_thread, unpriced


# The origin of an assistant thread (a UUID, no separator). Other features key their calls
# "<origin>:<subject id>" (e.g. "opportunity:42"), so the UI can name them without usage
# knowing those features.
ASSISTANT_ORIGIN = "assistant"
ORIGIN_SEPARATOR = ":"


def _origin(thread_id):
    """(origin, subject id) of a thread id; the assistant's own threads have no subject."""
    origin, separator, subject = thread_id.partition(ORIGIN_SEPARATOR)
    return (origin, subject or None) if separator else (ASSISTANT_ORIGIN, None)


def _top_conversations(by_thread, top):
    """The `top` costliest threads, with their conversation's id and title when it still exists."""
    ranked = sorted(by_thread.items(), key=lambda item: item[1]["cost_usd"], reverse=True)[:top]
    conversation_model = apps.get_model("assistant", "Conversation")
    rows = {
        c.thread_id: c
        for c in conversation_model.objects.filter(thread_id__in=[thread for thread, _ in ranked])
    }
    conversations = []
    for thread_id, bucket in ranked:
        row = rows.get(thread_id)
        origin, subject_id = _origin(thread_id)
        conversations.append(
            {
                "thread_id": thread_id,
                "origin": origin,
                "subject_id": subject_id,
                "conversation_id": row.id if row else None,
                "title": row.title if row else None,
                **_out(bucket),
            }
        )
    return conversations


def summarize(first, last, top=DEFAULT_TOP, book=None):
    """The report of [first, last]. Every amount is summed unrounded and rounded once, on output."""
    totals, by_model, by_day, by_thread, unpriced = _aggregate(first, last, book or PriceBook())
    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "currency": CURRENCY,
        "totals": _out(totals),
        "by_model": sorted(
            ({"model": model, **_out(bucket)} for model, bucket in by_model.items()),
            key=lambda row: row["cost_usd"],
            reverse=True,
        ),
        "by_day": [{"date": day.isoformat(), **_out(bucket)} for day, bucket in by_day.items()],
        "top_conversations": _top_conversations(by_thread, top),
        "unpriced_models": sorted(unpriced),
    }
