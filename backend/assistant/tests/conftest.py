import pytest
from django.core.cache import cache


@pytest.fixture(autouse=True)
def clear_throttle_history():
    # The chat throttle counts requests in the cache; each test starts from zero.
    cache.clear()
    yield
    cache.clear()
