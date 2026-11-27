"""SECRET_KEY validation: production refuses to start with a missing, public or weak key."""

from django.core.exceptions import ImproperlyConfigured

# Fallback for local development and tests only. Never accepted in production.
DEV_SECRET_KEY = "django-insecure-local-only-change-me-if-you-ever-deploy-this"

# Values published in this repository (settings, docker-compose.yml, .env.example, docs).
KNOWN_INSECURE_SECRET_KEYS = frozenset(
    {
        DEV_SECRET_KEY,
        "django-insecure-docker-local-only-change-me",
        "change-me-to-a-long-random-string",
    }
)

INSECURE_PREFIX = "django-insecure-"
MIN_LENGTH = 50

GENERATE_HINT = (
    "Generate one with: python -c \"import secrets; print(secrets.token_urlsafe(50))\" "
    "and set it as DJANGO_SECRET_KEY in the .env file next to docker-compose.yml "
    "(not backend/.env: compose's environment block takes precedence over env_file)."
)


def validate_secret_key(secret_key, app_env):
    """Return the SECRET_KEY to use, raising ImproperlyConfigured if production gets a weak one.

    Outside production a missing key falls back to DEV_SECRET_KEY.
    """
    key = (secret_key or "").strip()
    if (app_env or "").strip().lower() != "production":
        return key or DEV_SECRET_KEY

    if not key:
        problem = "DJANGO_SECRET_KEY is not set"
    elif key in KNOWN_INSECURE_SECRET_KEYS:
        problem = "DJANGO_SECRET_KEY is a public placeholder published in this repository"
    elif key.startswith(INSECURE_PREFIX):
        problem = f"DJANGO_SECRET_KEY starts with '{INSECURE_PREFIX}'"
    elif len(key) < MIN_LENGTH:
        problem = f"DJANGO_SECRET_KEY is shorter than {MIN_LENGTH} characters"
    else:
        return key

    raise ImproperlyConfigured(
        f"Insecure SECRET_KEY in production (DJANGO_ENV=production): {problem}. {GENERATE_HINT}"
    )
