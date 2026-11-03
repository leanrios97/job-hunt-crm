import pytest
from rest_framework.test import APIClient


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture
def media_root(settings, tmp_path):
    """Uploaded files go to a temporary folder, never to the real media directory."""
    settings.MEDIA_ROOT = tmp_path / "media"
    return settings.MEDIA_ROOT


@pytest.fixture
def today():
    from django.utils import timezone

    return timezone.localdate()


@pytest.fixture
def make_company(db):
    from tracker.models import Company

    counter = {"n": 0}

    def _make(**kwargs):
        counter["n"] += 1
        kwargs.setdefault("name", f"Company {counter['n']}")
        return Company.objects.create(**kwargs)

    return _make


@pytest.fixture
def make_contact(db, make_company):
    from tracker.models import Contact

    def _make(**kwargs):
        kwargs.setdefault("full_name", "Jane Recruiter")
        return Contact.objects.create(**kwargs)

    return _make


@pytest.fixture
def catalog(db):
    """The built-in statuses, sources and stages.

    Migrations seed them, but transactional tests flush every table afterwards.
    """
    from tracker.catalog import seed_catalog
    from tracker.models import ApplicationSource, ApplicationStage, ApplicationStatus

    seed_catalog(ApplicationStatus, ApplicationSource, ApplicationStage)


@pytest.fixture
def make_application(db, catalog, make_company, today):
    from tracker.models import JobApplication

    def _make(contacts=(), **kwargs):
        if "company" not in kwargs:
            kwargs["company"] = make_company()
        kwargs.setdefault("position_title", "Backend Engineer")
        kwargs.setdefault("status", "applied")
        kwargs.setdefault("applied_at", today)
        # Catalog FKs point at the item key, so tests can pass plain keys.
        for field in ("status", "source", "stage_reached"):
            if isinstance(kwargs.get(field), str):
                kwargs[f"{field}_id"] = kwargs.pop(field)
        app = JobApplication.objects.create(**kwargs)
        if contacts:
            app.contacts.set(contacts)
        return app

    return _make
