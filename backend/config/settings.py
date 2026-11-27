"""Django settings for the Job Hunt CRM backend (local, single-user tool)."""

import os
from pathlib import Path

from config.secret_key import validate_secret_key

BASE_DIR = Path(__file__).resolve().parent.parent


def env_list(name, default):
    """Read a comma-separated environment variable into a list of non-empty items."""
    raw = os.environ.get(name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


# "production" (Docker, real data) or "development" (local db.sqlite3 with demo data).
APP_ENV = os.environ.get("DJANGO_ENV", "development").strip().lower()

SECRET_KEY = validate_secret_key(os.environ.get("DJANGO_SECRET_KEY"), APP_ENV)
DEBUG = os.environ.get("DJANGO_DEBUG", "1") == "1"
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost")
CSRF_TRUSTED_ORIGINS = env_list(
    "CSRF_TRUSTED_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080"
)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "django_filters",
    "corsheaders",
    "tracker",
    "resume",
    "assistant",
    "usage",
    "opportunities",
    "content",
    "interview",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        # SQLITE_PATH lets Docker keep the database in a named volume.
        "NAME": os.environ.get("SQLITE_PATH") or BASE_DIR / "db.sqlite3",
        # Seconds a write waits for SQLite's lock (assistant tools write from worker
        # threads alongside normal requests) before raising "database is locked".
        "OPTIONS": {"timeout": 20},
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
# Day-first (dd/mm/yyyy) display formats for the admin; API dates stay ISO.
FORMAT_MODULE_PATH = ["config.formats"]
# The user's local time zone. Every "today" (due dates, staleness, note dates) is the local
# date here (timezone.localdate()), so it matches the browser. Override with DJANGO_TIME_ZONE.
TIME_ZONE = os.environ.get("DJANGO_TIME_ZONE") or "America/Argentina/Cordoba"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
# Set only in the Docker image, where collectstatic runs at build time and
# WhiteNoise serves the result. Locally it stays unset and runserver serves static.
STATIC_ROOT = os.environ.get("DJANGO_STATIC_ROOT") or None
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

FIXTURE_DIRS = [BASE_DIR / "fixtures"]

# Local single-user tool: the API is open on localhost. Do not expose it publicly.
REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "DEFAULT_PAGINATION_CLASS": "config.pagination.StandardPagination",
    "PAGE_SIZE": 25,
    "UNAUTHENTICATED_USER": None,
    # Reverse proxies in front of Django: Docker has nginx, so throttles use the address it
    # appended to X-Forwarded-For. With 0 that header, which any client can set, is ignored.
    "NUM_PROXIES": int(os.environ.get("DRF_NUM_PROXIES", "0")),
    # The assistant chat (each turn costs API tokens), uploads (each one takes disk space) and
    # the opportunities rules and preference writes are throttled, per client IP.
    "DEFAULT_THROTTLE_RATES": {
        "assistant": os.environ.get("ASSISTANT_RATE_LIMIT", "20/min"),
        "attachments": os.environ.get("ATTACHMENTS_RATE_LIMIT", "30/min"),
        # The opportunities rules endpoints (preview, apply, undo) and the preference writes.
        "rules": os.environ.get("RULES_RATE_LIMIT", "20/min"),
        "preferences_write": os.environ.get("PREFERENCES_WRITE_RATE_LIMIT", "30/min"),
    },
}

CORS_ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

# How many days without contact make an active application "stale".
STALE_AFTER_DAYS = 14

# backup_db: copies BACKUP_SOURCE (the live database) into BACKUP_DIR and keeps the
# newest BACKUP_KEEP files. Docker points BACKUP_DIR at a host bind mount.
BACKUP_SOURCE = DATABASES["default"]["NAME"]
BACKUP_DIR = os.environ.get("BACKUP_DIR") or BASE_DIR / "backups"
BACKUP_KEEP = int(os.environ.get("BACKUP_KEEP", "14"))

# Uploaded files, next to the database. There is no MEDIA_URL: they are only ever served by
# the attachments download endpoint, always as a download.
MEDIA_ROOT = os.environ.get("DJANGO_MEDIA_ROOT") or Path(DATABASES["default"]["NAME"]).parent / "media"

# Assistant: LangGraph keeps each chat thread here, in its own file next to the CRM
# database (never inside it). ANTHROPIC_API_KEY enables the assistant.
ASSISTANT_DB_PATH = os.environ.get("ASSISTANT_DB_PATH") or (
    Path(DATABASES["default"]["NAME"]).parent / "assistant.sqlite3"
)

def _int_env(name, default, minimum=None):
    """An int from the environment: `default` when unset or not an integer, never below `minimum`."""
    try:
        value = int(os.environ.get(name, default))
    except (TypeError, ValueError):
        value = default
    return value if minimum is None else max(value, minimum)


# Opportunities inbox. The scheduler service runs the search once per interval (when the
# daily search is on in the preferences); "Search now" runs it on demand.
OPPORTUNITY_FETCH_INTERVAL_HOURS = int(os.environ.get("OPPORTUNITY_FETCH_INTERVAL_HOURS", "24"))
# A run still open after this many minutes was killed mid-way: it stops blocking a new one. Must stay
# above the longest scheduled run (see test_stale_window.py for the arithmetic).
OPPORTUNITY_RUN_STALE_MINUTES = _int_env("OPPORTUNITY_RUN_STALE_MINUTES", 15, minimum=1)
# Recency window: postings older than this many days are never stored, and stored ones
# older than this are hidden from the inbox (applied or application-linked rows stay).
OPPORTUNITY_MAX_AGE_DAYS = _int_env("OPPORTUNITY_MAX_AGE_DAYS", 7, minimum=1)
# LinkedIn through Apify (valig/linkedin-jobs-scraper, pay per result). The token is read
# only from the APIFY_TOKEN environment variable at runtime (never stored here); without it
# the source is skipped. See docs/features/opportunities.md.
# Overall time budget (seconds) of the LinkedIn source in one run, all keywords together. A
# "Search now" request lowers it further so the whole request stays under nginx's 300 s.
APIFY_RUN_TIMEOUT_SECONDS = _int_env("APIFY_RUN_TIMEOUT_SECONDS", 150, minimum=10)
# The scheduler has no nginx limit: its LinkedIn run gets this total budget (seconds) instead, and
# no single keyword may use more than APIFY_KEYWORD_TIMEOUT_SECONDS of it, so a slow keyword
# cannot starve the others.
APIFY_SCHEDULED_TIMEOUT_SECONDS = _int_env("APIFY_SCHEDULED_TIMEOUT_SECONDS", 600, minimum=10)
APIFY_KEYWORD_TIMEOUT_SECONDS = _int_env("APIFY_KEYWORD_TIMEOUT_SECONDS", 120, minimum=10)
# After a LinkedIn run that fetched nothing the scheduler waits this long before trying again
# (a run that fetched something counts as completed and waits the normal interval).
APIFY_FAILURE_BACKOFF_MINUTES = _int_env("APIFY_FAILURE_BACKOFF_MINUTES", 180, minimum=1)
# "Search now" skips an Apify source when its last run started less than this many minutes ago. At
# least 1: a cooldown of 0 would let a double click (or a loop) pay for the same search again.
APIFY_MANUAL_COOLDOWN_MINUTES = _int_env("APIFY_MANUAL_COOLDOWN_MINUTES", 60, minimum=1)
# One actor run per keyword; only the first N keywords are searched on LinkedIn.
APIFY_MAX_KEYWORDS_PER_RUN = _int_env("APIFY_MAX_KEYWORDS_PER_RUN", 5, minimum=1)
# Jobs requested per keyword (clamped to 1..1000 by the client).
APIFY_LINKEDIN_LIMIT = _int_env("APIFY_LINKEDIN_LIMIT", 50)
# Credit guard: LinkedIn items billed (FetchRun.billed_items) per calendar month before the source
# is skipped.
APIFY_MAX_ITEMS_PER_MONTH = _int_env("APIFY_MAX_ITEMS_PER_MONTH", 8000, minimum=0)
# LinkedIn hiring posts through Apify (harvestapi/linkedin-post-search, pay per event), the same
# token. One actor run serves every query; the posts are then read with Claude.
APIFY_POSTS_ENABLED = os.environ.get("APIFY_POSTS_ENABLED", "1").strip().lower() not in ("0", "false", "no", "off", "")
# Posts requested per query (clamped to 1..50 by the client: the actor's own default of 100 is costly).
APIFY_POSTS_PER_QUERY = _int_env("APIFY_POSTS_PER_QUERY", 10)
APIFY_POSTS_MAX_QUERIES = _int_env("APIFY_POSTS_MAX_QUERIES", 4, minimum=1)
# Claude readings per run; the posts beyond it stay new and can be analyzed later from the inbox.
APIFY_POSTS_MAX_ANALYSES_PER_RUN = _int_env("APIFY_POSTS_MAX_ANALYSES_PER_RUN", 40, minimum=0)
APIFY_POSTS_MAX_ITEMS_PER_MONTH = _int_env("APIFY_POSTS_MAX_ITEMS_PER_MONTH", 1500, minimum=0)
# Shared credit guard in USD for both Apify sources, estimated from billed items times these
# prices plus a small fixed fee per run (service.POSTS_START_FEE_USD and friends). Apify bills on
# its own billing period (not the calendar month): keep the budget under the plan's allowance (the
# free plan gives USD 5 per month, hence 4.5 USD of headroom).
def _float_env(name, default):
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


APIFY_MONTHLY_BUDGET_USD = _float_env("APIFY_MONTHLY_BUDGET_USD", 4.5)
APIFY_PRICE_LINKEDIN_JOB_USD = _float_env("APIFY_PRICE_LINKEDIN_JOB_USD", 0.0004)
APIFY_PRICE_LINKEDIN_POST_USD = _float_env("APIFY_PRICE_LINKEDIN_POST_USD", 0.002)
# On-demand fit analysis with Claude: the cheapest priced model, and a daily spend cap
# (USD, local day) above which analysis requests are refused with a 409.
OPPORTUNITY_AI_MODEL = os.environ.get("OPPORTUNITY_AI_MODEL", "claude-haiku-5-5")
OPPORTUNITY_AI_DAILY_USD_CAP = os.environ.get("OPPORTUNITY_AI_DAILY_USD_CAP", "0.50")

# Content idea suggestions (content/integrations/ai.py): on demand only, capped per day.
CONTENT_AI_MODEL = os.environ.get("CONTENT_AI_MODEL", "claude-haiku-5-5")
CONTENT_AI_DAILY_USD_CAP = os.environ.get("CONTENT_AI_DAILY_USD_CAP", "0.50")

# Profile interview chat (interview/chat.py): daily spend cap (USD, local day) on the
# "interview:" threads; a turn started at or above it gets a daily_cap error event. It
# runs on the assistant's model (assistant/llm.py MODEL), which is not configurable.
INTERVIEW_AI_DAILY_USD_CAP = os.environ.get("INTERVIEW_AI_DAILY_USD_CAP", "1.00")
