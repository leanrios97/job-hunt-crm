import pytest
from django.core.cache import cache


@pytest.fixture(autouse=True)
def clear_throttle_history():
    """The rules and preferences throttles count requests in the cache; each test starts from zero."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def no_manual_cooldown(settings):
    """Most tests search twice in a row; the cooldown tests set it themselves."""
    settings.APIFY_MANUAL_COOLDOWN_MINUTES = 0


@pytest.fixture(autouse=True)
def no_posts_source(settings):
    """The posts source is opt-in per test: the jobs tests mock Apify only for the jobs actor."""
    settings.APIFY_POSTS_ENABLED = False


@pytest.fixture(autouse=True)
def no_apify_token(monkeypatch):
    """A developer's real token must never leak into a test run (and no test calls Apify)."""
    monkeypatch.delenv("APIFY_TOKEN", raising=False)
