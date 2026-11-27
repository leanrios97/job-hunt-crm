"""The interview chat: one turn on the assistant's runtime, with the interviewer's prompt,
tools and session, streamed as SSE."""

import json
import threading
import uuid
from decimal import Decimal

import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.checkpoint.sqlite import SqliteSaver

from assistant import errors
from assistant import service as assistant_service
from assistant.leases import InMemoryLeases
from assistant.graph import build_graph
from assistant.llm import AssistantError, ModelTurn
from assistant.service import KEEPALIVE, ChatService
from interview import chat, tools
from interview.models import ProfileProposal
from resume.models import Profile, Skill
from usage.models import UsageRecord
from usage.recording import record_calls

# Turns run their tools on worker threads, which only see committed data; serialized
# rollback restores the migration-seeded rows the flush removes.
pytestmark = pytest.mark.django_db(transaction=True, serialized_rollback=True)

CALLS = [{"model": "claude-sonnet-5-5", "kind": "message", "input_tokens": 10, "output_tokens": 5}]


def text_turn(value):
    return ModelTurn([{"type": "text", "text": value}], "end_turn", {}, CALLS)


def tool_turn(name, **arguments):
    return ModelTurn(
        [{"type": "tool_use", "id": f"t-{name}", "name": name, "input": arguments}], "tool_use", {}, CALLS
    )


class FakeModels:
    """Stands in for llm.make_call_model(client, system=, tool_defs=); scripted turns."""

    def __init__(self, *turns):
        self.turns = list(turns)
        self.built = []
        self.requests = []

    def __call__(self, system, tool_defs):
        self.built.append({"system": system, "tool_defs": tool_defs})

        def call_model(messages, on_text, allow_tools=True):
            self.requests.append(messages)
            turn = self.turns.pop(0)
            for block in turn.content:
                if block["type"] == "text":
                    on_text(block["text"])
            return turn

        return call_model


def interviewer(models, checkpointer=None, **service_kwargs):
    service_kwargs.setdefault("record_usage", record_calls)
    service = ChatService(None, leases=InMemoryLeases(ttl=60), **service_kwargs)
    return chat.Interviewer(service, checkpointer or InMemorySaver(), models)


def events_of(stream):
    return [e for e in stream if e is not KEEPALIVE]


PROPOSE_SKILL = {
    "target": "skill", "op": "create", "payload": {"name": "Go"},
    "rationale": "The user said they write Go.", "inferred": False,
}


# --- One turn ---------------------------------------------------------------


def test_a_turn_that_proposes_streams_a_proposal_and_writes_no_resume_data(session, profile):
    models = FakeModels(
        tool_turn("get_profile"),
        tool_turn("propose_profile_change", **PROPOSE_SKILL),
        text_turn("I proposed adding Go: review it in the proposals panel."),
    )
    events = events_of(interviewer(models).stream(session, "I write Go", "en"))

    proposal = ProfileProposal.objects.get()
    assert proposal.session == session and proposal.status == "pending"
    assert not Skill.objects.exists()
    assert Profile.load().full_name == ""

    kinds = [e["type"] for e in events]
    assert kinds.count("proposal") == 1
    proposal_event = next(e for e in events if e["type"] == "proposal")
    assert proposal_event["proposal"]["id"] == proposal.pk
    assert proposal_event["proposal"]["payload"] == {"name": "Go"}
    assert events[-1] == {"type": "done", "mutated": True}


def test_set_phase_streams_a_phase_event(session):
    models = FakeModels(tool_turn("set_phase", phase="education"), text_turn("On to education."))
    events = events_of(interviewer(models).stream(session, "next", "en"))
    assert {"type": "phase", "phase": "education"} in events
    session.refresh_from_db()
    assert session.phase == "education"


def test_the_model_gets_the_interview_prompt_and_only_the_interview_tools(session):
    session.phase = "skills"
    session.save()
    models = FakeModels(text_turn("Hi"))
    events_of(interviewer(models).stream(session, "hi", "es"))
    (built,) = models.built
    assert "current phase: skills" in built["system"].lower()
    assert built["tool_defs"] == tools.definitions()
    # The language hint travels in the page context of the user message.
    first_message = models.requests[0][-1]["content"][-1]["text"]
    assert "language: es" in first_message


def test_the_turn_runs_on_the_session_thread(session):
    saver = InMemorySaver()
    events_of(interviewer(FakeModels(text_turn("Hi")), saver).stream(session, "hi", "en"))
    assert saver.get_tuple({"configurable": {"thread_id": session.thread_id}}) is not None


def test_usage_is_recorded_under_the_interview_prefix(session):
    events_of(interviewer(FakeModels(text_turn("Hi"))).stream(session, "hi", "en"))
    record = UsageRecord.objects.get()
    assert record.thread_id == session.thread_id
    assert record.thread_id.startswith("interview:")


def test_interview_threads_are_not_indexed_as_assistant_conversations(session):
    from assistant.models import Conversation

    events_of(interviewer(FakeModels(text_turn("Hi"))).stream(session, "hi", "en"))
    assert not Conversation.objects.exists()


# --- Daily cap --------------------------------------------------------------


PRICED_MODEL = "test-priced-model"


@pytest.fixture
def priced(db):
    """A model priced at 1 USD per million input tokens, since long ago."""
    import datetime as dt

    from django.utils import timezone

    from usage.models import ModelPrice

    ModelPrice.objects.create(
        model=PRICED_MODEL, input_per_mtok=1, output_per_mtok=1, cache_write_5m_per_mtok=1,
        cache_write_1h_per_mtok=1, cache_read_per_mtok=1, effective_from=timezone.now() - dt.timedelta(days=30),
    )


def usage(thread_id, input_tokens, days_ago=0):
    import datetime as dt

    from django.utils import timezone

    return UsageRecord.objects.create(
        created_at=timezone.now() - dt.timedelta(days=days_ago), model=PRICED_MODEL,
        thread_id=thread_id, input_tokens=input_tokens,
    )


def test_the_cap_counts_only_todays_interview_spend(priced, settings):
    settings.INTERVIEW_AI_DAILY_USD_CAP = "0.60"
    usage(f"interview:{uuid.uuid4()}", 500_000)  # 0.50 USD today: counted
    usage(str(uuid.uuid4()), 5_000_000)  # an assistant thread: excluded
    usage(f"content:{uuid.uuid4()}", 5_000_000)  # another feature: excluded
    usage(f"interview:{uuid.uuid4()}", 5_000_000, days_ago=1)  # yesterday: excluded
    assert chat.spent_today() == Decimal("0.5")
    assert not chat.cap_reached()

    usage(f"interview:{uuid.uuid4()}", 100_000)  # reaches 0.60
    assert chat.cap_reached()


def test_a_zero_cap_disables_interviews(settings, db):
    settings.INTERVIEW_AI_DAILY_USD_CAP = "0"
    assert chat.spent_today() == 0
    assert chat.cap_reached()


@pytest.mark.parametrize("value", ["", "abc", None, "-1", "NaN"])
def test_an_invalid_cap_falls_back_to_the_default_with_a_warning(settings, caplog, value):
    settings.INTERVIEW_AI_DAILY_USD_CAP = value
    assert chat.daily_cap() == Decimal(chat.DEFAULT_DAILY_CAP)
    assert "INTERVIEW_AI_DAILY_USD_CAP" in caplog.text


def test_an_unpriced_model_is_warned_about_once(db, caplog, monkeypatch):
    monkeypatch.setattr(chat, "_price_checked", False)
    monkeypatch.setattr(chat.llm, "MODEL", "model-without-a-price")
    chat.cap_reached()
    chat.cap_reached()
    assert caplog.text.count("model-without-a-price") == 1


# --- Service wiring ---------------------------------------------------------


def test_get_interviewer_shares_the_assistant_checkpointer_and_records_usage(tmp_path, monkeypatch, settings):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    settings.ASSISTANT_DB_PATH = tmp_path / "assistant.sqlite3"
    assistant_service.reset_service()
    chat.reset_interviewer()
    try:
        built = chat.get_interviewer()
        assert chat.get_interviewer() is built
        assert isinstance(built.checkpointer, SqliteSaver)
        assert built.checkpointer is assistant_service.get_checkpointer()
        assert built.service.record_usage is record_calls
        assert built.service.index_turn is None
        assert built.service.max_user_turns == chat.MAX_USER_TURNS
    finally:
        chat.reset_interviewer()
        assistant_service.reset_service()


def test_get_interviewer_without_a_key_raises(monkeypatch):
    from assistant.llm import LLMNotConfigured

    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    chat.reset_interviewer()
    with pytest.raises(LLMNotConfigured):
        chat.get_interviewer()


# --- Endpoints --------------------------------------------------------------


def chat_url(session_id):
    return f"/api/interview/sessions/{session_id}/chat/"


def messages_url(session_id):
    return f"/api/interview/sessions/{session_id}/messages/"


def parse_sse(response):
    raw = b"".join(response.streaming_content).decode()
    events = []
    for chunk in raw.split("\n\n"):
        if not chunk.strip() or chunk.startswith(":"):
            continue
        fields = dict(line.split(": ", 1) for line in chunk.split("\n"))
        payload = json.loads(fields["data"])
        assert fields["event"] == payload["type"]
        events.append(payload)
    return events


@pytest.fixture
def use_interviewer(monkeypatch):
    def _use(built):
        monkeypatch.setattr(chat, "get_interviewer", lambda: built)
        return built

    return _use


@pytest.fixture
def under_cap(monkeypatch):
    monkeypatch.setattr(chat, "cap_reached", lambda now=None: False)


def test_chat_streams_the_turn_as_sse(api, session, profile, use_interviewer, under_cap):
    use_interviewer(interviewer(FakeModels(tool_turn("propose_profile_change", **PROPOSE_SKILL), text_turn("Done"))))
    response = api.post(chat_url(session.id), {"message": "I write Go"}, format="json")
    assert response.status_code == 200
    assert response["Content-Type"] == "text/event-stream"
    events = parse_sse(response)
    assert [e["type"] for e in events] == ["status", "proposal", "token", "done"]
    assert events[0] == {"type": "status", "tool": "propose_profile_change"}
    assert events[1]["proposal"]["status"] == "pending"
    assert not Skill.objects.exists()


class FailingModels(FakeModels):
    """Scripted turns where an exception is raised instead of answered."""

    def __call__(self, system, tool_defs):
        answer = super().__call__(system, tool_defs)

        def call_model(messages, on_text, allow_tools=True):
            if isinstance(self.turns[0], Exception):
                raise self.turns.pop(0)
            return answer(messages, on_text, allow_tools)

        return call_model


UNREACHABLE = AssistantError(errors.UNAVAILABLE, "Could not reach the model service.")


def test_chat_that_cannot_reach_the_model_is_a_503(api, session, use_interviewer, under_cap):
    use_interviewer(interviewer(FailingModels(UNREACHABLE)))
    response = api.post(chat_url(session.id), {"message": "I write Go"}, format="json", HTTP_ACCEPT="text/event-stream")
    assert response.status_code == 503
    assert json.loads(response.content) == {
        "code": errors.UNAVAILABLE, "detail": "Could not reach the model service.", "mutated": False,
    }


def test_chat_failing_after_output_stays_in_the_stream(api, session, profile, use_interviewer, under_cap):
    use_interviewer(interviewer(FailingModels(tool_turn("propose_profile_change", **PROPOSE_SKILL), UNREACHABLE)))
    response = api.post(chat_url(session.id), {"message": "I write Go"}, format="json")
    assert response.status_code == 200
    events = parse_sse(response)
    assert [e["type"] for e in events] == ["status", "proposal", "error", "done"]
    assert events[2]["code"] == errors.UNAVAILABLE


def test_chat_on_an_unknown_session_is_404(api, use_interviewer, under_cap, db):
    use_interviewer(interviewer(FakeModels()))
    assert api.post(chat_url(uuid.uuid4()), {"message": "hi"}, format="json").status_code == 404


def test_chat_over_the_daily_cap_streams_a_cap_error(api, session, use_interviewer, monkeypatch):
    models = FakeModels()
    use_interviewer(interviewer(models))
    monkeypatch.setattr(chat, "cap_reached", lambda now=None: True)
    response = api.post(chat_url(session.id), {"message": "hi"}, format="json")
    assert response.status_code == 200
    events = parse_sse(response)
    assert [e["type"] for e in events] == ["error", "done"]
    assert events[0]["code"] == errors.DAILY_CAP == "daily_cap"
    assert events[1] == {"type": "done", "mutated": False}
    assert models.built == []


def test_chat_without_an_api_key_is_a_clean_503(api, session, monkeypatch, under_cap):
    from assistant.llm import LLMNotConfigured

    def not_configured():
        raise LLMNotConfigured("Set ANTHROPIC_API_KEY.")

    monkeypatch.setattr(chat, "get_interviewer", not_configured)
    response = api.post(chat_url(session.id), {"message": "hi"}, format="json")
    assert response.status_code == 503
    assert response.data["code"] == errors.NOT_CONFIGURED


@pytest.mark.parametrize("data", [{}, {"message": ""}, {"message": "x" * 10001}])
def test_chat_rejects_invalid_bodies(api, session, use_interviewer, under_cap, data):
    use_interviewer(interviewer(FakeModels()))
    response = api.post(chat_url(session.id), data, format="json")
    assert response.status_code == 400
    assert response.data["code"] in (errors.INVALID_REQUEST, errors.TOO_LONG)


def test_chat_refuses_foreign_origins(api, session, use_interviewer, under_cap):
    use_interviewer(interviewer(FakeModels()))
    response = api.post(chat_url(session.id), {"message": "hi"}, format="json", HTTP_ORIGIN="https://evil.example")
    assert response.status_code == 403
    assert response.data["code"] == errors.FORBIDDEN


def test_chat_refuses_form_posts(api, session, use_interviewer, under_cap):
    use_interviewer(interviewer(FakeModels()))
    assert api.post(chat_url(session.id), {"message": "hi"}).status_code == 415


def test_chat_rejects_unknown_attachments(api, session, use_interviewer, under_cap):
    use_interviewer(interviewer(FakeModels()))
    response = api.post(chat_url(session.id), {"message": "hi", "attachment_ids": [999]}, format="json")
    assert response.status_code == 400
    assert response.data["code"] == errors.ATTACHMENT_INVALID


def test_messages_returns_the_transcript_without_tool_blocks(api, session, profile, tmp_path, settings,
                                                              use_interviewer, under_cap):
    settings.ASSISTANT_DB_PATH = tmp_path / "assistant.sqlite3"
    import sqlite3

    conn = sqlite3.connect(settings.ASSISTANT_DB_PATH, check_same_thread=False)
    try:
        saver = SqliteSaver(conn)
        use_interviewer(interviewer(
            FakeModels(tool_turn("get_profile"), text_turn("What is your name?")), saver
        ))
        parse_sse(api.post(chat_url(session.id), {"message": "Hello"}, format="json"))
    finally:
        conn.close()

    response = api.get(messages_url(session.id))
    assert response.status_code == 200
    assert response.data == [
        {"role": "user", "text": "Hello", "attachments": []},
        {"role": "assistant", "text": "What is your name?", "attachments": []},
    ]


def test_messages_of_a_session_without_turns_is_empty(api, session, tmp_path, settings):
    settings.ASSISTANT_DB_PATH = tmp_path / "assistant.sqlite3"
    response = api.get(messages_url(session.id))
    assert response.status_code == 200
    assert response.data == []


def test_messages_of_an_unknown_session_is_404(api, db):
    assert api.get(messages_url(uuid.uuid4())).status_code == 404


# --- Shared runtime ---------------------------------------------------------


@pytest.fixture
def built_singletons(tmp_path, monkeypatch, settings):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    settings.ASSISTANT_DB_PATH = tmp_path / "assistant.sqlite3"
    assistant_service.reset_service()
    yield
    assistant_service.reset_service()


def test_the_assistant_and_the_interviewer_share_one_set_of_turn_slots(built_singletons):
    assert chat.get_interviewer().service._slots is assistant_service.get_service()._slots
    assert chat.get_interviewer().service._slots is assistant_service.TURN_SLOTS


@pytest.mark.parametrize("holder", ["assistant", "interview"])
def test_turns_held_by_one_agent_make_the_other_busy(session, holder):
    from assistant.service import TurnRejected

    slots = threading.BoundedSemaphore(2)
    assistant = ChatService(build_graph(FakeModels(text_turn("x"))(None, None), checkpointer=InMemorySaver()),
                            leases=InMemoryLeases(ttl=60), slots=slots)
    interview = interviewer(FakeModels(text_turn("x")), slots=slots)
    slots.acquire()
    slots.acquire()
    try:
        with pytest.raises(TurnRejected) as excinfo:
            if holder == "assistant":
                interview.stream(session, "hi", "en")
            else:
                assistant.stream("t1", "hi", {"route": "/", "entity": None, "language": "en"})
        assert (excinfo.value.code, excinfo.value.status) == (errors.BUSY, 503)
    finally:
        slots.release()
        slots.release()


def test_reset_service_also_resets_the_interviewer(built_singletons, tmp_path, settings):
    first = chat.get_interviewer()
    assistant_service.reset_service()
    settings.ASSISTANT_DB_PATH = tmp_path / "other.sqlite3"
    second = chat.get_interviewer()
    assert second is not first
    assert second.checkpointer is assistant_service.get_checkpointer()
    assert second.checkpointer is not first.checkpointer


def test_a_turn_refused_by_the_cap_is_logged(api, session, use_interviewer, monkeypatch, caplog):
    use_interviewer(interviewer(FakeModels()))
    monkeypatch.setattr(chat, "spent_today", lambda now=None: Decimal("2.5"))
    monkeypatch.setattr(chat, "daily_cap", lambda: Decimal("1.00"))
    parse_sse(api.post(chat_url(session.id), {"message": "hi"}, format="json"))
    assert "daily cap" in caplog.text.lower()
    assert "2.5" in caplog.text and "1.00" in caplog.text


def test_a_finished_interview_can_still_chat(session):
    session.phase = "done"
    session.save()
    events = events_of(interviewer(FakeModels(text_turn("Anything else?"))).stream(session, "one more", "en"))
    assert {"type": "token", "text": "Anything else?"} in events
