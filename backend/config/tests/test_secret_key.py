"""Production must refuse to start with a missing, public or weak SECRET_KEY."""

import pytest
from django.core.exceptions import ImproperlyConfigured

from config.secret_key import (
    DEV_SECRET_KEY,
    KNOWN_INSECURE_SECRET_KEYS,
    validate_secret_key,
)

STRONG_KEY = "Zx8q" * 15  # 60 chars, no insecure prefix


@pytest.mark.parametrize("key", sorted(KNOWN_INSECURE_SECRET_KEYS))
def test_production_rejects_known_public_keys(key):
    with pytest.raises(ImproperlyConfigured, match="DJANGO_SECRET_KEY"):
        validate_secret_key(key, "production")


def test_known_keys_include_the_old_docker_compose_default():
    assert "django-insecure-docker-local-only-change-me" in KNOWN_INSECURE_SECRET_KEYS


@pytest.mark.parametrize("key", [None, "", "   "])
def test_production_rejects_a_missing_key(key):
    with pytest.raises(ImproperlyConfigured, match="DJANGO_SECRET_KEY"):
        validate_secret_key(key, "production")


def test_production_rejects_the_django_insecure_prefix_even_when_long():
    with pytest.raises(ImproperlyConfigured, match="django-insecure-"):
        validate_secret_key("django-insecure-" + "a1B2" * 15, "production")


def test_production_rejects_a_short_key():
    with pytest.raises(ImproperlyConfigured, match="50"):
        validate_secret_key("x" * 49, "production")


def test_error_message_explains_how_to_generate_a_key():
    with pytest.raises(ImproperlyConfigured, match="secrets.token_urlsafe"):
        validate_secret_key(None, "production")


def test_production_is_matched_case_and_whitespace_insensitively():
    with pytest.raises(ImproperlyConfigured):
        validate_secret_key(DEV_SECRET_KEY, " Production ")


def test_production_accepts_a_strong_key():
    assert validate_secret_key(STRONG_KEY, "production") == STRONG_KEY


def test_production_accepts_a_django_generated_key():
    from django.core.management.utils import get_random_secret_key

    key = get_random_secret_key()
    assert validate_secret_key(key, "production") == key


def test_production_accepts_the_documented_generator_output():
    import secrets

    key = secrets.token_urlsafe(50)
    assert validate_secret_key(key, "production") == key


@pytest.mark.parametrize("app_env", ["development", "test", ""])
def test_non_production_keeps_the_default_key(app_env):
    assert validate_secret_key(DEV_SECRET_KEY, app_env) == DEV_SECRET_KEY


def test_non_production_falls_back_to_the_default_when_missing():
    assert validate_secret_key(None, "development") == DEV_SECRET_KEY
    assert validate_secret_key("", "development") == DEV_SECRET_KEY
