"""Service layer of the tracker: use cases the views and other apps call."""

import pytest

from tracker import services
from tracker.models import ApplicationStatus


def test_dashboard_lists_every_status_in_board_order(make_application, today):
    make_application(status="applied")
    data = services.dashboard(today)
    assert list(data["status_counts"]) == [s.key for s in ApplicationStatus.objects.all()]
    assert data["status_counts"]["applied"] == 1
    assert len(data["applications_per_week"]) == services.WEEKS_IN_DASHBOARD


def test_contact_activity_returns_applications_and_events_of_the_contact(make_application, make_contact):
    contact = make_contact()
    app = make_application(contacts=[contact])
    applications, events = services.contact_activity(contact)
    assert list(applications) == [app]
    assert list(events) == []


def test_reorder_catalog_requires_every_id_exactly_once(catalog):
    ids = list(ApplicationStatus.objects.values_list("id", flat=True))
    with pytest.raises(services.ReorderMismatch):
        services.reorder_catalog(ApplicationStatus, ids[:-1])
    with pytest.raises(services.ReorderMismatch):
        services.reorder_catalog(ApplicationStatus, [*ids, ids[0]])
    services.reorder_catalog(ApplicationStatus, list(reversed(ids)))
    assert list(ApplicationStatus.objects.order_by("order").values_list("id", flat=True)) == list(reversed(ids))


def test_complete_next_action_logs_a_note_and_clears_the_step(make_application, today):
    app = make_application(next_action="Send follow-up", next_action_due=today)
    services.complete_next_action(app)
    app.refresh_from_db()
    assert app.next_action == "" and app.next_action_due is None
    assert app.events.filter(description="Next step done: Send follow-up").exists()


def test_public_lookups_for_other_apps(make_application, make_company, make_contact):
    app = make_application(job_url="https://example.com/job/1")
    assert services.find_application(app.pk) == app
    assert services.company_exists(app.company_id)
    assert not services.company_exists(0)
    assert services.find_contact(make_contact().pk) is not None
    assert services.applications_with_job_url() == [(app.pk, "https://example.com/job/1")]
