from django.conf import settings


def test_crm_sqlite_waits_for_locks():
    # Assistant writes run on worker threads next to normal requests; wait, do not fail.
    assert settings.DATABASES["default"]["OPTIONS"]["timeout"] >= 20


def test_assistant_throttle_rate():
    assert settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["assistant"] == "20/min"
