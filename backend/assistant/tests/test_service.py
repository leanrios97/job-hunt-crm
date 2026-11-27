"""ChatService: the user turn sent to the graph, the background worker and its events."""

import datetime as dt
import logging
import sqlite3
import threading

import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.checkpoint.sqlite import SqliteSaver

from assistant import errors
from assistant.graph import build_graph
from assistant.leases import InMemoryLeases
from assistant.llm import AssistantError, ModelTurn
from assistant.service import (
    INTERRUPTED,
    KEEPALIVE,
    ChatService,
    TurnRejected,
    build_user_message,
    page_context_text,
)
from assistant.tools import ToolOutcome

TODAY = dt.date(2026, 10, 29)
CONTEXT = {"route": "/applications/12", "entity": {"type": "application", "id": 12}, "language": "es"}
TEXT = {"type": "text", "text": "ok"}


class Model:
    """Scripted model. A turn may be an exception, or a callable run before answering."""

    def __init__(self, *turns):
        self.turns = list(turns)
        self.calls = []

    def __call__(self, messages, on_text, allow_tools=True):
        self.calls.append({"messages": list(messages), "allow_tools": allow_tools})
        turn = self.turns.pop(0)
        if isinstance(turn, Exception):
            raise turn
        if callable(turn):
            turn = turn()
        for block in turn.content:
            if block["type"] == "text":
                on_text(block["text"])
        return turn


def service(model, outcomes=None, **kwargs):
    graph = build_graph(
        model,
        checkpointer=kwargs.pop("checkpointer", InMemorySaver()),
        run_tool=lambda name, arguments: (outcomes or {})[name],
        max_steps=kwargs.pop("max_steps", 10),
    )
    kwargs.setdefault("leases", InMemoryLeases(ttl=60))
    return ChatService(graph, today=lambda: TODAY, **kwargs)


def answer(text="ok", usage=None):
    return ModelTurn([{"type": "text", "text": text}], "end_turn", usage or {})


def tool_turn(name="list_catalog", id_="a"):
    return ModelTurn([{"type": "tool_use", "id": id_, "name": name, "input": {}}], "tool_use")


def events_of(stream):
    return [e for e in stream if e is not KEEPALIVE]


# --- The user turn ----------------------------------------------------------


def test_page_context_text():
    assert page_context_text(CONTEXT, TODAY) == (
        "<page_context>\n"
        "route: /applications/12\n"
        "entity: application 12\n"
        "language: es\n"
        "today: 2026-10-29\n"
        "</page_context>"
    )


def test_page_context_without_entity():
    text = page_context_text({"route": "/", "entity": None, "language": "en"}, TODAY)
    assert "entity: none" in text


def test_user_message_prepends_the_page_context():
    message = build_user_message([], "Move it to interviewing", CONTEXT, TODAY)
    assert message == {
        "role": "user",
        "content": [
            {"type": "text", "text": page_context_text(CONTEXT, TODAY) + "\n\nMove it to interviewing"}
        ],
    }


def test_interrupted_tool_call_is_reported_honestly():
    history = [
        {"role": "user", "content": [{"type": "text", "text": "hi"}]},
        {"role": "assistant", "content": [{"type": "tool_use", "id": "t1", "name": "x", "input": {}}]},
    ]
    content = build_user_message(history, "again", CONTEXT, TODAY)["content"]
    assert content[0] == {"type": "tool_result", "tool_use_id": "t1", "content": INTERRUPTED, "is_error": True}
    assert "may or may not have completed" in INTERRUPTED
    assert "read tool" in INTERRUPTED
    assert content[1]["type"] == "text"


def test_write_that_committed_before_the_crash_is_not_claimed_undone():
    # The process died after a write committed but before its result was saved: the
    # thread ends in a tool_use. The next turn tells the model to verify, not to redo.
    saver = InMemorySaver()
    model = Model(answer("Checked."))
    chat = service(model, checkpointer=saver)
    config = {"configurable": {"thread_id": "t1"}}
    chat.graph.update_state(
        config,
        {
            "messages": [
                {"role": "user", "content": [{"type": "text", "text": "Create Initech"}]},
                {"role": "assistant", "content": [
                    {"type": "tool_use", "id": "w1", "name": "create_company", "input": {"name": "Initech"}}
                ]},
            ]
        },
    )
    events_of(chat.stream("t1", "Did it work?", CONTEXT))
    sent = model.calls[0]["messages"][-1]["content"]
    assert sent[0]["tool_use_id"] == "w1"
    assert sent[0]["content"] == INTERRUPTED


# --- Events -----------------------------------------------------------------


def test_stream_events_and_done():
    chat = service(Model(tool_turn("create_company"), answer("Created.")),
                   outcomes={"create_company": ToolOutcome("{}", mutated=True)})
    assert events_of(chat.stream("t1", "add acme", CONTEXT)) == [
        {"type": "status", "tool": "create_company"},
        {"type": "token", "text": "Created."},
        {"type": "done", "mutated": True},
    ]


def test_stream_without_writes_is_not_mutated():
    chat = service(Model(answer()))
    assert events_of(chat.stream("t1", "hi", CONTEXT))[-1] == {"type": "done", "mutated": False}


def test_each_user_turn_gets_a_fresh_step_budget():
    model = Model(tool_turn(), answer(), answer())
    chat = service(model, outcomes={"list_catalog": ToolOutcome("{}")}, max_steps=1)
    events_of(chat.stream("t1", "first", CONTEXT))
    events_of(chat.stream("t1", "second", CONTEXT))
    assert [c["allow_tools"] for c in model.calls] == [True, False, True]


def test_assistant_error_becomes_an_error_event():
    chat = service(Model(AssistantError(errors.RATE_LIMITED, "Too many requests.")))
    assert events_of(chat.stream("t1", "hi", CONTEXT)) == [
        {"type": "error", "code": errors.RATE_LIMITED, "message": "Too many requests."},
        {"type": "done", "mutated": False},
    ]


def test_unexpected_error_is_reported_without_details():
    events = events_of(service(Model(RuntimeError("secret internals"))).stream("t1", "hi", CONTEXT))
    assert events[0]["code"] == errors.INTERNAL
    assert "secret" not in events[0]["message"]
    assert events[-1] == {"type": "done", "mutated": False}


def test_failure_while_reading_the_history_still_ends_with_done(monkeypatch):
    chat = service(Model())
    monkeypatch.setattr(chat.graph, "get_state", lambda config: (_ for _ in ()).throw(OSError("disk")))
    events = events_of(chat.stream("t1", "hi", CONTEXT))
    assert events == [
        {"type": "error", "code": errors.INTERNAL, "message": "Something went wrong."},
        {"type": "done", "mutated": False},
    ]


def test_thread_turn_cap():
    model = Model(answer(), answer())
    chat = service(model, max_user_turns=1)
    events_of(chat.stream("t1", "first", CONTEXT))
    events = events_of(chat.stream("t1", "second", CONTEXT))
    assert events[0]["code"] == errors.THREAD_TOO_LONG
    assert events[-1]["type"] == "done"
    assert len(model.calls) == 1


# --- Worker, keepalive, cancellation, deadline ------------------------------


def blocking_turn(release, result):
    def turn():
        release.wait(5)
        return result

    return turn


def test_keepalive_while_the_model_is_silent():
    release = threading.Event()
    chat = service(Model(blocking_turn(release, answer("late"))), keepalive_seconds=0.02)
    stream = chat.stream("t1", "hi", CONTEXT)
    assert next(stream) is KEEPALIVE
    release.set()
    rest = list(stream)
    assert rest[-2:] == [{"type": "token", "text": "late"}, {"type": "done", "mutated": False}]


def test_closing_the_stream_cancels_before_the_next_tool():
    release = threading.Event()
    ran = []
    model = Model(blocking_turn(release, tool_turn("create_company")), answer())
    chat = service(model, outcomes={}, keepalive_seconds=0.02)
    chat.graph = build_graph(model, checkpointer=InMemorySaver(), run_tool=lambda n, a: ran.append(n))
    stream = chat.stream("t1", "hi", CONTEXT)
    next(stream)  # keepalive: the model is still thinking
    stream.close()  # the client went away
    release.set()
    stream.worker.join(5)
    assert not stream.worker.is_alive()
    assert ran == []
    assert len(model.calls) == 1
    # The lease was released, so the thread can be used again.
    assert events_of(chat.stream("t1", "again", CONTEXT))[-1]["type"] == "done"


def test_deadline_ends_the_turn_with_timeout():
    model = Model(tool_turn(), answer())
    chat = service(model, outcomes={"list_catalog": ToolOutcome("{}")}, deadline_seconds=0)
    events = events_of(chat.stream("t1", "hi", CONTEXT))
    assert events == [
        {"type": "error", "code": errors.TIMEOUT, "message": "The turn took too long."},
        {"type": "done", "mutated": False},
    ]
    assert model.calls == []


def test_worker_closes_its_db_connections(monkeypatch):
    from assistant import service as service_module

    closed = []
    monkeypatch.setattr(service_module.connections, "close_all", lambda: closed.append(threading.current_thread().name))
    stream = service(Model(answer())).stream("t1", "hi", CONTEXT)
    list(stream)
    stream.worker.join(5)
    assert stream.worker.name in closed


# --- Concurrency ------------------------------------------------------------


def test_second_turn_on_a_busy_thread_is_rejected():
    release = threading.Event()
    chat = service(Model(blocking_turn(release, answer()), answer()))
    first = chat.stream("t1", "one", CONTEXT)
    with pytest.raises(TurnRejected) as excinfo:
        chat.stream("t1", "two", CONTEXT)
    assert (excinfo.value.code, excinfo.value.status) == (errors.BUSY, 409)
    release.set()
    list(first)
    assert events_of(chat.stream("t1", "three", CONTEXT))[-1]["type"] == "done"


def test_concurrent_turn_cap_per_process():
    release = threading.Event()
    chat = service(Model(blocking_turn(release, answer()), answer()), max_concurrent=1)
    first = chat.stream("t1", "one", CONTEXT)
    with pytest.raises(TurnRejected) as excinfo:
        chat.stream("t2", "two", CONTEXT)
    assert (excinfo.value.code, excinfo.value.status) == (errors.BUSY, 503)
    release.set()
    list(first)
    first.worker.join(5)
    assert events_of(chat.stream("t2", "two", CONTEXT))[-1]["type"] == "done"


# --- Logging and persistence ------------------------------------------------


def test_turn_is_logged(caplog):
    chat = service(Model(answer(usage={"input_tokens": 100, "output_tokens": 7})))
    with caplog.at_level(logging.INFO, logger="assistant.service"):
        stream = chat.stream("thread-xyz", "hi", CONTEXT)
        list(stream)
        stream.worker.join(5)
    line = next(r.getMessage() for r in caplog.records if "thread-xyz" in r.getMessage())
    for part in ("outcome=ok", "steps=1", "input_tokens=100", "output_tokens=7", "duration="):
        assert part in line
    record = next(r for r in caplog.records if "thread-xyz" in r.getMessage())
    assert record.levelname == "INFO"


def test_a_failed_turn_is_logged_as_a_warning(caplog):
    chat = service(Model(AssistantError(errors.UNAVAILABLE, "Could not reach the model service.")))
    with caplog.at_level(logging.INFO, logger="assistant.service"):
        stream = chat.stream("thread-down", "hi", CONTEXT)
        list(stream)
        stream.worker.join(5)
    record = next(r for r in caplog.records if "thread-down" in r.getMessage())
    assert "outcome=error:unavailable" in record.getMessage()
    assert record.levelname == "WARNING"


def test_history_survives_a_new_sqlite_checkpointer(tmp_path):
    path = tmp_path / "assistant.sqlite3"
    content = [{"type": "thinking", "thinking": "", "signature": "sig"}, {"type": "text", "text": "Hola"}]

    def chat():
        saver = SqliteSaver(sqlite3.connect(path, check_same_thread=False))
        return service(lambda messages, on_text, allow_tools=True: ModelTurn(content, "end_turn"),
                       checkpointer=saver)

    events_of(chat().stream("t1", "hi", CONTEXT))
    reopened = chat().graph.get_state({"configurable": {"thread_id": "t1"}}).values["messages"]
    assert reopened[1] == {"role": "assistant", "content": content}


def test_get_service_builds_once(tmp_path, monkeypatch, settings):
    from assistant import service as service_module

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    settings.ASSISTANT_DB_PATH = tmp_path / "nested" / "assistant.sqlite3"
    service_module.reset_service()
    try:
        results = []
        threads = [threading.Thread(target=lambda: results.append(service_module.get_service())) for _ in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert len({id(r) for r in results}) == 1
        assert isinstance(results[0], ChatService)
        assert settings.ASSISTANT_DB_PATH.parent.is_dir()
    finally:
        service_module.reset_service()


# --- Usage recording --------------------------------------------------------

CALLS = [{"model": "claude-sonnet-5-5", "kind": "message", "input_tokens": 5}]


def billed_answer():
    return ModelTurn([{"type": "text", "text": "ok"}], "end_turn", {"input_tokens": 5}, CALLS)


def test_each_model_call_is_recorded_with_its_thread():
    recorded = []
    chat = service(Model(billed_answer()), record_usage=lambda thread, calls: recorded.append((thread, calls)))
    stream = chat.stream("t-usage", "hi", CONTEXT)
    events = events_of(stream)
    stream.worker.join(5)
    assert recorded == [("t-usage", CALLS)]
    assert all(e["type"] != "usage" for e in events)


def test_a_recording_failure_does_not_fail_the_turn(caplog):
    def broken(thread, calls):
        raise RuntimeError("database is locked")

    chat = service(Model(billed_answer()), record_usage=broken)
    with caplog.at_level(logging.ERROR, logger="assistant.service"):
        stream = chat.stream("t1", "hi", CONTEXT)
        events = events_of(stream)
        stream.worker.join(5)
    assert [e["type"] for e in events] == ["token", "done"]
    assert "Could not record the assistant's usage" in caplog.text


def billed_tool_turn():
    return ModelTurn([{"type": "tool_use", "id": "a", "name": "list_catalog", "input": {}}], "tool_use", {}, CALLS)


def test_a_turns_calls_are_recorded_once_after_the_turn():
    recorded = []
    streamed_before_recording = []

    def recorder(thread, calls):
        streamed_before_recording.append(len(model.calls))
        recorded.append((thread, calls))

    model = Model(billed_tool_turn(), billed_answer())
    chat = service(model, {"list_catalog": ToolOutcome("[]")}, record_usage=recorder)
    stream = chat.stream("t-once", "hi", CONTEXT)
    events_of(stream)
    stream.worker.join(5)
    assert recorded == [("t-once", CALLS + CALLS)]
    assert streamed_before_recording == [2]


def test_a_failed_calls_billed_usage_is_recorded():
    recorded = []
    failed = AssistantError(errors.UNAVAILABLE, "Could not reach the model service.")
    failed.calls = CALLS
    chat = service(Model(billed_tool_turn(), failed), {"list_catalog": ToolOutcome("[]")},
                   record_usage=lambda thread, calls: recorded.append(calls))
    stream = chat.stream("t-failed", "hi", CONTEXT)
    events = events_of(stream)
    stream.worker.join(5)
    assert any(e["type"] == "error" for e in events)
    assert recorded == [CALLS + CALLS]


# --- Per-turn graph (other agents, e.g. the profile interviewer) -------------


def test_a_turn_can_run_on_its_own_graph():
    saver = InMemorySaver()
    default_model, turn_model = Model(), Model(answer("from the turn graph"))
    chat = service(default_model, checkpointer=saver)
    turn_graph = build_graph(turn_model, checkpointer=saver, run_tool=lambda name, arguments: None)

    events = events_of(chat.stream("t1", "hi", CONTEXT, graph=turn_graph))

    assert {"type": "token", "text": "from the turn graph"} in events
    assert events[-1] == {"type": "done", "mutated": False}
    assert default_model.calls == []
    assert len(turn_model.calls) == 1


def test_a_service_without_a_default_graph_needs_one_per_turn():
    chat = ChatService(None, leases=InMemoryLeases(ttl=60), today=lambda: TODAY)
    with pytest.raises(ValueError):
        chat.stream("t1", "hi", CONTEXT)


def test_tool_events_reach_the_client():
    event = {"type": "proposal", "proposal": {"id": 3}}
    model = Model(tool_turn("propose"), answer())
    chat = service(model, {"propose": ToolOutcome("{}", mutated=True, events=(event,))})
    events = events_of(chat.stream("t1", "hi", CONTEXT))
    assert event in events
    assert events[-1] == {"type": "done", "mutated": True}


def test_the_checkpointer_is_shared_by_every_agent(tmp_path, monkeypatch, settings):
    from assistant import service as service_module

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    settings.ASSISTANT_DB_PATH = tmp_path / "assistant.sqlite3"
    service_module.reset_service()
    try:
        saver = service_module.get_checkpointer()
        assert isinstance(saver, SqliteSaver)
        assert service_module.get_checkpointer() is saver
        assert service_module.get_service().graph.checkpointer is saver
    finally:
        service_module.reset_service()


def test_services_can_share_their_turn_slots():
    slots = threading.BoundedSemaphore(1)
    first = service(Model(answer()), slots=slots)
    second = service(Model(answer()), slots=slots)
    slots.acquire()
    try:
        with pytest.raises(TurnRejected) as excinfo:
            second.stream("t2", "hi", CONTEXT)
        assert (excinfo.value.code, excinfo.value.status) == (errors.BUSY, 503)
    finally:
        slots.release()
    events_of(first.stream("t1", "hi", CONTEXT))


def test_reset_service_runs_the_registered_reset_hooks():
    from assistant import service as service_module

    calls = []

    def hook():
        calls.append("reset")

    service_module.on_reset(hook)
    try:
        service_module.reset_service()
    finally:
        service_module._reset_hooks.remove(hook)
    assert calls == ["reset"]
