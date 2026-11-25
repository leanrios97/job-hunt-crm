"""The dismissals dashboard: GET /api/opportunities/dismissals/insights/ (totals, counts by category,
by category and source, per week, by failed preference filter, and the keywords of each category).

Weeks start on Monday in the server's local time zone (settings.TIME_ZONE, the browser's too), and
the date filters are inclusive local days over `dismissed_at`. At most a few thousand rows: the
counts are made in Python from one query; only the keywords are cached.
"""

import datetime as dt
import hashlib
from collections import Counter

from django.core.cache import cache
from django.db.models import Count, Max
from django.utils import timezone

from . import keywords, repositories
from .dismissals import AUTO_REASONS, FILTER_RANK, ORDER, Category, filter_names
from .models import Opportunity

KEYWORDS_CACHE_SECONDS = 600
# What the keyword extraction reads of each posting (the median description is ~1300 characters).
KEYWORD_TEXT_CHARS = 5000


def _local_bounds(start, end):
    """[start 00:00, end+1 00:00) in local time, as aware datetimes (either may be None)."""
    zone = timezone.get_current_timezone()
    lower = dt.datetime.combine(start, dt.time.min, tzinfo=zone) if start else None
    upper = dt.datetime.combine(end + dt.timedelta(days=1), dt.time.min, tzinfo=zone) if end else None
    return lower, upper


def dismissed_rows(start=None, end=None, sources=None):
    lower, upper = _local_bounds(start, end)
    return repositories.dismissed_rows(lower, upper, sources)


def _week_start(moment):
    day = timezone.localtime(moment).date()
    return day - dt.timedelta(days=day.weekday())


def _weekly(stamps):
    """[{week_start, total, by_category}] from the first to the last week with data, gaps as zeros."""
    weeks = {}
    for moment, category in stamps:
        if moment is not None:
            weeks.setdefault(_week_start(moment), Counter())[category] += 1
    if not weeks:
        return []
    out, week, last = [], min(weeks), max(weeks)
    while week <= last:
        counts = weeks.get(week, Counter())
        ordered = dict(sorted(counts.items(), key=lambda item: ORDER.get(item[0], len(ORDER))))
        out.append({"week_start": week.isoformat(), "total": sum(counts.values()), "by_category": ordered})
        week += dt.timedelta(days=7)
    return out


def _categories_digest(records):
    """A digest of which row is in which category: a data migration recategorizes rows with update(),
    which leaves updated_at (and so the count and latest change) as they were."""
    pairs = sorted((pk, category) for pk, category, *_ in records)
    return hashlib.sha256(repr(pairs).encode()).hexdigest()


def _keywords(rows, cache_key_parts, records):
    """Per category {category, docs, enough_data, terms}, cached for KEYWORDS_CACHE_SECONDS under a key
    that changes with the filters, with any dismissal (count and latest change of the rows) and with
    any change of category."""
    state = rows.aggregate(n=Count("id"), changed=Max("updated_at"), dismissed=Max("dismissed_at"))
    raw = repr((cache_key_parts, state["n"], state["changed"], state["dismissed"], _categories_digest(records)))
    key = "dismissal-keywords:" + hashlib.sha256(raw.encode()).hexdigest()
    found = cache.get(key)
    if found is None:
        docs = [
            (category or Category.OTHER.value, f"{title}\n{description[:KEYWORD_TEXT_CHARS]}")
            for category, title, description in rows.order_by("id").values_list("dismiss_category", "title", "description")
        ]
        found = keywords.extract(docs)
        cache.set(key, found, KEYWORDS_CACHE_SECONDS)
    return found


def _by_filter(failures_per_row, total):
    """[{filter, count, share}] of the preference filters that failed: a row counts once in each of
    its filters, so the counts can add up to more than the rows. Sorted by count, then priority."""
    counts = Counter(name for failures in failures_per_row for name in filter_names(failures))
    ranked = sorted(counts.items(), key=lambda item: (-item[1], FILTER_RANK[item[0]]))
    return [{"filter": name, "count": count, "share": round(count / total, 4)} for name, count in ranked]


def insights(start=None, end=None, sources=None):
    rows = dismissed_rows(start, end, sources)
    records = list(rows.values_list("pk", "dismiss_category", "source", "dismiss_reason", "dismissed_at", "dismiss_filters"))
    total = len(records)
    by_category = Counter((category or Category.OTHER.value) for _, category, _, _, _, _ in records)
    by_pair = Counter(((category or Category.OTHER.value), source) for _, category, source, _, _, _ in records)
    auto = sum(1 for _, _, _, reason, _, _ in records if reason in AUTO_REASONS)
    ranked = sorted(by_category.items(), key=lambda item: (-item[1], ORDER.get(item[0], len(ORDER))))
    failures_per_row = [failures for *_, failures in records]
    found = _keywords(rows, (start, end, tuple(sorted(sources or ()))), records) if total else {}
    return {
        "range": {"from": start.isoformat() if start else None, "to": end.isoformat() if end else None},
        "timezone": timezone.get_current_timezone_name(),
        "total": total,
        "auto": auto,
        "manual": total - auto,
        "by_category": [
            {"category": category, "count": count, "share": round(count / total, 4)} for category, count in ranked
        ],
        "by_category_source": [
            {"category": category, "source": source, "count": count}
            for (category, source), count in sorted(by_pair.items(), key=lambda item: (ORDER.get(item[0][0], 99), item[0][1]))
        ],
        "weekly": _weekly((moment, category or Category.OTHER.value) for _, category, _, _, moment, _ in records),
        # Which preference filters failed (dismiss_filters), and how many rows had at least one.
        "by_filter": _by_filter(failures_per_row, total) if total else [],
        "filtered_total": sum(1 for failures in failures_per_row if filter_names(failures)),
        "top_category": ranked[0][0] if ranked else None,
        "min_keyword_docs": keywords.MIN_DOCS,
        "keywords": [{"category": category, **found[category]} for category, _ in ranked if category in found],
    }
