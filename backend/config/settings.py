"""Django settings for the Job Hunt CRM backend (local, single-user tool)."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def env_list(name, default):
    """Read a comma-separated environment variable into a list of non-empty items."""
    raw = os.environ.get(name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


# "production" (Docker, real data) or "development" (local db.sqlite3 with demo data).
APP_ENV = os.environ.get("DJANGO_ENV", "development").strip().lower()

SECRET_KEY = os.environ.get(
    "DJANGO_SECRET_KEY",
    "django-insecure-local-only-change-me-if-you-ever-deploy-this",
)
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
    # Only the assistant chat (each turn costs API tokens) and uploads (each one takes disk
    # space) are throttled, per client IP.
    "DEFAULT_THROTTLE_RATES": {
        "assistant": os.environ.get("ASSISTANT_RATE_LIMIT", "20/min"),
        "attachments": os.environ.get("ATTACHMENTS_RATE_LIMIT", "30/min"),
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

# Opportunities inbox. The scheduler service runs the search once per interval (when the
# daily search is on in the preferences); "Search now" runs it on demand.
OPPORTUNITY_FETCH_INTERVAL_HOURS = int(os.environ.get("OPPORTUNITY_FETCH_INTERVAL_HOURS", "24"))
# On-demand fit analysis with Claude: the cheapest priced model, and a daily spend cap
# (USD, local day) above which analysis requests are refused with a 409.
OPPORTUNITY_AI_MODEL = os.environ.get("OPPORTUNITY_AI_MODEL", "claude-haiku-5-5")
OPPORTUNITY_AI_DAILY_USD_CAP = os.environ.get("OPPORTUNITY_AI_DAILY_USD_CAP", "0.50")
