"""Why postings get dismissed: the reason code -> category map every automatic path uses.

Every automatic dismissal stores its reason code in `dismiss_reason`, the category below in
`dismiss_category` and the time in `dismissed_at`; a user dismissal picks the category and may add a
note (stored as the reason). A row counts as AUTOMATIC when its reason is one of the pipeline's
codes, MANUAL otherwise (see insights.py).

A dismissal by the preference filters (filtered_after_analysis) also stores WHICH filters failed in
`dismiss_filters` (matching.filter_failures); its category is then the failed filter with the highest
priority (FILTER_PRIORITY), and "low_match" only when no specific failure is known.
"""

from django.utils import timezone

from .matching import FILTER_PRIORITY
from .models import Opportunity

Category = Opportunity.DismissCategory

CATEGORY_OF_REASON = {
    "english_required": Category.ENGLISH,
    # A phrase or a company the user blocked: no finer category can be told from the code.
    "blocked_phrase": Category.OTHER,
    "blocked_company": Category.OTHER,
    "not_hiring": Category.NOT_HIRING,
    "no_hiring_signal": Category.NOT_HIRING,
    # The extracted work mode, seniority or location failed the preference filters: the category of
    # the failed filter when it is known (see primary_category), this one otherwise.
    "filtered_after_analysis": Category.LOW_MATCH,
}
AUTO_REASONS = frozenset(CATEGORY_OF_REASON)
# The taxonomy's own order: ties in the dashboard keep it.
ORDER = {value: index for index, value in enumerate(Category.values)}
FILTER_RANK = {name: index for index, name in enumerate(FILTER_PRIORITY)}


def category_for_reason(reason):
    """The category of an automatic dismissal's reason code ("other" for anything unknown)."""
    return CATEGORY_OF_REASON.get(reason, Category.OTHER).value


def filter_names(failures):
    """The distinct known filter names of stored failures, in priority order (malformed entries,
    which a hand-edited row could hold, are skipped)."""
    names = {f["filter"] for f in failures or [] if isinstance(f, dict) and isinstance(f.get("filter"), str)}
    return sorted((n for n in names if n in FILTER_RANK), key=FILTER_RANK.__getitem__)


def primary_category(failures):
    """The category of the failed filter with the highest priority, or None when none is known."""
    names = filter_names(failures)
    return names[0] if names else None


def dismissed_fields(reason, now=None, filters=()):
    """The fields an automatic dismissal sets, for `.update(**...)` or a constructor. `filters` are
    the preference filters that failed (matching.filter_failures), when a filter dismissed it."""
    filters = list(filters)
    return {
        "status": Opportunity.Status.DISMISSED,
        "dismiss_reason": reason,
        "dismiss_category": primary_category(filters) or category_for_reason(reason),
        "dismiss_filters": filters,
        "dismissed_at": now or timezone.now(),
    }


def mark_dismissed(opportunity, reason, now=None, filters=()):
    """Sets the dismissal fields on an instance (the caller saves it; see DISMISS_FIELDS)."""
    for name, value in dismissed_fields(reason, now, filters).items():
        setattr(opportunity, name, value)


# The columns mark_dismissed writes, for save(update_fields=...).
DISMISS_FIELDS = ["status", "dismiss_reason", "dismiss_category", "dismiss_filters", "dismissed_at"]
# What a row that leaves "dismissed" (restore, save, apply, rules undo) gets back.
CLEARED = {"dismiss_reason": "", "dismiss_category": "", "dismiss_filters": [], "dismissed_at": None}
