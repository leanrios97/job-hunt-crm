import datetime as dt

import pytest
from django.utils import timezone

from tracker.models import ApplicationEvent, JobApplication, Notification, sync_stale_notifications

pytestmark = pytest.mark.django_db

APPS = "/api/applications/"
NOTIFICATIONS = "/api/notifications/"
NEXT = Notification.Kind.NEXT_ACTION_DUE
STALE = Notification.Kind.STALE_APPLICATION


def days(today, n):
    return today + dt.timedelta(days=n)


def ids(response):
    return sorted(item["id"] for item in response.json()["results"])


def visible(api, kind=None):
    results = api.get(NOTIFICATIONS).json()["results"]
    return [
        (n["application"]["id"], n["kind"])
        for n in results
        if kind is None or n["kind"] == kind
    ]


@pytest.fixture
def due_app(make_application, today):
    """A fresh (not stale) application whose next step is due today."""

    def _make(**kwargs):
        kwargs.setdefault("next_action", "Send follow-up email")
        kwargs.setdefault("next_action_due", today)
        kwargs.setdefault("last_contact_at", today)
        return make_application(**kwargs)

    return _make


# --- Validation -------------------------------------------------------------


def test_create_with_next_action_and_due(api, make_company, today):
    res = api.post(
        APPS,
        {
            "company": make_company().id,
            "position_title": "Dev",
            "next_action": "Call the recruiter",
            "next_action_due": days(today, 2).isoformat(),
        },
        format="json",
    )
    assert res.status_code == 201, res.json()
    body = res.json()
    assert body["next_action"] == "Call the recruiter"
    assert body["next_action_due"] == days(today, 2).isoformat()
    assert body["next_action_overdue"] is False
    assert body["next_action_due_today"] is False


def test_due_date_requires_next_action(api, make_company, today):
    res = api.post(
        APPS,
        {"company": make_company().id, "position_title": "Dev",
         "next_action_due": today.isoformat()},
        format="json",
    )
    assert res.status_code == 400
    assert "next_action" in res.json()


def test_blank_next_action_with_due_date_is_rejected(api, make_company, today):
    res = api.post(
        APPS,
        {"company": make_company().id, "position_title": "Dev", "next_action": "   ",
         "next_action_due": today.isoformat()},
        format="json",
    )
    assert res.status_code == 400
    assert "next_action" in res.json()


def test_next_action_requires_due_date(api, make_company):
    res = api.post(
        APPS,
        {"company": make_company().id, "position_title": "Dev", "next_action": "Call"},
        format="json",
    )
    assert res.status_code == 400
    assert "next_action_due" in res.json()


def test_partial_update_validates_against_current_values(api, due_app):
    app = due_app()
    res = api.patch(f"{APPS}{app.id}/", {"next_action": ""}, format="json")
    assert res.status_code == 400
    assert "next_action" in res.json()
    res = api.patch(f"{APPS}{app.id}/", {"next_action_due": None}, format="json")
    assert res.status_code == 400
    assert "next_action_due" in res.json()


def test_clearing_both_fields_is_allowed(api, due_app):
    app = due_app()
    res = api.patch(
        f"{APPS}{app.id}/", {"next_action": "", "next_action_due": None}, format="json"
    )
    assert res.status_code == 200, res.json()
    assert res.json()["next_action"] == ""
    assert res.json()["next_action_due"] is None


def test_past_due_date_is_allowed_and_flagged_overdue(api, make_company, today):
    res = api.post(
        APPS,
        {"company": make_company().id, "position_title": "Dev", "next_action": "Late",
         "next_action_due": days(today, -3).isoformat()},
        format="json",
    )
    assert res.status_code == 201, res.json()
    assert res.json()["next_action_overdue"] is True
    assert res.json()["next_action_due_today"] is False


def test_due_today_flag(api, due_app):
    body = api.get(f"{APPS}{due_app().id}/").json()
    assert body["next_action_due_today"] is True
    assert body["next_action_overdue"] is False


def test_next_action_is_trimmed(api, make_company, today):
    res = api.post(
        APPS,
        {"company": make_company().id, "position_title": "Dev", "next_action": "  Call  ",
         "next_action_due": today.isoformat()},
        format="json",
    )
    assert res.json()["next_action"] == "Call"


# --- Complete endpoint ------------------------------------------------------


def test_complete_next_action_records_note_and_clears_fields(api, due_app, today):
    earlier = days(today, -3)
    app = due_app(next_action="Send portfolio", last_contact_at=earlier)
    res = api.post(f"{APPS}{app.id}/complete-next-action/")
    assert res.status_code == 200, res.json()
    body = res.json()
    assert body["id"] == app.id
    assert body["next_action"] == ""
    assert body["next_action_due"] is None
    events = list(ApplicationEvent.objects.filter(application=app))
    assert len(events) == 1
    assert events[0].event_type == "note"
    assert events[0].date == today
    assert events[0].description == "Next step done: Send portfolio"
    app.refresh_from_db()
    # Bookkeeping, not contact with the company.
    assert app.last_contact_at == earlier
    assert app.next_action == ""
    assert app.next_action_due is None


def test_complete_without_next_action_returns_400(api, make_application):
    app = make_application()
    res = api.post(f"{APPS}{app.id}/complete-next-action/")
    assert res.status_code == 400
    assert not ApplicationEvent.objects.exists()


def test_complete_unknown_application_returns_404(api):
    assert api.post(f"{APPS}999/complete-next-action/").status_code == 404


# --- Filters & ordering -----------------------------------------------------


def test_filter_by_next_action(api, make_application, due_app, today):
    overdue = due_app(next_action_due=days(today, -2))
    upcoming = due_app(next_action_due=days(today, 5))
    none = make_application()
    assert ids(api.get(APPS, {"has_next_action": "true"})) == sorted([overdue.id, upcoming.id])
    assert ids(api.get(APPS, {"has_next_action": "false"})) == [none.id]
    assert ids(api.get(APPS, {"next_action_due_before": today.isoformat()})) == [overdue.id]
    assert ids(api.get(APPS, {"next_action_due_after": today.isoformat()})) == [upcoming.id]


def test_ordering_by_next_action_due(api, due_app, today):
    later = due_app(next_action_due=days(today, 4))
    sooner = due_app(next_action_due=days(today, 1))
    res = api.get(APPS, {"ordering": "next_action_due"})
    assert [r["id"] for r in res.json()["results"]] == [sooner.id, later.id]


# --- Notification sync ------------------------------------------------------


def test_sync_creates_next_action_notification_when_due(due_app, today):
    app = due_app()
    sync_stale_notifications()
    notification = Notification.objects.get()
    assert notification.application_id == app.id
    assert notification.kind == NEXT
    assert notification.reference_date == today


def test_sync_creates_notification_for_overdue_step(due_app, today):
    due_app(next_action_due=days(today, -4))
    sync_stale_notifications()
    assert Notification.objects.get().reference_date == days(today, -4)


def test_sync_skips_future_next_action(due_app, today):
    due_app(next_action_due=days(today, 1))
    sync_stale_notifications()
    assert not Notification.objects.exists()


def test_sync_skips_applications_without_next_action(make_application):
    make_application()
    sync_stale_notifications()
    assert not Notification.objects.exists()


@pytest.mark.parametrize("status", ["rejected", "hired", "ghosted", "withdrawn"])
def test_sync_skips_closed_applications(due_app, status):
    due_app(status=status)
    sync_stale_notifications()
    assert not Notification.objects.exists()


def test_sync_includes_draft_applications(due_app):
    due_app(status="draft")
    sync_stale_notifications()
    assert Notification.objects.filter(kind=NEXT).count() == 1


def test_next_action_sync_is_idempotent(due_app):
    due_app()
    sync_stale_notifications()
    sync_stale_notifications()
    sync_stale_notifications()
    assert Notification.objects.count() == 1


def test_next_action_and_stale_notifications_coexist(due_app, today):
    app = due_app(last_contact_at=days(today, -20))
    sync_stale_notifications()
    sync_stale_notifications()
    assert sorted(Notification.objects.values_list("kind", flat=True)) == sorted([NEXT, STALE])
    assert Notification.objects.filter(application=app).count() == 2


def test_future_next_action_does_not_suppress_stale_alert(due_app, today):
    due_app(last_contact_at=days(today, -20), next_action_due=days(today, 3))
    sync_stale_notifications()
    assert list(Notification.objects.values_list("kind", flat=True)) == [STALE]


def test_dismissed_next_action_notification_is_not_recreated(due_app):
    due_app()
    sync_stale_notifications()
    Notification.objects.update(dismissed_at=timezone.now() - dt.timedelta(days=60))
    sync_stale_notifications()
    assert Notification.objects.count() == 1


# --- Visibility -------------------------------------------------------------


def test_list_renders_next_action_notification(api, due_app, today):
    app = due_app(position_title="Python Dev", next_action="Send references")
    body = api.get(NOTIFICATIONS).json()
    assert body["count"] == 1
    assert body["unread_count"] == 1
    item = body["results"][0]
    assert item["kind"] == "next_action_due"
    assert item["reference_date"] == today.isoformat()
    assert item["application"]["id"] == app.id
    assert item["application"]["position_title"] == "Python Dev"
    assert item["application"]["next_action"] == "Send references"
    assert item["application"]["next_action_due"] == today.isoformat()


def test_list_shows_both_kinds_for_one_application(api, due_app, today):
    app = due_app(last_contact_at=days(today, -20))
    assert sorted(visible(api)) == sorted([(app.id, "next_action_due"),
                                           (app.id, "stale_application")])
    assert api.get(NOTIFICATIONS).json()["unread_count"] == 2


def test_completing_step_hides_notification(api, due_app):
    app = due_app()
    assert visible(api) == [(app.id, "next_action_due")]
    api.post(f"{APPS}{app.id}/complete-next-action/")
    assert visible(api) == []


def test_clearing_step_hides_notification(api, due_app):
    app = due_app()
    assert visible(api) == [(app.id, "next_action_due")]
    JobApplication.objects.filter(pk=app.pk).update(next_action="", next_action_due=None)
    assert visible(api) == []


def test_closing_application_hides_notification(api, due_app):
    app = due_app()
    assert visible(api) == [(app.id, "next_action_due")]
    JobApplication.objects.filter(pk=app.pk).update(status="rejected")
    assert visible(api) == []


def test_moving_due_date_to_future_hides_notification(api, due_app, today):
    app = due_app()
    assert len(visible(api)) == 1
    JobApplication.objects.filter(pk=app.pk).update(next_action_due=days(today, 3))
    assert visible(api) == []


def test_moving_due_date_creates_a_new_notification(api, due_app, today):
    app = due_app(next_action_due=days(today, -2))
    first = api.get(NOTIFICATIONS).json()["results"][0]["id"]
    api.post(f"{NOTIFICATIONS}{first}/dismiss/")
    assert visible(api) == []
    JobApplication.objects.filter(pk=app.pk).update(next_action_due=today)
    body = api.get(NOTIFICATIONS).json()
    assert body["count"] == 1
    assert body["results"][0]["id"] != first
    assert body["results"][0]["reference_date"] == today.isoformat()
    assert Notification.objects.filter(kind=NEXT).count() == 2


def test_dismissed_next_action_notification_stays_hidden(api, due_app):
    due_app()
    notification_id = api.get(NOTIFICATIONS).json()["results"][0]["id"]
    api.post(f"{NOTIFICATIONS}{notification_id}/dismiss/")
    assert visible(api) == []
    assert visible(api) == []


def test_dismissing_one_kind_keeps_the_other(api, due_app, today):
    app = due_app(last_contact_at=days(today, -20))
    results = api.get(NOTIFICATIONS).json()["results"]
    next_id = next(n["id"] for n in results if n["kind"] == "next_action_due")
    api.post(f"{NOTIFICATIONS}{next_id}/dismiss/")
    assert visible(api) == [(app.id, "stale_application")]


def test_read_all_marks_both_kinds(api, due_app, today):
    due_app(last_contact_at=days(today, -20))
    assert api.get(NOTIFICATIONS).json()["unread_count"] == 2
    assert api.post(f"{NOTIFICATIONS}read-all/").json()["marked_read"] == 2
    assert api.get(NOTIFICATIONS).json()["unread_count"] == 0


# --- Dashboard --------------------------------------------------------------


def test_dashboard_upcoming_next_steps(api, make_application, due_app, today):
    overdue = due_app(next_action_due=days(today, -3))
    due_today = due_app(next_action_due=today)
    soon = due_app(next_action_due=days(today, 7))
    later = due_app(next_action_due=days(today, 20))
    due_app(next_action_due=days(today, -1), status="rejected")  # closed: excluded
    make_application()  # no next step

    section = api.get("/api/dashboard/").json()["next_actions"]

    assert section["overdue_count"] == 1
    assert section["today_count"] == 1
    assert section["next_7_days_count"] == 1
    assert section["total"] == 4
    assert [a["id"] for a in section["applications"]] == [
        overdue.id, due_today.id, soon.id, later.id
    ]


def test_dashboard_next_steps_are_limited_to_ten(api, due_app, today):
    for n in range(12):
        due_app(next_action_due=days(today, n))
    section = api.get("/api/dashboard/").json()["next_actions"]
    assert len(section["applications"]) == 10
    assert section["total"] == 12


# --- Edge cases -------------------------------------------------------------


def test_reopening_a_closed_application_shows_the_same_notification_again(api, due_app):
    app = due_app()
    first = api.get(NOTIFICATIONS).json()["results"][0]["id"]
    JobApplication.objects.filter(pk=app.pk).update(status="rejected")
    assert visible(api) == []
    JobApplication.objects.filter(pk=app.pk).update(status="applied")
    body = api.get(NOTIFICATIONS).json()
    assert [n["id"] for n in body["results"]] == [first]
    assert Notification.objects.count() == 1


def test_patch_clearing_only_the_due_date_is_rejected(api, due_app):
    app = due_app()
    res = api.patch(f"{APPS}{app.id}/", {"next_action_due": None}, format="json")
    assert res.status_code == 400
    assert "next_action_due" in res.json()
    app.refresh_from_db()
    assert app.next_action_due is not None


def test_patch_whitespace_only_next_action_with_due_date_is_rejected(api, make_application, today):
    app = make_application()
    res = api.patch(
        f"{APPS}{app.id}/", {"next_action": "   ", "next_action_due": today.isoformat()},
        format="json",
    )
    assert res.status_code == 400
    assert "next_action" in res.json()


def test_complete_is_allowed_on_a_closed_application(api, due_app):
    # Closing hides the reminder, but the user may still log the step as done.
    app = due_app(status="rejected")
    res = api.post(f"{APPS}{app.id}/complete-next-action/")
    assert res.status_code == 200
    assert res.json()["next_action"] == ""
    assert ApplicationEvent.objects.filter(application=app).count() == 1


@pytest.mark.parametrize("ordering", ["next_action_due", "-next_action_due"])
def test_ordering_by_next_action_due_puts_empty_steps_last(api, make_application, due_app,
                                                           today, ordering):
    none = make_application()
    sooner = due_app(next_action_due=days(today, 1))
    later = due_app(next_action_due=days(today, 4))
    result = [r["id"] for r in api.get(APPS, {"ordering": ordering}).json()["results"]]
    dated = [sooner.id, later.id] if ordering == "next_action_due" else [later.id, sooner.id]
    assert result == [*dated, none.id]


def test_has_next_action_filter_includes_closed_applications(api, due_app):
    # The filter answers "is a step recorded?", unlike the dashboard and the bell,
    # which only consider open applications.
    closed = due_app(status="rejected")
    open_app = due_app()
    assert ids(api.get(APPS, {"has_next_action": "true"})) == sorted([closed.id, open_app.id])
