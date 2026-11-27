"""POST /api/assistant/chat/: validation, configuration errors and the SSE stream."""

import json
import time
import uuid

import pytest
from langgraph.checkpoint.memory import InMemorySaver

from assistant import errors, llm, views
from assistant import service as service_module
from assistant.graph import build_graph
from assistant.llm import ModelTurn
from assistant.service import KEEPALIVE, ChatService, TurnRejected
from tracker.models import Company

# Every started turn also writes its Conversation row.
pytestmark = pytest.mark.django_db

URL = "/api/assistant/chat/"


def body(**overrides):
    data = {
        "thread_id": str(uuid.uuid4()),
        "message": "Hello",
        "context": {"route": "/", "entity": None, "language": "en"},
    }
    data.update(overrides)
    return data


def post(api, data, **extra):
    return api.post(URL, data, format="json", **extra)


def parse_sse(response):
    raw = b"".join(response.streaming_content).decode()
    events = []
    for chunk in raw.split("\n\n"):
        if not chunk.strip():
            continue
        fields = dict(line.split(": ", 1) for line in chunk.split("\n"))
        payload = json.loads(fields["data"])
        assert fields["event"] == payload["type"]
        events.append(payload)
    return events


def scripted_service(*turns):
    turns = list(turns)

    def call_model(messages, on_text, allow_tools=True):
        turn = turns.pop(0)
        for block in turn.content:
            if block["type"] == "text":
                on_text(block["text"])
        return turn

    return ChatService(build_graph(call_model, checkpointer=InMemorySaver()))


@pytest.fixture
def use_service(monkeypatch):
    def _use(chat_service):
        monkeypatch.setattr(views, "get_service", lambda: chat_service)

    return _use


def test_too_long_message_has_its_own_code(api, use_service):
    use_service(scripted_service())
    response = post(api, body(message="x" * (views.MAX_MESSAGE_LENGTH + 1)))
    assert response.status_code == 400
    assert response.json()["code"] == errors.TOO_LONG


@pytest.mark.parametrize(
    "data",
    [
        body(thread_id="not-a-uuid"),
        body(message=""),
        body(context={"route": "/", "entity": {"type": "spaceship", "id": 1}, "language": "en"}),
        body(context={"route": "/", "entity": None, "language": "fr"}),
    ],
)
def test_invalid_body(api, data, use_service):
    use_service(scripted_service())
    response = post(api, data)
    assert response.status_code == 400
    assert response.json()["code"] == errors.INVALID_REQUEST


def test_missing_api_key_is_a_clean_503(api, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    service_module.reset_service()
    response = post(api, body())
    assert response.status_code == 503
    assert response.json()["code"] == "not_configured"


def test_streams_server_sent_events(api, use_service):
    use_service(scripted_service(ModelTurn([{"type": "text", "text": "Hi there"}], "end_turn")))
    response = post(api, body())
    assert response.status_code == 200
    assert response["Content-Type"] == "text/event-stream"
    assert response["Cache-Control"] == "no-cache"
    assert response["X-Accel-Buffering"] == "no"
    assert parse_sse(response) == [
        {"type": "token", "text": "Hi there"},
        {"type": "done", "mutated": False},
    ]


BROWSER_ACCEPT = "text/event-stream"


def test_streams_when_the_client_accepts_only_event_streams(api, use_service):
    # The browser hook sends Accept: text/event-stream; content negotiation must not 406.
    use_service(scripted_service(ModelTurn([{"type": "text", "text": "Hi"}], "end_turn")))
    response = post(api, body(), HTTP_ACCEPT=BROWSER_ACCEPT)
    assert response.status_code == 200
    assert parse_sse(response)[-1] == {"type": "done", "mutated": False}


def test_errors_stay_json_when_the_client_accepts_only_event_streams(api, use_service):
    use_service(scripted_service())
    response = post(api, body(), HTTP_ACCEPT=BROWSER_ACCEPT, HTTP_ORIGIN="https://evil.example")
    assert response.status_code == 403
    assert json.loads(response.content)["code"] == errors.FORBIDDEN


def test_get_is_not_allowed(api):
    assert api.get(URL).status_code == 405


# transaction=True: LangGraph runs the tools node on a worker thread, which only sees
# committed rows. serialized_rollback=True: the teardown flush then skips post_migrate,
# so it does not recreate content types that would clash with the snapshot restored by
# the migration tests.
@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_write_through_the_real_tools(api, use_service):
    use_service(
        scripted_service(
            ModelTurn(
                [{"type": "tool_use", "id": "a", "name": "create_company", "input": {"name": "Initech"}}],
                "tool_use",
            ),
            ModelTurn([{"type": "text", "text": "Created Initech."}], "end_turn"),
        )
    )
    events = parse_sse(post(api, body(message="Add the company Initech")))
    assert events == [
        {"type": "status", "tool": "create_company"},
        {"type": "token", "text": "Created Initech."},
        {"type": "done", "mutated": True},
    ]
    assert Company.objects.filter(name="Initech").exists()


# --- CSRF -------------------------------------------------------------------


def test_form_posts_are_refused(api, use_service):
    use_service(scripted_service())
    response = api.post(URL, {"thread_id": str(uuid.uuid4()), "message": "hi"})  # multipart
    assert response.status_code == 415
    response = api.post(URL, "thread_id=x&message=hi", content_type="application/x-www-form-urlencoded")
    assert response.status_code == 415


def test_foreign_origin_is_refused(api, use_service):
    use_service(scripted_service(ModelTurn([{"type": "text", "text": "x"}], "end_turn")))
    response = post(api, body(), HTTP_ORIGIN="https://evil.example")
    assert response.status_code == 403
    assert response.json()["code"] == errors.FORBIDDEN


@pytest.mark.parametrize("origin", ["http://localhost:5173", "http://localhost:8080", "http://testserver"])
def test_allowed_origins(api, use_service, origin):
    use_service(scripted_service(ModelTurn([{"type": "text", "text": "x"}], "end_turn")))
    response = post(api, body(), HTTP_ORIGIN=origin)
    assert response.status_code == 200
    parse_sse(response)


# --- Limits -----------------------------------------------------------------


def test_requests_are_throttled(api, use_service, monkeypatch):
    monkeypatch.setattr(views.ChatThrottle, "rate", "2/min", raising=False)
    turns = [ModelTurn([{"type": "text", "text": "x"}], "end_turn") for _ in range(2)]
    use_service(scripted_service(*turns))
    for _ in range(2):
        parse_sse(post(api, body()))
    response = post(api, body())
    assert response.status_code == 429
    assert response.json()["code"] == errors.RATE_LIMITED


@pytest.mark.parametrize("status", [409, 503])
def test_busy_turns_are_rejected(api, monkeypatch, status):
    class Busy:
        def stream(self, *args):
            raise TurnRejected(errors.BUSY, status, "busy")

    monkeypatch.setattr(views, "get_service", lambda: Busy())
    response = post(api, body())
    assert response.status_code == status
    assert response.json()["code"] == errors.BUSY


# --- Turns that fail before any output --------------------------------------


def stream_of(*events):
    """A service whose turn yields exactly these events."""
    return type("S", (), {"stream": lambda self, *a: iter(events)})()


def error_event(code):
    return {"type": "error", "code": code, "message": "diagnostic"}


@pytest.mark.parametrize(
    ("code", "status"),
    [
        (errors.UNAVAILABLE, 503),
        (errors.OVERLOADED, 503),
        (errors.AUTH, 503),
        (errors.RATE_LIMITED, 429),
        (errors.API_ERROR, 502),
        (errors.TIMEOUT, 504),
        (errors.INTERNAL, 500),
    ],
)
def test_an_upstream_failure_before_any_output_gets_its_http_status(api, monkeypatch, code, status):
    monkeypatch.setattr(views, "get_service", lambda: stream_of(error_event(code), {"type": "done", "mutated": False}))
    response = post(api, body(), HTTP_ACCEPT=BROWSER_ACCEPT)
    assert response.status_code == status
    # Same code as the SSE error event, so the UI shows the same translated message.
    assert json.loads(response.content) == {"code": code, "detail": "diagnostic", "mutated": False}


def test_a_failed_turn_tells_whether_it_wrote(api, monkeypatch):
    monkeypatch.setattr(
        views, "get_service", lambda: stream_of(error_event(errors.UNAVAILABLE), {"type": "done", "mutated": True})
    )
    response = post(api, body())
    assert response.status_code == 503
    assert response.json()["mutated"] is True


def test_a_real_connection_failure_is_a_503(api, use_service):
    def call_model(messages, on_text, allow_tools=True):
        raise llm.AssistantError(errors.UNAVAILABLE, "Could not reach the model service.")

    use_service(ChatService(build_graph(call_model, checkpointer=InMemorySaver())))
    response = post(api, body())
    assert response.status_code == 503
    assert response.json() == {
        "code": errors.UNAVAILABLE, "detail": "Could not reach the model service.", "mutated": False,
    }


def test_an_error_that_is_not_a_failure_stays_in_the_stream(api, monkeypatch):
    # The turn worked but the conversation is full: the UI handles it as an event.
    events = (error_event(errors.THREAD_TOO_LONG), {"type": "done", "mutated": False})
    monkeypatch.setattr(views, "get_service", lambda: stream_of(*events))
    response = post(api, body())
    assert response.status_code == 200
    assert parse_sse(response) == list(events)


def test_a_failure_after_output_stays_in_the_stream(api, monkeypatch):
    # The 200 is already on the wire once something was streamed.
    events = ({"type": "status", "tool": "list_companies"}, error_event(errors.UNAVAILABLE), {"type": "done", "mutated": False})
    monkeypatch.setattr(views, "get_service", lambda: stream_of(*events))
    response = post(api, body())
    assert response.status_code == 200
    assert parse_sse(response) == list(events)


def test_keepalives_inside_the_peek_window_do_not_commit_to_the_stream(api, monkeypatch):
    # The SDK may still be retrying: a failure that comes a few keepalives later is a 503.
    events = (KEEPALIVE, KEEPALIVE, error_event(errors.UNAVAILABLE), {"type": "done", "mutated": False})
    monkeypatch.setattr(views, "get_service", lambda: stream_of(*events))
    assert post(api, body()).status_code == 503


def test_a_keepalive_after_the_peek_window_commits_to_the_stream(api, monkeypatch):
    # The model is still thinking: the stream starts with the keepalive.
    monkeypatch.setattr(views, "PEEK_SECONDS", 0)
    events = (KEEPALIVE, error_event(errors.UNAVAILABLE), {"type": "done", "mutated": False})
    monkeypatch.setattr(views, "get_service", lambda: stream_of(*events))
    response = post(api, body())
    assert response.status_code == 200
    raw = b"".join(response.streaming_content).decode()
    assert raw.startswith(": keepalive\n\n")
    assert '"code": "unavailable"' in raw


def test_a_keepalive_between_a_failure_and_done_keeps_the_error_status(api, monkeypatch):
    monkeypatch.setattr(views, "PEEK_SECONDS", 0)
    events = (error_event(errors.UNAVAILABLE), KEEPALIVE, {"type": "done", "mutated": True})
    monkeypatch.setattr(views, "get_service", lambda: stream_of(*events))
    response = post(api, body())
    assert response.status_code == 503
    assert response.json() == {"code": errors.UNAVAILABLE, "detail": "diagnostic", "mutated": True}


class ClosableStream:
    """A turn's events with a close() that records it, like TurnStream."""

    def __init__(self, events):
        self._events = iter(events)
        self.closed = False

    def __iter__(self):
        return self

    def __next__(self):
        event = next(self._events)
        if isinstance(event, Exception):
            raise event
        return event

    def close(self):
        self.closed = True


def serve(monkeypatch, stream):
    monkeypatch.setattr(views, "get_service", lambda: type("S", (), {"stream": lambda self, *a: stream})())


def test_a_turn_whose_events_break_while_peeking_is_closed(api, monkeypatch):
    stream = ClosableStream([RuntimeError("queue broke")])
    serve(monkeypatch, stream)
    api.raise_request_exception = False
    assert post(api, body()).status_code == 500
    assert stream.closed


def test_closing_a_streamed_response_closes_the_turn_after_the_peek(api, monkeypatch):
    stream = ClosableStream([{"type": "token", "text": "Hi"}, {"type": "done", "mutated": False}])
    serve(monkeypatch, stream)
    response = post(api, body())
    assert response.status_code == 200
    response.close()
    assert stream.closed


def slow_failure(seconds):
    def call_model(messages, on_text, allow_tools=True):
        time.sleep(seconds)  # the SDK retrying a connection that never opens
        raise llm.AssistantError(errors.UNAVAILABLE, "Could not reach the model service.")

    return call_model


def test_a_failure_slower_than_a_keepalive_is_still_a_503(api, use_service):
    graph = build_graph(slow_failure(0.3), checkpointer=InMemorySaver())
    use_service(ChatService(graph, keepalive_seconds=0.05))
    response = post(api, body())
    assert response.status_code == 503
    assert response.json()["code"] == errors.UNAVAILABLE


def test_a_failure_slower_than_the_peek_window_is_streamed(api, use_service, monkeypatch):
    monkeypatch.setattr(views, "PEEK_SECONDS", 0.1)
    graph = build_graph(slow_failure(0.5), checkpointer=InMemorySaver())
    use_service(ChatService(graph, keepalive_seconds=0.05))
    response = post(api, body())
    assert response.status_code == 200
    raw = b"".join(response.streaming_content).decode()
    assert raw.startswith(": keepalive\n\n")
    assert raw.endswith('event: done\ndata: {"type": "done", "mutated": false}\n\n')
    assert 'event: error\ndata: {"type": "error", "code": "unavailable"' in raw


def test_a_turn_that_failed_before_output_is_closed(api, monkeypatch):
    class Stream:
        closed = False

        def __init__(self):
            self._events = iter([error_event(errors.UNAVAILABLE), {"type": "done", "mutated": False}])

        def __iter__(self):
            return self

        def __next__(self):
            return next(self._events)

        def close(self):
            Stream.closed = True

    monkeypatch.setattr(views, "get_service", lambda: type("S", (), {"stream": lambda self, *a: Stream()})())
    assert post(api, body()).status_code == 503
    assert Stream.closed


# --- Stream details ---------------------------------------------------------


def test_missing_context_uses_the_serializer_defaults(api, monkeypatch):
    seen = {}

    class Recorder:
        def stream(self, thread_id, text, context, references):
            seen.update(context)
            return iter([{"type": "done", "mutated": False}])

    monkeypatch.setattr(views, "get_service", lambda: Recorder())
    data = body()
    del data["context"]
    parse_sse(post(api, data))
    assert seen == {"route": "/", "entity": None, "language": "en"}


def test_keepalive_is_an_sse_comment():
    assert views.sse(KEEPALIVE) == ": keepalive\n\n"


@pytest.mark.django_db  # response.close() fires request_finished, which closes DB connections
def test_closing_the_response_closes_the_turn(api, monkeypatch):
    class Stream:
        closed = False

        def __iter__(self):
            return iter([KEEPALIVE, {"type": "done", "mutated": False}])

        def close(self):
            Stream.closed = True

    monkeypatch.setattr(views, "get_service", lambda: type("S", (), {"stream": lambda self, *a: Stream()})())
    response = post(api, body())
    response.close()
    assert Stream.closed
