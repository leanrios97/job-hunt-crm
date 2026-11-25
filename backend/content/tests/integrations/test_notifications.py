"""Bell notifications of the content module: due and overdue publications, overdue production."""

import datetime as dt

import pytest
from django.db import IntegrityError, transaction

from content.models import Account, Piece, PlatformVariant
from tracker.models import Notification

pytestmark = pytest.mark.django_db

BELL = "/api/notifications/"
UTC = dt.timezone.utc
# Wednesday 2026-03-04, 15:00 UTC = 12:00 in the test time zone (America/Argentina/Cordoba, UTC-3).
NOW = dt.datetime(2026, 3, 4, 15, 0, tzinfo=UTC)
TODAY = dt.date(2026, 3, 4)

DUE_TODAY = Notification.Kind.CONTENT_PUBLICATION_DUE_TODAY
OVERDUE = Notification.Kind.CONTENT_PUBLICATION_OVERDUE
PRODUCTION = Notification.Kind.CONTENT_PRODUCTION_OVERDUE


@pytest.fixture(autouse=True)
def frozen_now(monkeypatch):
    monkeypatch.setattr("content.clock.now", lambda: NOW)
    monkeypatch.setattr("django.utils.timezone.now", lambda: NOW)


def at(day, hour=12):
    """A moment on March `day` at local `hour` (UTC-3)."""
    return dt.datetime(2026, 3, day, hour + 3, 0, tzinfo=UTC)


@pytest.fixture
def schedule(piece, account):
    def _schedule(when, *, piece=piece, account=account):
        return PlatformVariant.objects.create(
            piece=piece, account=account, status="scheduled", scheduled_at=when
        )

    return _schedule


def bell(api):
    body = api.get(BELL).json()
    return body["results"], body


def content_rows(api):
    return [r for r in bell(api)[0] if r["kind"].startswith("content_")]


# --- Creation and kinds ---


def test_a_publication_due_today_raises_one_notification(api, schedule):
    variant = schedule(at(4, 18))
    [row] = content_rows(api)
    assert row["kind"] == DUE_TODAY
    assert row["content_target_id"] == variant.id
    assert row["reference_date"] == "2026-03-04"
    assert row["application"] is None and row["prospect"] is None
    assert row["content"]["target"] == "variant"
    assert row["content"]["piece"] == variant.piece_id
    assert row["content"]["title"] == variant.piece.title


def test_a_past_publication_is_overdue_not_due_today(api, schedule):
    schedule(at(2, 10))
    [row] = content_rows(api)
    assert row["kind"] == OVERDUE
    assert row["reference_date"] == "2026-03-02"


def test_earlier_today_is_still_due_today_and_it_turns_overdue_tomorrow(api, schedule, monkeypatch):
    schedule(at(4, 8))
    assert [r["kind"] for r in content_rows(api)] == [DUE_TODAY]
    tomorrow = NOW + dt.timedelta(days=1)
    monkeypatch.setattr("content.clock.now", lambda: tomorrow)
    monkeypatch.setattr("django.utils.timezone.now", lambda: tomorrow)
    assert [r["kind"] for r in content_rows(api)] == [OVERDUE]


def test_a_future_publication_raises_nothing(api, schedule):
    schedule(at(5, 10))
    assert content_rows(api) == []


def test_a_piece_whose_production_date_passed_raises_a_notification(api, piece):
    piece.production_date = dt.date(2026, 3, 3)
    piece.save()
    [row] = content_rows(api)
    assert row["kind"] == PRODUCTION
    assert row["content_target_id"] == piece.id
    assert row["reference_date"] == "2026-03-03"
    assert row["content"]["target"] == "piece"
    assert row["content"]["piece"] == piece.id


def test_production_due_today_or_later_or_done_raises_nothing(api, piece, project):
    piece.production_date = TODAY
    piece.save()
    Piece.objects.create(project=project, title="Later", production_date=dt.date(2026, 3, 9))
    Piece.objects.create(
        project=project, title="Done", production_date=dt.date(2026, 3, 1), production_done=True
    )
    assert content_rows(api) == []


def test_drafts_and_published_variants_raise_nothing(api, piece, account):
    PlatformVariant.objects.create(piece=piece, account=account, status="draft")
    PlatformVariant.objects.create(
        piece=piece, account=Account.objects.create(project=piece.project, platform="tiktok", handle="@t"),
        status="published", published_at=at(2, 10),
    )
    assert content_rows(api) == []


# --- Deduplication ---


def test_listing_twice_does_not_duplicate(api, schedule):
    schedule(at(2, 10))
    bell(api)
    bell(api)
    assert Notification.objects.filter(kind=OVERDUE).count() == 1


def test_a_dismissed_notification_is_not_raised_again_for_the_same_date(api, schedule):
    schedule(at(2, 10))
    [row] = content_rows(api)
    assert api.post(f"{BELL}{row['id']}/dismiss/").status_code == 200
    assert content_rows(api) == []
    assert Notification.objects.filter(kind=OVERDUE).count() == 1


def test_two_variants_of_the_same_piece_each_get_their_own(api, schedule, project):
    other = Account.objects.create(project=project, platform="tiktok", handle="@t")
    schedule(at(2, 10))
    schedule(at(2, 11), account=other)
    assert len(content_rows(api)) == 2


def test_the_database_refuses_a_duplicate_open_content_notification():
    Notification.objects.create(kind=OVERDUE, content_target_id=1, reference_date=TODAY)
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(kind=OVERDUE, content_target_id=1, reference_date=TODAY)


# --- Disappearing ---


def test_it_disappears_once_published(api, schedule):
    variant = schedule(at(2, 10))
    assert len(content_rows(api)) == 1
    variant.status = "published"
    variant.published_at = at(4, 11)
    variant.save()
    assert content_rows(api) == []


def test_it_disappears_when_the_variant_is_deleted(api, schedule):
    variant = schedule(at(2, 10))
    assert len(content_rows(api)) == 1
    variant.delete()
    assert content_rows(api) == []


def test_rescheduling_to_the_future_hides_it_and_to_another_past_day_replaces_it(api, schedule):
    variant = schedule(at(2, 10))
    assert len(content_rows(api)) == 1
    variant.scheduled_at = at(9, 10)
    variant.save()
    assert content_rows(api) == []
    variant.scheduled_at = at(1, 10)
    variant.save()
    [row] = content_rows(api)
    assert row["reference_date"] == "2026-03-01"


def test_it_disappears_once_the_piece_is_produced_or_rescheduled(api, piece):
    piece.production_date = dt.date(2026, 3, 3)
    piece.save()
    assert len(content_rows(api)) == 1
    piece.production_done = True
    piece.save()
    assert content_rows(api) == []
    piece.production_done = False
    piece.production_date = dt.date(2026, 3, 10)
    piece.save()
    assert content_rows(api) == []


# --- Ordering, counts and the other kinds ---


def test_newest_first_with_unread_count(api, schedule, piece):
    schedule(at(2, 10))
    piece.production_date = dt.date(2026, 3, 3)
    piece.save()
    results, body = bell(api)
    assert [r["id"] for r in results] == sorted((r["id"] for r in results), reverse=True)
    assert body["unread_count"] == 2
    assert api.post(f"{BELL}read-all/").json()["unread_count"] == 0


def test_content_rows_sit_next_to_the_existing_kinds(api, schedule, make_application):
    from tracker.models import notify_new_opportunities

    notify_new_opportunities(2, today=TODAY)
    schedule(at(2, 10))
    kinds = {r["kind"] for r in bell(api)[0]}
    assert kinds == {"new_opportunities", OVERDUE}


# --- The constraint ---


def test_a_content_kind_needs_a_target_id_and_no_crm_target(make_application):
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(kind=DUE_TODAY, reference_date=TODAY)
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(
            kind=DUE_TODAY, reference_date=TODAY, content_target_id=1, application=make_application()
        )


def test_an_existing_kind_still_needs_exactly_one_target(today):
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(kind=Notification.Kind.STALE_APPLICATION, reference_date=today)
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(
            kind=Notification.Kind.NEW_OPPORTUNITIES, reference_date=today, content_target_id=1
        )
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(
            kind=Notification.Kind.NEXT_ACTION_DUE, reference_date=today, content_target_id=1
        )


def test_existing_kind_values_are_unchanged():
    assert Notification.Kind.STALE_APPLICATION == "stale_application"
    assert Notification.Kind.NEXT_ACTION_DUE == "next_action_due"
    assert Notification.Kind.PROSPECT_FOLLOW_UP_DUE == "prospect_follow_up_due"
    assert Notification.Kind.NEW_OPPORTUNITIES == "new_opportunities"
    assert {DUE_TODAY.value, OVERDUE.value, PRODUCTION.value} == {
        "content_publication_due_today", "content_publication_overdue", "content_production_overdue",
    }
