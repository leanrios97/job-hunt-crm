"""Usage reports for a period: totals, by model, by day and top conversations.

Costs are computed here from the price versions, never stored. Days are local dates
(settings.TIME_ZONE), like every other date in the app.
"""

import datetime as dt
from collections import defaultdict
from decimal import Decimal

from django.utils import timezone

from .models import UsageRecord
from .pricing import PriceBook, cost
from .recording import TOKEN_FIELDS

PERIODS = ("today", "7d", "30d", "month", "custom")
MAX_CUSTOM_DAYS = 366
DEFAULT_TOP = 10
MAX_TOP = 50
COST_DECIMALS = 6


class PeriodError(ValueError):
    """An unknown period or an invalid custom range; the message names the problem."""


def period_range(period, today, start=None, end=None):
    """(first, last) local dates of a period, both included."""
    if period == "today":
        return today, today
    if period == "7d":
        return today - dt.timedelta(days=6), today
    if period == "30d":
        return today - dt.timedelta(days=29), today
    if period == "month":
        return today.replace(day=1), today
    if period == "custom":
        if start is None or end is None:
            raise PeriodError("A custom period needs 'from' and 'to' dates.")
        if start > end:
            raise PeriodError("'from' must be on or before 'to'.")
        if (end - start).days + 1 > MAX_CUSTOM_DAYS:
            raise PeriodError(f"A custom period spans at most {MAX_CUSTOM_DAYS} days.")
        return start, end
    raise PeriodError(f"Unknown period '{period}'. Use one of: {', '.join(PERIODS)}.")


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
    data["cost_usd"] = float(round(bucket["cost_usd"], COST_DECIMALS))
    data["cache_creation_input_tokens"] = (
        bucket["cache_creation_5m_input_tokens"] + bucket["cache_creation_1h_input_tokens"]
    )
    prompt = data["input_tokens"] + data["cache_creation_input_tokens"] + data["cache_read_input_tokens"]
    # Share of the prompt tokens served from the cache.
    data["cache_hit_share"] = round(data["cache_read_input_tokens"] / prompt, 4) if prompt else 0.0
    return data


def summarize(first, last, top=DEFAULT_TOP, book=None):
    from assistant.models import Conversation

    book = book or PriceBook()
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

    ranked = sorted(by_thread.items(), key=lambda item: item[1]["cost_usd"], reverse=True)[:top]
    rows = {
        c.thread_id: c
        for c in Conversation.objects.filter(thread_id__in=[thread for thread, _ in ranked])
    }
    conversations = []
    for thread_id, bucket in ranked:
        row = rows.get(thread_id)
        conversations.append(
            {
                "thread_id": thread_id,
                "conversation_id": row.id if row else None,
                "title": row.title if row else None,
                **_out(bucket),
            }
        )

    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "currency": "USD",
        "totals": _out(totals),
        "by_model": sorted(
            ({"model": model, **_out(bucket)} for model, bucket in by_model.items()),
            key=lambda row: row["cost_usd"],
            reverse=True,
        ),
        "by_day": [{"date": day.isoformat(), **_out(bucket)} for day, bucket in by_day.items()],
        "top_conversations": conversations,
        "unpriced_models": sorted(unpriced),
    }
