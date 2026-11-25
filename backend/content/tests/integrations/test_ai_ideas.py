"""AI idea suggestions. The Anthropic client is always a fake: no real call, ever."""

import datetime as dt
import json
from decimal import Decimal
from types import SimpleNamespace

import anthropic
import httpx
import pytest
from django.utils import timezone

from content.integrations import ai
from content.models import Account, Idea, MetricSnapshot, Piece, PlatformVariant, Topic
from opportunities.models import Lease
from usage.models import ModelPrice, UsageRecord

pytestmark = pytest.mark.django_db

REPLY = {
    "ideas": [
        {"title": "Cómo automatizar facturas", "description": "Reel con el antes y después.", "topic_id": None},
        {"title": "Tres errores al cotizar", "description": "Carrusel con errores comunes.", "topic_id": None},
    ]
}


def usage(input_tokens=1000, output_tokens=200):
    return SimpleNamespace(
        input_tokens=input_tokens, output_tokens=output_tokens, cache_creation_input_tokens=0,
        cache_read_input_tokens=0, cache_creation=None, iterations=None,
    )


def message(payload=None, stop_reason="end_turn", text=None):
    body = text if text is not None else json.dumps(REPLY if payload is None else payload)
    return SimpleNamespace(
        content=[SimpleNamespace(type="text", text=body)],
        stop_reason=stop_reason,
        model="claude-haiku-5-5",
        usage=usage(),
    )


class FakeClient:
    def __init__(self, response=None, error=None):
        self.response = response if response is not None else message()
        self.error = error
        self.requests = []
        self.messages = self

    def create(self, **kwargs):
        self.requests.append(kwargs)
        if self.error:
            raise self.error
        return self.response


@pytest.fixture
def client(monkeypatch):
    fake = FakeClient()
    monkeypatch.setattr(ai, "make_client", lambda: fake)
    return fake


@pytest.fixture(autouse=True)
def priced():
    ModelPrice.objects.all().delete()
    ModelPrice.objects.create(
        model="claude-haiku-5-5", effective_from=dt.datetime(2020, 1, 1, tzinfo=dt.timezone.utc),
        input_per_mtok=Decimal("1"), output_per_mtok=Decimal("5"),
        cache_write_5m_per_mtok=Decimal("1.25"), cache_write_1h_per_mtok=Decimal("2"),
        cache_read_per_mtok=Decimal("0.1"),
    )


def url(project):
    return f"/api/content/projects/{project.id}/suggest-ideas/"


def test_it_creates_proposed_ai_ideas_and_records_usage(client, project, api):
    response = api.post(url(project), {}, format="json")
    assert response.status_code == 201, response.content
    body = response.json()
    assert [i["title"] for i in body["ideas"]] == [i["title"] for i in REPLY["ideas"]]
    ideas = Idea.objects.filter(project=project)
    assert ideas.count() == 2
    assert {i.status for i in ideas} == {Idea.Status.PROPOSED}
    assert {i.source for i in ideas} == {Idea.Source.AI}
    record = UsageRecord.objects.get()
    assert record.thread_id == f"content:{project.id}"
    assert body["budget"]["spent_today_usd"] > 0
    assert len(client.requests) == 1


def test_the_prompt_carries_history_topics_and_existing_ideas(client, project, api):
    topic = Topic.objects.create(project=project, name="Facturación")
    piece = Piece.objects.create(project=project, title="Reel de facturas", topic=topic)
    account = Account.objects.create(project=project, platform="instagram", handle="@a")
    variant = PlatformVariant.objects.create(
        piece=piece, account=account, status="published", published_at=timezone.now()
    )
    MetricSnapshot.objects.create(variant=variant, date=dt.date.today(), views=1234)
    Idea.objects.create(project=project, title="Idea ya existente")
    api.post(url(project), {}, format="json")
    prompt = client.requests[0]["messages"][0]["content"]
    assert "Facturación" in prompt
    assert "Reel de facturas" in prompt
    assert "1234" in prompt
    assert "Idea ya existente" in prompt
    assert "limited" not in prompt.lower()


def test_a_project_without_history_still_works_and_says_so(client, project, api):
    assert api.post(url(project), {}, format="json").status_code == 201
    prompt = client.requests[0]["messages"][0]["content"]
    assert "limited" in prompt.lower()


def test_count_is_honored_and_bounded(client, project, api):
    many = {"ideas": [{"title": f"Idea {n}", "description": "d", "topic_id": None} for n in range(8)]}
    client.response = message(many)
    response = api.post(url(project), {"count": 3}, format="json")
    assert len(response.json()["ideas"]) == 3
    assert api.post(url(project), {"count": 0}, format="json").status_code == 400
    assert api.post(url(project), {"count": 99}, format="json").status_code == 400


def test_a_topic_of_another_project_is_dropped(client, project, api):
    other = project.__class__.objects.create(name="Otro")
    foreign = Topic.objects.create(project=other, name="Ajeno")
    own = Topic.objects.create(project=project, name="Propio")
    client.response = message(
        {"ideas": [
            {"title": "A", "description": "", "topic_id": foreign.id},
            {"title": "B", "description": "", "topic_id": own.id},
        ]}
    )
    api.post(url(project), {}, format="json")
    assert Idea.objects.get(title="A").topic_id is None
    assert Idea.objects.get(title="B").topic_id == own.id


def test_duplicates_of_existing_ideas_are_skipped(client, project, api):
    Idea.objects.create(project=project, title="cómo automatizar facturas")
    api.post(url(project), {}, format="json")
    titles = list(Idea.objects.filter(source="ai").values_list("title", flat=True))
    assert titles == ["Tres errores al cotizar"]


@pytest.mark.parametrize("text", ["not json", '{"ideas": "x"}', '{"nope": 1}', '{"ideas": []}'])
def test_malformed_output_creates_nothing_but_is_still_billed(client, project, api, text):
    client.response = message(text=text)
    response = api.post(url(project), {}, format="json")
    assert response.status_code == 502
    assert response.json()["code"] == "invalid_response"
    assert not Idea.objects.exists()
    assert UsageRecord.objects.count() == 1


def test_a_truncated_or_refused_answer_creates_nothing(client, project, api):
    client.response = message(stop_reason="max_tokens")
    assert api.post(url(project), {}, format="json").json()["code"] == "truncated"
    client.response = message(stop_reason="refusal")
    assert api.post(url(project), {}, format="json").json()["code"] == "refused"
    assert not Idea.objects.exists()


def test_an_api_error_creates_and_records_nothing(monkeypatch, project, api):
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    fake = FakeClient(error=anthropic.APIConnectionError(request=request))
    monkeypatch.setattr(ai, "make_client", lambda: fake)
    response = api.post(url(project), {}, format="json")
    assert response.status_code == 502
    assert response.json()["code"] == "api_error"
    assert not Idea.objects.exists()
    assert not UsageRecord.objects.exists()
    assert not Lease.objects.exists()


def test_no_credentials_is_a_503(monkeypatch, project, api):
    def unconfigured():
        raise ai.IdeasUnavailable("no key")

    monkeypatch.setattr(ai, "make_client", unconfigured)
    response = api.post(url(project), {}, format="json")
    assert response.status_code == 503
    assert response.json()["code"] == "not_configured"
    assert not Lease.objects.exists()


def test_the_daily_cap_blocks_with_409_and_no_call(client, project, api, settings):
    settings.CONTENT_AI_DAILY_USD_CAP = "0.0000001"
    response = api.post(url(project), {}, format="json")
    assert response.status_code == 409
    body = response.json()
    assert body["code"] == "daily_cap_reached"
    assert body["daily_cap_usd"] == pytest.approx(1e-7)
    assert client.requests == []
    assert not Idea.objects.exists()


def test_spend_of_other_features_does_not_count(client, project, api):
    UsageRecord.objects.create(
        created_at=timezone.now(), model="claude-haiku-5-5", thread_id="opportunity:1",
        input_tokens=10_000_000, output_tokens=10_000_000,
    )
    assert api.post(url(project), {}, format="json").status_code == 201


def test_spend_of_content_counts_against_the_cap(client, project, api):
    UsageRecord.objects.create(
        created_at=timezone.now(), model="claude-haiku-5-5", thread_id="content:99",
        input_tokens=1_000_000, output_tokens=1_000_000,
    )
    assert api.post(url(project), {}, format="json").status_code == 409


def test_another_run_in_progress_is_a_409(client, project, api):
    Lease.objects.create(name=ai.LEASE_NAME, token="x", expires_at=timezone.now() + dt.timedelta(minutes=5))
    response = api.post(url(project), {}, format="json")
    assert response.status_code == 409
    assert response.json()["code"] == "in_progress"
    assert client.requests == []


def test_unknown_project_is_404(client, api):
    assert api.post("/api/content/projects/9999/suggest-ideas/", {}, format="json").status_code == 404


def test_budget_endpoint(api, settings):
    settings.CONTENT_AI_DAILY_USD_CAP = "0.50"
    UsageRecord.objects.create(
        created_at=timezone.now(), model="claude-haiku-5-5", thread_id="content:1",
        input_tokens=1_000_000, output_tokens=0,
    )
    body = api.get("/api/content/ai-budget/").json()
    assert body["model"] == settings.CONTENT_AI_MODEL
    assert body["daily_cap_usd"] == 0.5
    assert body["spent_today_usd"] == pytest.approx(1.0)
    assert body["remaining_usd"] == 0.0


def test_budget_defaults(api):
    body = api.get("/api/content/ai-budget/").json()
    assert body["daily_cap_usd"] == 0.5
    assert body["spent_today_usd"] == 0.0
    assert body["remaining_usd"] == 0.5
