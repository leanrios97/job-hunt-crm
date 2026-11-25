"""Assistant tools of the content module. The Anthropic client is always a fake."""

import datetime as dt
import json

import pytest

from assistant import tools
from content.integrations import ai
from content.models import (
    Account,
    ContentProject,
    Idea,
    MetricSnapshot,
    Piece,
    PlatformVariant,
    Topic,
)

pytestmark = pytest.mark.django_db

CONTENT_TOOLS = {
    "list_content_projects", "get_content_project", "create_content_project",
    "update_content_project", "delete_content_project",
    "list_content_accounts", "create_content_account", "update_content_account",
    "delete_content_account",
    "list_content_topics", "create_content_topic", "update_content_topic",
    "delete_content_topic",
    "list_content_ideas", "create_content_idea", "update_content_idea", "delete_content_idea",
    "list_content_pieces", "get_content_piece", "create_content_piece", "update_content_piece",
    "delete_content_piece",
    "list_content_publications", "create_content_publication", "update_content_publication",
    "delete_content_publication",
    "list_content_metrics", "create_content_metric", "update_content_metric",
    "delete_content_metric",
    "get_content_roadmap", "get_content_topic_summary", "suggest_content_ideas",
}
READ_ONLY = {n for n in CONTENT_TOOLS if n.startswith(("list_", "get_"))}


def call(tool_name, /, **arguments):
    outcome = tools.run_tool(tool_name, arguments)
    return outcome, json.loads(outcome.content)


def ok(tool_name, /, **arguments):
    outcome, data = call(tool_name, **arguments)
    assert not outcome.is_error, data
    return data


def error(tool_name, /, **arguments):
    outcome, data = call(tool_name, **arguments)
    assert outcome.is_error, data
    assert not outcome.mutated
    return data


# --- Registry ---


def test_every_content_tool_is_registered_with_the_right_write_flag():
    assert CONTENT_TOOLS <= set(tools.TOOLS)
    for name in CONTENT_TOOLS:
        assert tools.TOOLS[name].writes == (name not in READ_ONLY), name


def test_definitions_stay_sorted_and_closed():
    names = [d["name"] for d in tools.definitions()]
    assert names == sorted(names) and len(names) == len(set(names))
    for definition in tools.definitions():
        if definition["name"] in CONTENT_TOOLS:
            assert definition["input_schema"]["additionalProperties"] is False


def test_the_existing_tools_are_still_there():
    assert {"create_company", "search_applications", "prospect_transition"} <= set(tools.TOOLS)


# --- Projects, accounts, topics ---


def test_project_crud(project):
    created = ok("create_content_project", name="Fitness", description="Entrenamiento")
    assert ContentProject.objects.get(pk=created["id"]).name == "Fitness"
    ok("update_content_project", id=created["id"], description="Nuevo")
    assert ContentProject.objects.get(pk=created["id"]).description == "Nuevo"
    listed = ok("list_content_projects")
    assert listed["count"] == 2
    assert {r["name"] for r in listed["results"]} == {"Fitness", project.name}


def test_get_project_carries_its_children(project, account):
    Topic.objects.create(project=project, name="n8n")
    data = ok("get_content_project", id=project.id)
    assert data["name"] == project.name
    assert [a["handle"] for a in data["accounts"]] == ["@auto"]
    assert [t["name"] for t in data["topics"]] == ["n8n"]
    assert data["counts"] == {"topics": 1, "ideas": 0, "pieces": 0, "accounts": 1}


def test_account_and_topic_crud(project):
    account = ok("create_content_account", project_id=project.id, platform="tiktok", handle="@x")
    assert Account.objects.get(pk=account["id"]).platform == "tiktok"
    ok("update_content_account", id=account["id"], handle="@y")
    assert [a["handle"] for a in ok("list_content_accounts", project_id=project.id)["results"]] == ["@y"]
    topic = ok("create_content_topic", project_id=project.id, name="IA")
    ok("update_content_topic", id=topic["id"], description="Inteligencia artificial")
    assert ok("list_content_topics", project_id=project.id)["results"][0]["description"].startswith("Inteli")


def test_validation_errors_reach_the_model_and_write_nothing(project):
    ok("create_content_topic", project_id=project.id, name="IA")
    data = error("create_content_topic", project_id=project.id, name="IA")
    assert "non_field_errors" in data["error"] or "name" in data["error"]
    assert Topic.objects.count() == 1
    assert "not found" in error("get_content_project", id=999)["error"]
    assert "platform" in error("create_content_account", project_id=project.id, platform="myspace", handle="@a")["error"]


# --- Ideas and pieces ---


def test_idea_crud_and_cross_project_topic_is_refused(project):
    other = ContentProject.objects.create(name="Otro")
    foreign = Topic.objects.create(project=other, name="Ajeno")
    idea = ok("create_content_idea", project_id=project.id, title="Idea 1", description="d")
    assert Idea.objects.get(pk=idea["id"]).source == "manual"
    ok("update_content_idea", id=idea["id"], status="accepted")
    assert ok("list_content_ideas", project_id=project.id, status="accepted")["count"] == 1
    assert ok("list_content_ideas", project_id=project.id, status="discarded")["count"] == 0
    assert "topic" in error("update_content_idea", id=idea["id"], topic_id=foreign.id)["error"]
    assert "status" in error("update_content_idea", id=idea["id"], status="converted")["error"]


def test_piece_crud_with_filters(project):
    topic = Topic.objects.create(project=project, name="n8n")
    piece = ok(
        "create_content_piece", project_id=project.id, title="Reel de n8n", format="reel",
        topic_id=topic.id, production_date="2026-11-10",
    )
    ok("update_content_piece", id=piece["id"], production_done=True)
    assert Piece.objects.get(pk=piece["id"]).production_done is True
    assert ok("list_content_pieces", project_id=project.id, production_done=True)["count"] == 1
    assert ok("list_content_pieces", project_id=project.id, text="n8n")["count"] == 1
    assert ok("list_content_pieces", project_id=project.id, text="zzz")["count"] == 0
    assert "format" in error("create_content_piece", project_id=project.id, title="x", format="podcast")["error"]


def test_get_piece_includes_variants_and_latest_metrics(project, account, piece):
    variant = PlatformVariant.objects.create(
        piece=piece, account=account, status="published",
        published_at=dt.datetime(2026, 10, 1, tzinfo=dt.timezone.utc),
    )
    MetricSnapshot.objects.create(variant=variant, date=dt.date(2026, 10, 2), views=40)
    MetricSnapshot.objects.create(variant=variant, date=dt.date(2026, 10, 5), views=90)
    data = ok("get_content_piece", id=piece.id)
    assert data["title"] == piece.title
    [v] = data["variants"]
    assert v["handle"] == "@auto" and v["platform"] == "instagram"
    assert v["latest_metrics"]["views"] == 90


# --- Publications (atomic) and metrics ---


def test_publication_with_a_new_piece_and_metrics_is_atomic(project, account):
    data = ok(
        "create_content_publication", project_id=project.id, account_id=account.id,
        piece_title="Reel viejo", piece_format="reel", status="published",
        published_at="2026-10-01T12:00:00Z", url="https://instagram.com/p/a",
        metrics={"views": 120, "likes": 12},
    )
    assert data["piece"]["title"] == "Reel viejo"
    assert data["variant"]["status"] == "published"
    assert data["metrics"]["views"] == 120
    assert MetricSnapshot.objects.get().date == dt.date(2026, 10, 1)


def test_publication_for_an_existing_piece(project, account, piece):
    data = ok(
        "create_content_publication", project_id=project.id, account_id=account.id,
        piece_id=piece.id, status="scheduled", scheduled_at="2026-12-01T15:00:00Z",
    )
    assert data["variant"]["piece"] == piece.id
    assert Piece.objects.count() == 1


def test_an_invalid_publication_creates_nothing(project, account):
    before = (Piece.objects.count(), PlatformVariant.objects.count(), MetricSnapshot.objects.count())
    data = error(
        "create_content_publication", project_id=project.id, account_id=account.id,
        piece_title="Sin fecha", status="published",
    )
    assert "published_at" in str(data["error"])
    data = error(
        "create_content_publication", project_id=project.id, account_id=account.id,
        status="draft", piece_title="Borrador", metrics={"views": 1},
    )
    assert "metrics" in str(data["error"])
    assert (Piece.objects.count(), PlatformVariant.objects.count(), MetricSnapshot.objects.count()) == before


def test_a_publication_needs_exactly_one_piece_source(project, account, piece):
    assert "piece" in error(
        "create_content_publication", project_id=project.id, account_id=account.id, status="draft"
    )["error"]
    assert "piece" in error(
        "create_content_publication", project_id=project.id, account_id=account.id, status="draft",
        piece_id=piece.id, piece_title="Y",
    )["error"]


def test_publication_update_list_and_metrics_crud(project, account, piece):
    variant = ok(
        "create_content_publication", project_id=project.id, account_id=account.id,
        piece_id=piece.id, status="draft",
    )["variant"]
    updated = ok(
        "update_content_publication", id=variant["id"], status="published",
        published_at="2026-10-03T10:00:00Z",
    )
    assert updated["status"] == "published"
    assert ok("list_content_publications", piece_id=piece.id, status="published")["count"] == 1
    metric = ok("create_content_metric", variant_id=variant["id"], date="2026-10-04", views=10)
    ok("update_content_metric", id=metric["id"], views=25, likes=3)
    [row] = ok("list_content_metrics", variant_id=variant["id"])["results"]
    assert (row["views"], row["likes"]) == (25, 3)
    assert error("create_content_metric", variant_id=variant["id"], date="2026-10-04")["error"]
    assert "scheduled_at" in str(error("update_content_publication", id=variant["id"], status="scheduled")["error"])


# --- Reports ---


def test_roadmap_and_topic_summary(project, account, piece, monkeypatch):
    monkeypatch.setattr("content.clock.now", lambda: dt.datetime(2026, 3, 4, 15, 0, tzinfo=dt.timezone.utc))
    piece.production_date = dt.date(2026, 3, 5)
    piece.save()
    late = Piece.objects.create(project=project, title="Late", production_date=dt.date(2026, 2, 1))
    roadmap = ok("get_content_roadmap", project_id=project.id)
    assert set(roadmap) == {"week_start", "week_end", "to_produce", "drafts", "scheduled", "published"}
    assert [(p["title"], p["overdue"]) for p in roadmap["to_produce"]] == [("Late", True), (piece.title, False)]
    # Another week keeps what is overdue but not this week's work.
    assert [p["id"] for p in ok("get_content_roadmap", week="2026-03-16")["to_produce"]] == [late.id]
    assert "week" in error("get_content_roadmap", week="nope")["error"]
    assert "week" in error("get_content_roadmap", week="9999-12-31")["error"]
    summary = ok("get_content_topic_summary", project_id=project.id)
    assert summary[0]["pieces_count"] == 2


# --- Deletes need an explicit confirmation ---


def test_delete_without_confirmation_is_refused_and_deletes_nothing(project):
    data = error("delete_content_project", id=project.id, confirm=False)
    assert "confirm" in data["error"].lower()
    assert ContentProject.objects.filter(pk=project.id).exists()
    assert "confirm" in error("delete_content_project", id=project.id)["error"]


def test_confirmed_delete_removes_the_record_and_reports_the_cascade(project, account, piece):
    PlatformVariant.objects.create(piece=piece, account=account)
    outcome, data = call("delete_content_project", id=project.id, confirm=True)
    assert not outcome.is_error and outcome.mutated
    assert data["deleted"] is True and data["id"] == project.id
    assert data["also_deleted"]["pieces"] == 1
    assert not ContentProject.objects.exists() and not PlatformVariant.objects.exists()


@pytest.mark.parametrize(
    "tool, make",
    [
        ("delete_content_account", lambda p, a, pc: a),
        ("delete_content_piece", lambda p, a, pc: pc),
        ("delete_content_topic", lambda p, a, pc: Topic.objects.create(project=p, name="t")),
        ("delete_content_idea", lambda p, a, pc: Idea.objects.create(project=p, title="i")),
    ],
)
def test_other_deletes(project, account, piece, tool, make):
    obj = make(project, account, piece)
    assert ok(tool, id=obj.pk, confirm=True)["deleted"] is True
    assert not type(obj).objects.filter(pk=obj.pk).exists()


def test_deleting_a_missing_record_is_an_error():
    assert "not found" in error("delete_content_idea", id=9, confirm=True)["error"]


# --- AI suggestions respect the cap ---


def test_suggest_ideas_tool_uses_the_same_cap_and_creates_nothing_when_blocked(project, settings, monkeypatch):
    settings.CONTENT_AI_DAILY_USD_CAP = "0.0000001"
    monkeypatch.setattr(ai, "make_client", lambda: pytest.fail("the model must not be called"))
    data = error("suggest_content_ideas", project_id=project.id)
    assert "cap" in data["error"].lower()
    assert not Idea.objects.exists()


def test_suggest_ideas_tool_creates_ideas_with_a_fake_client(project, monkeypatch):
    from types import SimpleNamespace

    reply = {"ideas": [{"title": "Idea IA", "description": "d", "topic_id": None}]}
    message = SimpleNamespace(
        content=[SimpleNamespace(type="text", text=json.dumps(reply))],
        stop_reason="end_turn", model="claude-haiku-5-5",
        usage=SimpleNamespace(
            input_tokens=10, output_tokens=10, cache_creation_input_tokens=0,
            cache_read_input_tokens=0, cache_creation=None, iterations=None,
        ),
    )
    fake = SimpleNamespace(messages=SimpleNamespace(create=lambda **kwargs: message))
    monkeypatch.setattr(ai, "make_client", lambda: fake)
    data = ok("suggest_content_ideas", project_id=project.id, count=1)
    assert [i["title"] for i in data["ideas"]] == ["Idea IA"]
    assert Idea.objects.get().source == "ai"
