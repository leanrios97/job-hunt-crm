import datetime

import pytest

from content.models import Account, ContentProject, Piece, PlatformVariant

pytestmark = pytest.mark.django_db

BASE = "/api/content"
UTC = datetime.timezone.utc

# Wednesday. The test-settings time zone is America/Argentina/Cordoba (UTC-3).
NOW = datetime.datetime(2026, 3, 4, 15, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def frozen_now(monkeypatch):
    monkeypatch.setattr("content.clock.now", lambda: NOW)


def at(day, hour=12):
    return datetime.datetime(2026, 3, day, hour, 0, tzinfo=UTC)


def scheduled(piece, account, when):
    return PlatformVariant.objects.create(
        piece=piece, account=account, status="scheduled", scheduled_at=when
    )


def published(piece, account, when, scheduled_at=None):
    return PlatformVariant.objects.create(
        piece=piece, account=account, status="published", published_at=when,
        scheduled_at=scheduled_at, url="https://example.com/p",
    )


def roadmap(api, **params):
    res = api.get(f"{BASE}/roadmap/", params)
    assert res.status_code == 200, res.data
    return res.data


def ids(rows):
    return [row["id"] for row in rows]


def test_defaults_to_current_week_monday_to_sunday(api):
    data = roadmap(api)
    assert data["week_start"] == "2026-03-02" and data["week_end"] == "2026-03-08"
    assert set(data) == {"week_start", "week_end", "to_produce", "drafts", "scheduled", "published"}
    assert data["to_produce"] == [] and data["drafts"] == []
    assert data["scheduled"] == [] and data["published"] == []


def test_week_param_accepts_any_day_of_the_week(api):
    data = roadmap(api, week="2026-03-08")  # Sunday
    assert data["week_start"] == "2026-03-02" and data["week_end"] == "2026-03-08"
    data = roadmap(api, week="2026-03-09")  # next Monday
    assert data["week_start"] == "2026-03-09"


def test_invalid_week_is_400(api):
    assert api.get(f"{BASE}/roadmap/", {"week": "nope"}).status_code == 400


@pytest.mark.parametrize("week", ["9999-12-31", "9999-12-27"])
def test_out_of_range_week_is_400(api, week):
    res = api.get(f"{BASE}/roadmap/", {"week": week})
    assert res.status_code == 400
    assert "week" in res.data


def test_earliest_and_latest_complete_weeks_are_accepted(api):
    assert roadmap(api, week="0001-01-01")["week_start"] == "0001-01-01"
    assert roadmap(api, week="9999-12-26")["week_end"] == "9999-12-26"


# --- to_produce ---


def test_to_produce_lists_pending_pieces_in_week_overdue_and_undated(api, project):
    late = Piece.objects.create(project=project, title="Late", production_date="2026-02-20")
    inside = Piece.objects.create(project=project, title="In", production_date="2026-03-05")
    undated = Piece.objects.create(project=project, title="Unplanned")
    Piece.objects.create(project=project, title="Done", production_date="2026-03-05",
                         production_done=True)
    Piece.objects.create(project=project, title="Done late", production_date="2026-02-20",
                         production_done=True)
    Piece.objects.create(project=project, title="Done undated", production_done=True)
    Piece.objects.create(project=project, title="Next week", production_date="2026-03-09")

    rows = roadmap(api)["to_produce"]
    # Dated pieces first, oldest first; undated ones last.
    assert ids(rows) == [late.id, inside.id, undated.id]
    row = rows[1]
    assert row["kind"] == "piece" and row["title"] == "In"
    assert row["project"] == project.id and row["project_name"] == project.name
    assert row["production_date"] == "2026-03-05" and row["format"] == "reel"
    assert [r["overdue"] for r in rows] == [True, False, False]
    assert rows[2]["production_date"] is None


def test_piece_due_today_is_not_overdue(api, project):
    Piece.objects.create(project=project, title="Today", production_date="2026-03-04")
    [row] = roadmap(api)["to_produce"]
    assert row["overdue"] is False


def test_overdue_and_undated_pieces_show_in_any_week(api, project):
    late = Piece.objects.create(project=project, title="Late", production_date="2026-02-20")
    undated = Piece.objects.create(project=project, title="Unplanned")
    Piece.objects.create(project=project, title="This week", production_date="2026-03-05")
    assert ids(roadmap(api, week="2026-04-01")["to_produce"]) == [late.id, undated.id]


# --- drafts ---


def test_drafts_list_every_draft_variant_regardless_of_week(api, project, account):
    first = PlatformVariant.objects.create(
        piece=Piece.objects.create(project=project, title="P1"), account=account
    )
    # A draft keeps an old schedule after being moved back: still a draft, never overdue.
    second = PlatformVariant.objects.create(
        piece=Piece.objects.create(project=project, title="P2"), account=account,
        scheduled_at=datetime.datetime(2025, 1, 1, tzinfo=UTC),
    )
    scheduled(Piece.objects.create(project=project, title="P3"), account, at(6))

    assert ids(roadmap(api)["drafts"]) == [first.id, second.id]
    assert ids(roadmap(api, week="2026-04-01")["drafts"]) == [first.id, second.id]
    row = roadmap(api)["drafts"][0]
    assert row["kind"] == "variant" and row["status"] == "draft"
    assert row["piece_title"] == "P1" and row["overdue"] is False
    assert row["platform"] == "instagram" and row["handle"] == "@auto"
    assert roadmap(api)["drafts"][1]["overdue"] is False


# --- scheduled ---


def test_scheduled_lists_variants_in_week_and_overdue_ones(api, project, piece, account):
    inside = scheduled(piece, account, at(6))
    scheduled(Piece.objects.create(project=project, title="P2"), account, at(10))  # next week
    PlatformVariant.objects.create(
        piece=Piece.objects.create(project=project, title="P3"), account=account
    )  # draft
    tiktok = Account.objects.create(project=project, platform="tiktok", handle="@t")
    very_late = scheduled(
        Piece.objects.create(project=project, title="P4"), tiktok,
        datetime.datetime(2025, 1, 1, tzinfo=UTC),
    )
    earlier_this_week = scheduled(Piece.objects.create(project=project, title="P5"), account, at(2))

    rows = roadmap(api)["scheduled"]
    assert ids(rows) == [very_late.id, earlier_this_week.id, inside.id]
    assert [r["overdue"] for r in rows] == [True, True, False]
    row = rows[2]
    assert row["kind"] == "variant" and row["status"] == "scheduled"
    assert row["piece"] == piece.id and row["piece_title"] == piece.title
    assert row["project"] == piece.project_id and row["project_name"] == piece.project.name
    assert row["platform"] == "instagram" and row["handle"] == "@auto"
    assert row["scheduled_at"] == at(6).isoformat() and row["published_at"] is None


def test_overdue_scheduled_ignores_selected_week_and_uses_real_now(api, project, account):
    late = scheduled(Piece.objects.create(project=project, title="Old"), account, at(1))
    rows = roadmap(api, week="2026-04-01")["scheduled"]
    assert [(r["id"], r["overdue"]) for r in rows] == [(late.id, True)]


def test_week_boundaries_use_local_time_zone(api, piece, account):
    # 2026-03-09 02:00 UTC is still Sunday 2026-03-08 23:00 in Cordoba -> this week.
    inside = scheduled(piece, account, datetime.datetime(2026, 3, 9, 2, 0, tzinfo=UTC))
    p2 = Piece.objects.create(project=piece.project, title="P2")
    # 2026-03-09 04:00 UTC is Monday 01:00 local -> next week.
    scheduled(p2, account, datetime.datetime(2026, 3, 9, 4, 0, tzinfo=UTC))
    assert ids(roadmap(api)["scheduled"]) == [inside.id]


# --- published ---


def test_published_lists_variants_published_in_week_ordered(api, project, account):
    p1 = Piece.objects.create(project=project, title="P1")
    p2 = Piece.objects.create(project=project, title="P2")
    p3 = Piece.objects.create(project=project, title="P3")
    p4 = Piece.objects.create(project=project, title="P4")
    later = published(p1, account, at(5))
    earlier = published(p2, account, at(3), scheduled_at=at(2))
    published(p3, account, at(9, 4))  # Monday 01:00 local -> next week
    scheduled(p4, account, at(6))  # scheduled, not published
    rows = roadmap(api)["published"]
    assert ids(rows) == [earlier.id, later.id]
    row = rows[1]
    assert row["kind"] == "variant" and row["piece_title"] == "P1"
    assert row["status"] == "published" and row["overdue"] is False
    assert row["platform"] == "instagram" and row["handle"] == "@auto"
    assert row["scheduled_at"] is None
    assert row["published_at"] == at(5).isoformat()
    assert rows[0]["scheduled_at"] == at(2).isoformat()


def test_published_defaults_to_empty_and_follows_week_param(api, piece, account):
    v = published(piece, account, at(10))
    assert roadmap(api)["published"] == []
    assert ids(roadmap(api, week="2026-03-11")["published"]) == [v.id]


# --- filters ---


def test_cross_project_overview_and_project_filter(api, project):
    other = ContentProject.objects.create(name="Other")
    a = Piece.objects.create(project=project, title="A", production_date="2026-03-05")
    b = Piece.objects.create(project=other, title="B", production_date="2026-03-06")
    all_rows = roadmap(api)["to_produce"]
    assert {r["id"] for r in all_rows} == {a.id, b.id}
    assert {r["project_name"] for r in all_rows} == {project.name, "Other"}
    assert ids(roadmap(api, project=other.id)["to_produce"]) == [b.id]


def test_project_filter_applies_to_every_bucket(api, project, account):
    other = ContentProject.objects.create(name="Other")
    other_account = Account.objects.create(project=other, platform="tiktok", handle="@o")

    def piece_of(owner, title, **extra):
        return Piece.objects.create(project=owner, title=title, production_done=True, **extra)

    Piece.objects.create(project=project, title="A", production_date="2026-01-01")
    b = Piece.objects.create(project=other, title="B", production_date="2026-01-01")
    PlatformVariant.objects.create(piece=piece_of(project, "C"), account=account)
    d = PlatformVariant.objects.create(piece=piece_of(other, "D"), account=other_account)
    scheduled(piece_of(project, "E"), account, at(1))
    f = scheduled(piece_of(other, "F"), other_account, at(1))
    published(piece_of(project, "G"), account, at(3))
    g = published(piece_of(other, "H"), other_account, at(3))

    everything = roadmap(api)
    assert [len(everything[k]) for k in ("to_produce", "drafts", "scheduled", "published")] == [2, 2, 2, 2]
    only = roadmap(api, project=other.id)
    assert ids(only["to_produce"]) == [b.id]
    assert ids(only["drafts"]) == [d.id]
    assert ids(only["scheduled"]) == [f.id]
    assert ids(only["published"]) == [g.id]


def test_invalid_project_param_is_400(api):
    assert api.get(f"{BASE}/roadmap/", {"project": "x"}).status_code == 400
