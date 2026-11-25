"""The search parameters the user may tune at runtime, behind ONE accessor.

Each tunable is a nullable column of SearchPreferences: null means "use the env/settings default"
(the setting named here), a number overrides it. Everything else that costs money or protects the
service (the monthly USD budget, item caps, price constants, the AI daily cap, per-run timeouts,
kill switches) stays env-only and is never writable through the API.

The override is clamped to the documented range (a value stored under an older, wider range is
clamped when read). The env default is returned as it is (the
clients keep their own clamps), so an operator's explicit setting never changes behavior.
"""

from collections import namedtuple

from django.conf import settings

Tunable = namedtuple("Tunable", "setting range")

TUNABLES = {
    "max_age_days": Tunable("OPPORTUNITY_MAX_AGE_DAYS", (1, 31)),
    "jobs_limit_per_keyword": Tunable("APIFY_LINKEDIN_LIMIT", (1, 100)),
    "max_keywords_per_run": Tunable("APIFY_MAX_KEYWORDS_PER_RUN", (1, 8)),
    "posts_per_query": Tunable("APIFY_POSTS_PER_QUERY", (1, 30)),
    "posts_max_queries": Tunable("APIFY_POSTS_MAX_QUERIES", (1, 6)),
}


def _prefs(prefs):
    if prefs is not None:
        return prefs
    from .models import SearchPreferences  # lazy: models imports this module

    return SearchPreferences.peek()  # never creates the row: reading a setting must not write


def default(name):
    """The env/settings default of the tunable `name`."""
    return getattr(settings, TUNABLES[name].setting)


def override(name, prefs=None):
    """The stored override (None when the default applies)."""
    return getattr(_prefs(prefs), name)


def effective(name, prefs=None):
    """The value in force: the override clamped to its range, or the env default."""
    low, high = TUNABLES[name].range
    value = override(name, prefs)
    if value is None:
        return default(name)
    return max(low, min(high, int(value)))


def source_of(name, prefs=None):
    """"custom" when an override is set, "default" otherwise."""
    return "default" if override(name, prefs) is None else "custom"
