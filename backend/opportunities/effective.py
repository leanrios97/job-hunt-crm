"""The effective search configuration, assembled block by block for GET /preferences/effective/.

Every block is a function of its own and the endpoint calls each one in isolation (`build`): a block
that raises is reported as {"error": "unavailable"} (only its exception class is logged) and the
others still answer. Read-only: nothing here writes, and the preferences are read with
`SearchPreferences.peek()` (no row is created by a GET).

Never contains a secret: only booleans say whether the Apify token and the Anthropic key are set.
"""

import logging
import os

from django.conf import settings
from django.utils import timezone

from . import analysis, apify_linkedin, apify_posts, repositories, rules, service, tunables
from .models import FetchRun, Opportunity, SearchPreferences, Source
from .serializers import (
    MAX_BLOCKED_ENTRIES,
    MAX_BLOCKED_LENGTH,
    MAX_POST_QUERIES,
    MAX_POST_QUERY_LENGTH,
    MIN_COMPANY_LENGTH,
    MIN_PHRASE_LENGTH,
    FetchRunSerializer,
)

logger = logging.getLogger(__name__)

UNAVAILABLE = {"error": "unavailable"}
RULE_FIELDS = ("max_english_level", "english_unspecified", "blocked_phrases", "blocked_companies")
# The projection assumes the scheduler's daily run.
RUNS_PER_MONTH = 30
_COST_DIGITS = 6


def _anthropic_key_configured():
    return bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))


def latest_run(source):
    run = service.latest_run(source)
    return FetchRunSerializer(run).data if run else None


def estimated_costs(prefs):
    """{source: USD per run} of the Apify sources at the settings in force: keywords x limit x job
    price, queries x posts per query x post price. An estimate (the start fees are not included)."""
    keywords = service.clean_keywords(prefs)
    searched = keywords[: tunables.effective("max_keywords_per_run", prefs)]
    jobs = len(searched) * apify_linkedin.clamp_limit(tunables.effective("jobs_limit_per_keyword", prefs))
    queries, _ = apify_posts.queries_for(prefs.post_queries, keywords, tunables.effective("posts_max_queries", prefs))
    posts = len(queries) * apify_posts.clamp_posts(tunables.effective("posts_per_query", prefs))
    return {
        Source.GETONBOARD: 0.0,
        Source.LINKEDIN: round(jobs * float(settings.APIFY_PRICE_LINKEDIN_JOB_USD), _COST_DIGITS),
        Source.LINKEDIN_POST: round(posts * float(settings.APIFY_PRICE_LINKEDIN_POST_USD), _COST_DIGITS),
    }


def search_block(prefs):
    keywords = service.clean_keywords(prefs)
    queries, skipped = apify_posts.queries_for(prefs.post_queries, keywords, tunables.effective("posts_max_queries", prefs))
    return {
        "keywords": keywords,
        "post_queries": {
            "saved": prefs.post_queries,
            "effective": queries,
            "derived": not any(isinstance(q, str) and q.strip() for q in prefs.post_queries),
            "skipped_invalid": skipped,
        },
        "linkedin_keywords": keywords[: tunables.effective("max_keywords_per_run", prefs)],
        "linkedin_location": service.linkedin_location(prefs),
        "work_modes": prefs.work_modes,
        "countries": prefs.countries,
        "seniorities": prefs.seniorities,
        "min_salary_usd": prefs.min_salary_usd,
        "enabled": prefs.enabled,
    }


def rules_block(prefs):
    dismissed = repositories.count_rule_dismissed(rules.REASONS)
    return {**{name: getattr(prefs, name) for name in RULE_FIELDS}, "rule_dismissed_count": dismissed}


def rules_limits_block():
    """The limits the serializers enforce, so the form does not hard-code them."""
    return {
        "blocked_max_entries": MAX_BLOCKED_ENTRIES,
        "blocked_min_phrase_chars": MIN_PHRASE_LENGTH,
        "blocked_min_company_chars": MIN_COMPANY_LENGTH,
        "blocked_max_chars": MAX_BLOCKED_LENGTH,
        "post_queries_max": MAX_POST_QUERIES,
        "post_query_max_chars": MAX_POST_QUERY_LENGTH,
    }


def tunables_block(prefs):
    values = {}
    for name, tunable in tunables.TUNABLES.items():
        low, high = tunable.range
        values[name] = {
            "value": tunables.effective(name, prefs),
            "source": tunables.source_of(name, prefs),
            "default": tunables.default(name),
            "min": low,
            "max": high,
        }
    return values


def _source_summary(source, enabled, now, scheduled, cost):
    due_at = service.scheduled_due_at(source, now)
    return {
        "enabled": enabled,
        "last_run": latest_run(source),
        # Whether the scheduler would run it now (ignoring the credit caps and the daily switch).
        "due": due_at is None,
        "next_due_at": due_at,
        "scheduled": scheduled,
        "estimated_cost_per_run_usd": cost,
        "estimated_cost_per_month_usd": round(cost * RUNS_PER_MONTH, _COST_DIGITS),
    }


def sources_block(prefs, now):
    token = bool(apify_linkedin.api_token())
    costs = estimated_costs(prefs)
    return {
        Source.GETONBOARD: _source_summary(Source.GETONBOARD, True, now, prefs.enabled, costs[Source.GETONBOARD]),
        Source.LINKEDIN: _source_summary(Source.LINKEDIN, token, now, prefs.enabled, costs[Source.LINKEDIN]),
        Source.LINKEDIN_POST: _source_summary(
            Source.LINKEDIN_POST, token and settings.APIFY_POSTS_ENABLED, now, prefs.enabled, costs[Source.LINKEDIN_POST]
        ),
    }


def limits_block(prefs, now):
    """Read-only: these come from the environment and can never be written through the API."""
    monthly = sum(estimated_costs(prefs).values()) * RUNS_PER_MONTH
    return {
        "editable": False,
        "apify": {
            "monthly_budget_usd": float(settings.APIFY_MONTHLY_BUDGET_USD),
            "month_spend_usd": float(round(service.month_spend_usd(now), 6)),
            "estimated_cost_per_month_usd": round(monthly, _COST_DIGITS),
            "items": {
                Source.LINKEDIN: {"used": service.month_items_used(now, Source.LINKEDIN), "cap": settings.APIFY_MAX_ITEMS_PER_MONTH},
                Source.LINKEDIN_POST: {
                    "used": service.month_items_used(now, Source.LINKEDIN_POST),
                    "cap": settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH,
                },
            },
            "price_per_job_usd": settings.APIFY_PRICE_LINKEDIN_JOB_USD,
            "price_per_post_usd": settings.APIFY_PRICE_LINKEDIN_POST_USD,
            "posts_source_enabled": settings.APIFY_POSTS_ENABLED,
        },
        "ai": {
            "model": settings.OPPORTUNITY_AI_MODEL,
            "daily_cap_usd": float(analysis.daily_cap()),
            "spent_today_usd": float(round(analysis.spent_today(now), 6)),
            "posts_max_analyses_per_run": settings.APIFY_POSTS_MAX_ANALYSES_PER_RUN,
        },
        "fetch_interval_hours": settings.OPPORTUNITY_FETCH_INTERVAL_HOURS,
        "manual_cooldown_minutes": settings.APIFY_MANUAL_COOLDOWN_MINUTES,
        "failure_backoff_minutes": settings.APIFY_FAILURE_BACKOFF_MINUTES,
        "timeouts": {
            "run_timeout_seconds": settings.APIFY_RUN_TIMEOUT_SECONDS,
            "scheduled_timeout_seconds": settings.APIFY_SCHEDULED_TIMEOUT_SECONDS,
            "keyword_timeout_seconds": settings.APIFY_KEYWORD_TIMEOUT_SECONDS,
            "manual_budget_seconds": service.MANUAL_BUDGET_SECONDS,
        },
    }


def credentials_block():
    return {"apify_token_configured": bool(apify_linkedin.api_token()), "anthropic_key_configured": _anthropic_key_configured()}


def _safe(name, block, *args):
    """`block(*args)`, or {"error": "unavailable"} when it raises (the class name is logged, never
    the message: it may carry data)."""
    try:
        return block(*args)
    except Exception as exc:
        logger.warning("The %s block of the effective configuration failed (%s)", name, exc.__class__.__name__)
        return dict(UNAVAILABLE)


def build():
    """The whole payload. Each block fails on its own."""
    _safe("stale runs", service.close_stale_runs)
    prefs = SearchPreferences.peek()
    now = timezone.now()
    return {
        "search": _safe("search", search_block, prefs),
        "rules": _safe("rules", rules_block, prefs),
        "rules_limits": _safe("rules_limits", rules_limits_block),
        "tunables": _safe("tunables", tunables_block, prefs),
        "sources": _safe("sources", sources_block, prefs, now),
        "limits": _safe("limits", limits_block, prefs, now),
        "credentials": _safe("credentials", credentials_block),
    }
