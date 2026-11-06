import datetime as dt

import pytest

from tracker.catalog import BUILTIN_SOURCES, BUILTIN_STAGES, BUILTIN_STATUSES
from tracker.models import (
    AppSettings,
    ApplicationSource,
    ApplicationStage,
    ApplicationStatus,
    JobApplication,
    Notification,
    stale_cutoff,
    sync_stale_notifications,
)

pytestmark = pytest.mark.django_db

STATUSES = "/api/settings/statuses/"
SOURCES = "/api/settings/sources/"
STAGES = "/api/settings/stages/"
APP_SETTINGS = "/api/settings/"
APPS = "/api/applications/"


def keys(response):
    return [item["key"] for item in response.json()]


# --- Seeded catalog ---------------------------------------------------------


def test_migrations_seed_the_builtin_catalog_in_order():
    assert list(ApplicationStatus.objects.values_list("key", flat=True)) == [
        s["key"] for s in BUILTIN_STATUSES
    ]
    # The opportunities app adds its own source after the built-ins (its migration 0002).
    assert list(ApplicationSource.objects.values_list("key", flat=True)) == [
        *(s["key"] for s in BUILTIN_SOURCES), "getonboard"
    ]
    assert list(ApplicationStage.objects.values_list("key", flat=True)) == [
        s["key"] for s in BUILTIN_STAGES
    ]


def test_frozen_migration_seed_matches_the_catalog_module():
    import importlib

    migration = importlib.import_module("tracker.migrations.0004_seed_catalog")
    assert migration.STATUSES == BUILTIN_STATUSES
    assert migration.SOURCES == BUILTIN_SOURCES
    assert migration.STAGES == BUILTIN_STAGES


def test_seed_catalog_restores_missing_items_without_touching_existing_ones():
    from tracker.catalog import seed_catalog

    ApplicationSource.objects.filter(key="email").delete()
    ApplicationSource.objects.filter(key="indeed").update(label="Indeed jobs")
    seed_catalog(ApplicationStatus, ApplicationSource, ApplicationStage)
    assert ApplicationSource.objects.filter(key="email").exists()
    assert ApplicationSource.objects.get(key="indeed").label == "Indeed jobs"
    assert ApplicationSource.objects.filter(is_default=True).count() == 1


def test_seeded_status_flags_match_the_previous_business_rules():
    active = set(ApplicationStatus.objects.filter(counts_as_active=True).values_list("key", flat=True))
    closed = set(ApplicationStatus.objects.filter(is_closed=True).values_list("key", flat=True))
    assert active == {"applied", "in_review", "interviewing", "technical_test", "offer"}
    assert closed == {"hired", "rejected", "ghosted", "withdrawn"}
    assert ApplicationStatus.objects.get(is_default=True).key == "applied"
    assert ApplicationSource.objects.get(is_default=True).key == "linkedin"
    assert ApplicationStage.objects.get(is_default=True).key == "none"


def test_builtin_items_have_blank_labels_so_the_ui_translation_applies():
    assert set(ApplicationStatus.objects.values_list("label", flat=True)) == {""}


def test_new_application_gets_the_default_status_source_and_stage(make_company):
    app = JobApplication.objects.create(company=make_company(), position_title="Dev")
    assert (app.status_id, app.source_id, app.stage_reached_id) == ("applied", "linkedin", "none")


def test_new_application_follows_a_changed_default(api, make_company):
    ApplicationStatus.objects.filter(key="draft").update(is_default=False)
    draft = ApplicationStatus.objects.get(key="draft")
    draft.is_default = True
    draft.save()
    res = api.post(APPS, {"company": make_company().id, "position_title": "Dev"}, format="json")
    assert res.status_code == 201, res.json()
    assert res.json()["status"] == "draft"


# --- Catalog CRUD -----------------------------------------------------------


def test_list_statuses_in_order_with_flags_and_usage(api, make_application):
    make_application(status="applied")
    make_application(status="applied")
    body = api.get(STATUSES).json()
    assert [s["key"] for s in body] == [s["key"] for s in BUILTIN_STATUSES]
    applied = next(s for s in body if s["key"] == "applied")
    assert applied["usage_count"] == 2
    assert applied["counts_as_active"] is True
    assert applied["is_closed"] is False
    assert applied["is_default"] is True
    assert applied["color"] == "sky"
    assert next(s for s in body if s["key"] == "draft")["usage_count"] == 0


def test_create_status_generates_key_and_appends_it(api):
    res = api.post(
        STATUSES,
        {"label": "On hold", "color": "orange", "counts_as_active": True},
        format="json",
    )
    assert res.status_code == 201, res.json()
    body = res.json()
    assert body["key"] == "on_hold"
    assert body["is_active"] is True
    assert keys(api.get(STATUSES))[-1] == "on_hold"


def test_create_requires_a_label(api):
    res = api.post(SOURCES, {"label": "  "}, format="json")
    assert res.status_code == 400
    assert "label" in res.json()


def test_generated_key_is_unique(api):
    api.post(SOURCES, {"label": "Glassdoor"}, format="json")
    res = api.post(SOURCES, {"label": "Glassdoor!"}, format="json")
    assert res.status_code == 201, res.json()
    assert res.json()["key"] == "glassdoor_2"


def test_explicit_duplicate_key_is_rejected(api):
    res = api.post(SOURCES, {"key": "linkedin", "label": "LinkedIn again"}, format="json")
    assert res.status_code == 400
    assert "key" in res.json()


def test_key_cannot_change_after_creation(api):
    source = ApplicationSource.objects.get(key="indeed")
    res = api.patch(f"{SOURCES}{source.id}/", {"key": "renamed", "label": "Indeed jobs"}, format="json")
    assert res.status_code == 200, res.json()
    source.refresh_from_db()
    assert source.key == "indeed"
    assert source.label == "Indeed jobs"


def test_builtin_label_can_be_cleared_but_custom_label_cannot(api):
    indeed = ApplicationSource.objects.get(key="indeed")
    api.patch(f"{SOURCES}{indeed.id}/", {"label": "Indeed jobs"}, format="json")
    assert api.patch(f"{SOURCES}{indeed.id}/", {"label": ""}, format="json").status_code == 200

    custom = api.post(SOURCES, {"label": "Glassdoor"}, format="json").json()
    res = api.patch(f"{SOURCES}{custom['id']}/", {"label": ""}, format="json")
    assert res.status_code == 400
    assert "label" in res.json()


def test_status_color_must_come_from_the_palette(api):
    res = api.post(STATUSES, {"label": "Odd", "color": "#ff00ff"}, format="json")
    assert res.status_code == 400
    assert "color" in res.json()


def test_closed_status_cannot_count_as_active(api):
    res = api.post(
        STATUSES, {"label": "Odd", "is_closed": True, "counts_as_active": True}, format="json"
    )
    assert res.status_code == 400


def test_reorder_rewrites_the_order(api):
    ids = [s["id"] for s in api.get(STAGES).json()]
    reordered = [ids[-1], *ids[:-1]]
    res = api.post(f"{STAGES}reorder/", {"ids": reordered}, format="json")
    assert res.status_code == 200, res.json()
    assert [s["id"] for s in res.json()] == reordered
    assert [s["id"] for s in api.get(STAGES).json()] == reordered


def test_reorder_requires_every_id_exactly_once(api):
    ids = [s["id"] for s in api.get(STAGES).json()]
    assert api.post(f"{STAGES}reorder/", {"ids": ids[:-1]}, format="json").status_code == 400
    assert api.post(f"{STAGES}reorder/", {"ids": [*ids, ids[0]]}, format="json").status_code == 400


# --- Default item -----------------------------------------------------------


def test_marking_a_new_default_clears_the_previous_one(api):
    draft = ApplicationStatus.objects.get(key="draft")
    res = api.patch(f"{STATUSES}{draft.id}/", {"is_default": True}, format="json")
    assert res.status_code == 200, res.json()
    assert list(ApplicationStatus.objects.filter(is_default=True).values_list("key", flat=True)) == ["draft"]


def test_default_cannot_be_unset_directly(api):
    applied = ApplicationStatus.objects.get(key="applied")
    res = api.patch(f"{STATUSES}{applied.id}/", {"is_default": False}, format="json")
    assert res.status_code == 400
    assert ApplicationStatus.objects.get(key="applied").is_default


def test_default_cannot_be_deactivated(api):
    applied = ApplicationStatus.objects.get(key="applied")
    res = api.patch(f"{STATUSES}{applied.id}/", {"is_active": False}, format="json")
    assert res.status_code == 400


def test_inactive_item_cannot_become_default(api):
    draft = ApplicationStatus.objects.get(key="draft")
    api.patch(f"{STATUSES}{draft.id}/", {"is_active": False}, format="json")
    res = api.patch(f"{STATUSES}{draft.id}/", {"is_default": True}, format="json")
    assert res.status_code == 400


def test_default_cannot_be_deleted(api):
    linkedin = ApplicationSource.objects.get(key="linkedin")
    res = api.delete(f"{SOURCES}{linkedin.id}/")
    assert res.status_code == 409
    assert ApplicationSource.objects.filter(key="linkedin").exists()


# --- Delete protection ------------------------------------------------------


def test_item_in_use_cannot_be_deleted(api, make_application):
    make_application(source="indeed")
    indeed = ApplicationSource.objects.get(key="indeed")
    res = api.delete(f"{SOURCES}{indeed.id}/")
    assert res.status_code == 409
    assert "deactivate" in res.json()["detail"].lower()
    assert ApplicationSource.objects.filter(key="indeed").exists()


def test_unused_item_can_be_deleted(api):
    email = ApplicationSource.objects.get(key="email")
    assert api.delete(f"{SOURCES}{email.id}/").status_code == 204
    assert not ApplicationSource.objects.filter(key="email").exists()


# --- Deactivated items ------------------------------------------------------


def test_inactive_status_is_rejected_for_new_applications(api, make_company):
    ApplicationStatus.objects.filter(key="ghosted").update(is_active=False)
    res = api.post(
        APPS,
        {"company": make_company().id, "position_title": "Dev", "status": "ghosted"},
        format="json",
    )
    assert res.status_code == 400
    assert "status" in res.json()


def test_inactive_value_is_kept_on_existing_applications(api, make_application):
    app = make_application(status="ghosted", source="indeed", stage_reached="hr_interview")
    ApplicationStatus.objects.filter(key="ghosted").update(is_active=False)
    ApplicationSource.objects.filter(key="indeed").update(is_active=False)
    ApplicationStage.objects.filter(key="hr_interview").update(is_active=False)

    detail = api.get(f"{APPS}{app.id}/").json()
    assert (detail["status"], detail["source"], detail["stage_reached"]) == (
        "ghosted", "indeed", "hr_interview",
    )
    # Saving the edit form sends the current values back unchanged.
    res = api.put(
        f"{APPS}{app.id}/",
        {**detail, "notes": "still waiting"},
        format="json",
    )
    assert res.status_code == 200, res.json()


def test_inactive_value_cannot_be_chosen_on_an_existing_application(api, make_application):
    app = make_application(status="applied")
    ApplicationStatus.objects.filter(key="ghosted").update(is_active=False)
    res = api.patch(f"{APPS}{app.id}/", {"status": "ghosted"}, format="json")
    assert res.status_code == 400


def test_custom_status_can_be_used_and_filtered(api, make_application):
    api.post(STATUSES, {"label": "On hold", "color": "orange"}, format="json")
    app = make_application()
    res = api.patch(f"{APPS}{app.id}/", {"status": "on_hold"}, format="json")
    assert res.status_code == 200, res.json()
    make_application(status="rejected")
    listed = api.get(APPS, {"status": "on_hold,draft"}).json()["results"]
    assert [a["id"] for a in listed] == [app.id]


# --- Stale rule -------------------------------------------------------------


def test_custom_active_status_makes_applications_stale(api, make_application, today):
    api.post(STATUSES, {"label": "On hold", "counts_as_active": True}, format="json")
    app = make_application(status="on_hold", last_contact_at=today - dt.timedelta(days=20))
    assert app.is_stale is True
    assert list(JobApplication.objects.stale()) == [app]


def test_turning_off_counts_as_active_stops_staleness(api, make_application, today):
    app = make_application(status="offer", last_contact_at=today - dt.timedelta(days=20))
    offer = ApplicationStatus.objects.get(key="offer")
    api.patch(f"{STATUSES}{offer.id}/", {"counts_as_active": False}, format="json")
    app.refresh_from_db()
    assert app.is_stale is False
    assert not JobApplication.objects.stale().exists()
    assert api.get(f"{APPS}{app.id}/").json()["is_stale"] is False


# --- Stale days setting -----------------------------------------------------


def test_app_settings_default_to_the_django_setting(api, settings):
    assert api.get(APP_SETTINGS).json() == {"stale_after_days": settings.STALE_AFTER_DAYS}


@pytest.mark.parametrize("value", [0, 366, "abc"])
def test_stale_after_days_must_be_between_1_and_365(api, value):
    res = api.patch(APP_SETTINGS, {"stale_after_days": value}, format="json")
    assert res.status_code == 400
    assert "stale_after_days" in res.json()


def test_changing_stale_days_moves_the_cutoff(api, today):
    res = api.patch(APP_SETTINGS, {"stale_after_days": 7}, format="json")
    assert res.status_code == 200
    assert res.json() == {"stale_after_days": 7}
    assert AppSettings.load().stale_after_days == 7
    assert stale_cutoff(today) == today - dt.timedelta(days=7)


def test_stale_days_drive_is_stale_filters_and_dashboard(api, make_application, today):
    app = make_application(last_contact_at=today - dt.timedelta(days=8))
    assert api.get(f"{APPS}{app.id}/").json()["is_stale"] is False
    assert api.get("/api/dashboard/").json()["stale_count"] == 0

    api.patch(APP_SETTINGS, {"stale_after_days": 7}, format="json")

    assert api.get(f"{APPS}{app.id}/").json()["is_stale"] is True
    assert [a["id"] for a in api.get(APPS, {"is_stale": "true"}).json()["results"]] == [app.id]
    assert api.get("/api/dashboard/").json()["stale_count"] == 1


def test_stale_days_drive_notifications(api, make_application, today):
    app = make_application(last_contact_at=today - dt.timedelta(days=8))
    assert api.get("/api/notifications/").json()["count"] == 0
    api.patch(APP_SETTINGS, {"stale_after_days": 7}, format="json")
    body = api.get("/api/notifications/").json()
    assert [n["application"]["id"] for n in body["results"]] == [app.id]
    assert body["results"][0]["reference_date"] == (today - dt.timedelta(days=8)).isoformat()


def test_dismissed_notification_nags_again_after_the_configured_period(make_application, today):
    from django.utils import timezone

    AppSettings.objects.update_or_create(pk=1, defaults={"stale_after_days": 5})
    make_application(last_contact_at=today - dt.timedelta(days=10))
    sync_stale_notifications()
    Notification.objects.update(dismissed_at=timezone.now() - dt.timedelta(days=4))
    sync_stale_notifications()
    assert Notification.objects.count() == 1
    Notification.objects.update(dismissed_at=timezone.now() - dt.timedelta(days=5))
    sync_stale_notifications()
    assert Notification.objects.count() == 2


# --- Choices endpoint -------------------------------------------------------


def test_choices_expose_catalog_with_flags(api):
    ApplicationSource.objects.filter(key="email").update(is_active=False)
    body = api.get("/api/choices/").json()
    applied = next(c for c in body["status"] if c["value"] == "applied")
    assert applied == {
        "value": "applied",
        "label": "",
        "color": "sky",
        "counts_as_active": True,
        "is_closed": False,
        "is_active": True,
        "is_default": True,
    }
    assert [c["value"] for c in body["status"]] == [s["key"] for s in BUILTIN_STATUSES]
    email = next(c for c in body["source"] if c["value"] == "email")
    assert email == {"value": "email", "label": "", "is_active": False, "is_default": False}
    assert any(c["value"] == "data_shared" for c in body["event_type"])


# --- Model-level default invariant (review fixes) ---------------------------


def test_model_refuses_to_delete_the_default():
    from django.core.exceptions import ValidationError

    with pytest.raises(ValidationError):
        ApplicationStatus.objects.get(key="applied").delete()
    assert ApplicationStatus.objects.filter(key="applied").exists()


def test_model_refuses_to_unset_the_only_default():
    from django.core.exceptions import ValidationError

    applied = ApplicationStatus.objects.get(key="applied")
    applied.is_default = False
    with pytest.raises(ValidationError):
        applied.save()
    assert ApplicationStatus.objects.get(key="applied").is_default


def test_model_refuses_to_deactivate_the_default():
    from django.core.exceptions import ValidationError

    linkedin = ApplicationSource.objects.get(key="linkedin")
    linkedin.is_active = False
    with pytest.raises(ValidationError):
        linkedin.save()
    with pytest.raises(ValidationError):
        linkedin.full_clean()


def test_model_allows_moving_the_default():
    draft = ApplicationStatus.objects.get(key="draft")
    draft.is_default = True
    draft.save()
    assert ApplicationStatus.default_key() == "draft"


def test_creating_an_application_without_any_default_is_a_400(api, make_company):
    # Only reachable through raw SQL or a broken restore; it must not be a 500.
    ApplicationStage.objects.update(is_default=False)
    res = api.post(APPS, {"company": make_company().id, "position_title": "Dev"}, format="json")
    assert res.status_code == 400
    assert "stage_reached" in res.json()
    assert "default" in res.json()["stage_reached"][0].lower()


def test_concurrent_default_change_is_a_409_not_a_500(api, monkeypatch):
    # Simulate a race: another request set a default between our clear and our save.
    from tracker.models import CatalogItem

    monkeypatch.setattr(CatalogItem, "_clear_other_defaults", lambda self: None)
    draft = ApplicationStatus.objects.get(key="draft")
    res = api.patch(f"{STATUSES}{draft.id}/", {"is_default": True}, format="json")
    assert res.status_code == 409
    assert ApplicationStatus.default_key() == "applied"


# --- Admin guards -----------------------------------------------------------


def test_admin_makes_key_read_only_on_change_and_blocks_deleting_the_default(rf):
    from django.contrib.admin.sites import site

    admin = site._registry[ApplicationStatus]
    request = rf.get("/")
    applied = ApplicationStatus.objects.get(key="applied")
    draft = ApplicationStatus.objects.get(key="draft")
    assert "key" in admin.get_readonly_fields(request, applied)
    assert "key" not in admin.get_readonly_fields(request, None)
    assert "is_active" not in admin.list_editable
    request.user = type("U", (), {"has_perm": lambda *a, **k: True, "is_active": True, "is_staff": True})()
    assert admin.has_delete_permission(request, applied) is False
    assert admin.has_delete_permission(request, draft) is True


def test_admin_bulk_delete_skips_the_default(rf):
    from django.contrib.admin.sites import site
    from django.contrib.messages.storage.fallback import FallbackStorage

    admin = site._registry[ApplicationSource]
    request = rf.post("/")
    request.session = {}
    request._messages = FallbackStorage(request)
    admin.delete_queryset(request, ApplicationSource.objects.filter(key__in=["linkedin", "email"]))
    assert ApplicationSource.objects.filter(key="linkedin").exists()
    assert not ApplicationSource.objects.filter(key="email").exists()


def test_admin_cannot_delete_the_settings_singleton(rf):
    from django.contrib.admin.sites import site

    assert site._registry[AppSettings].has_delete_permission(rf.get("/"), AppSettings.load()) is False
