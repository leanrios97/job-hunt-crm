"""Report periods: a period name (and a custom range) to its first and last local dates."""

import datetime as dt

PERIODS = ("today", "7d", "30d", "month", "custom")
MAX_CUSTOM_DAYS = 366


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
