"""The agent <-> tools loop, with a scripted model and a fake tool runner (no DB, no API)."""

import copy
import json

import pytest
from langgraph.checkpoint.memory import InMemorySaver

import time

from assistant import errors
from assistant.graph import TurnControl, TurnStopped, build_graph
from assistant.llm import ModelTurn
from assistant.tools import ToolOutcome

THINKING = {"type": "thinking", "thinking": "", "signature": "sig-1"}


def text(value):
    return {"type": "text", "text": value}


def tool_use(id_, tool_name, /, **arguments):
    return {"type": "tool_use", "id": id_, "name": tool_name, "input": arguments}


def user(value):
    return {"role": "user", "content": [text(value)]}


class ScriptedModel:
    """Returns the scripted turns in order; streams each text block as one delta."""

    def __init__(self, *turns):
        self.turns = list(turns)
        self.calls = []

    def __call__(self, messages, on_text, allow_tools=True):
        self.calls.append({"messages": copy.deepcopy(messages), "allow_tools": allow_tools})
        turn = self.turns.pop(0)
        if callable(turn):
            turn = turn(allow_tools)
        for block in turn.content:
            if block["type"] == "text":
                on_text(block["text"])
        return turn


class FakeTools:
    def __init__(self, outcomes):
        self.outcomes = outcomes
        self.calls = []

    def __call__(self, name, arguments):
        self.calls.append((name, arguments))
        return self.outcomes[name]


def run(graph, message, thread="t1", control=None, keep_usage=False):
    config = {"configurable": {"thread_id": thread}}
    events = list(
        graph.stream({"messages": [message], "steps": 0}, config, context=control, stream_mode="custom")
    )
    if not keep_usage:
        events = [e for e in events if e["type"] != "usage"]
    return events, graph.get_state(config).values["messages"]


@pytest.fixture
def saver():
    return InMemorySaver()


def test_text_only_turn(saver):
    model = ScriptedModel(ModelTurn([THINKING, text("Hi!")], "end_turn"))
    graph = build_graph(model, checkpointer=saver, run_tool=FakeTools({}))
    events, messages = run(graph, user("hello"))
    assert events == [{"type": "token", "text": "Hi!"}]
    assert messages == [user("hello"), {"role": "assistant", "content": [THINKING, text("Hi!")]}]


def test_parallel_tools_return_in_one_user_message(saver):
    first = ModelTurn(
        [THINKING, tool_use("a", "search_companies", text="acme"), tool_use("b", "create_company", name="Acme")],
        "tool_use",
    )
    model = ScriptedModel(first, ModelTurn([text("Done.")], "end_turn"))
    fake_tools = FakeTools(
        {
            "search_companies": ToolOutcome('{"count":0}'),
            "create_company": ToolOutcome('{"error":"bad"}', is_error=True),
        }
    )
    graph = build_graph(model, checkpointer=saver, run_tool=fake_tools)
    events, messages = run(graph, user("add acme"))

    assert events == [
        {"type": "status", "tool": "search_companies"},
        {"type": "status", "tool": "create_company"},
        {"type": "token", "text": "Done."},
    ]
    assert fake_tools.calls == [("search_companies", {"text": "acme"}), ("create_company", {"name": "Acme"})]
    assert messages[1] == {"role": "assistant", "content": first.content}
    assert messages[2] == {
        "role": "user",
        "content": [
            {"type": "tool_result", "tool_use_id": "a", "content": '{"count":0}'},
            {"type": "tool_result", "tool_use_id": "b", "content": '{"error":"bad"}', "is_error": True},
        ],
    }
    # The second request replays the history unchanged, thinking block included.
    assert model.calls[1]["messages"] == messages[:3]


def test_successful_write_emits_mutated(saver):
    model = ScriptedModel(
        ModelTurn([tool_use("a", "create_company", name="X")], "tool_use"),
        ModelTurn([text("ok")], "end_turn"),
    )
    fake_tools = FakeTools({"create_company": ToolOutcome("{}", mutated=True)})
    events, _ = run(build_graph(model, checkpointer=saver, run_tool=fake_tools), user("x"))
    assert {"type": "mutated"} in events


def test_history_is_append_only_across_turns(saver):
    model = ScriptedModel(
        ModelTurn([THINKING, text("one")], "end_turn"),
        ModelTurn([text("two")], "end_turn"),
    )
    graph = build_graph(model, checkpointer=saver, run_tool=FakeTools({}))
    _, after_first = run(graph, user("first"))
    _, after_second = run(graph, user("second"))
    assert after_second[: len(after_first)] == after_first
    assert model.calls[1]["messages"] == [*after_first, user("second")]


def test_threads_are_isolated(saver):
    model = ScriptedModel(ModelTurn([text("a")], "end_turn"), ModelTurn([text("b")], "end_turn"))
    graph = build_graph(model, checkpointer=saver, run_tool=FakeTools({}))
    run(graph, user("first"), thread="t1")
    _, messages = run(graph, user("other"), thread="t2")
    assert len(messages) == 2


def test_step_limit_forbids_tools_on_the_last_call(saver):
    def respond(allow_tools):
        if allow_tools:
            return ModelTurn([tool_use(f"id{len(model.calls)}", "list_catalog")], "tool_use")
        return ModelTurn([text("Stopping here.")], "end_turn")

    model = ScriptedModel(respond, respond, respond)
    fake_tools = FakeTools({"list_catalog": ToolOutcome("{}")})
    graph = build_graph(model, checkpointer=saver, run_tool=fake_tools, max_steps=2)
    events, messages = run(graph, user("loop"))
    assert [c["allow_tools"] for c in model.calls] == [True, True, False]
    assert len(fake_tools.calls) == 2
    assert messages[-1] == {"role": "assistant", "content": [text("Stopping here.")]}


def test_refusal_never_runs_tools(saver):
    model = ScriptedModel(ModelTurn([text("Sure, "), tool_use("a", "create_company", name="X")], "refusal"))
    fake_tools = FakeTools({})
    graph = build_graph(model, checkpointer=saver, run_tool=fake_tools)
    events, messages = run(graph, user("bad"))
    assert fake_tools.calls == []
    assert events[-1]["type"] == "error"
    assert events[-1]["code"] == "refusal"
    # A tool_use without its result would break the next request, so only a note stays.
    assert messages[-1]["role"] == "assistant"
    assert [b["type"] for b in messages[-1]["content"]] == ["text"]


def test_truncated_tool_call_is_not_run(saver):
    model = ScriptedModel(ModelTurn([text("Let me "), tool_use("a", "create_company", name="X")], "max_tokens"))
    fake_tools = FakeTools({})
    events, messages = run(build_graph(model, checkpointer=saver, run_tool=fake_tools), user("x"))
    assert fake_tools.calls == []
    assert events[-1]["code"] == "max_tokens"
    assert messages[-1] == {"role": "assistant", "content": [text("Let me ")]}


def test_state_is_json_serializable(saver):
    model = ScriptedModel(
        ModelTurn([tool_use("a", "list_catalog")], "tool_use"), ModelTurn([text("ok")], "end_turn")
    )
    graph = build_graph(model, checkpointer=saver, run_tool=FakeTools({"list_catalog": ToolOutcome("{}")}))
    _, messages = run(graph, user("x"))
    assert json.loads(json.dumps(messages)) == messages


def test_usage_is_reported_per_model_call(saver):
    usage = {"input_tokens": 10, "output_tokens": 2}
    model = ScriptedModel(ModelTurn([text("Hi")], "end_turn", usage))
    events, _ = run(build_graph(model, checkpointer=saver, run_tool=FakeTools({})), user("x"), keep_usage=True)
    assert {"type": "usage", **usage} in events


def test_empty_reply_is_not_persisted_empty(saver):
    model = ScriptedModel(ModelTurn([THINKING], "end_turn"))
    events, messages = run(build_graph(model, checkpointer=saver, run_tool=FakeTools({})), user("x"))
    assert events[-1]["code"] == errors.EMPTY_REPLY
    assert messages[-1]["content"][0] == THINKING
    assert messages[-1]["content"][-1]["type"] == "text"
    assert messages[-1]["content"][-1]["text"]


def test_truncated_text_answer_is_flagged(saver):
    model = ScriptedModel(ModelTurn([text("Long answer")], "max_tokens"))
    events, messages = run(build_graph(model, checkpointer=saver, run_tool=FakeTools({})), user("x"))
    assert events[-1]["code"] == errors.TRUNCATED
    assert messages[-1] == {"role": "assistant", "content": [text("Long answer")]}


def test_cancelled_turn_never_calls_the_model(saver):
    control = TurnControl()
    control.cancel.set()
    model = ScriptedModel()
    with pytest.raises(TurnStopped) as excinfo:
        run(build_graph(model, checkpointer=saver, run_tool=FakeTools({})), user("x"), control=control)
    assert excinfo.value.code == TurnStopped.CANCELLED
    assert model.calls == []


def test_cancel_during_tools_skips_the_remaining_ones(saver):
    control = TurnControl()
    model = ScriptedModel(
        ModelTurn([tool_use("a", "create_company"), tool_use("b", "create_contact")], "tool_use")
    )

    def run_tool(name, arguments):
        control.cancel.set()  # the client goes away while the first tool runs
        return ToolOutcome("{}", mutated=True)

    graph = build_graph(model, checkpointer=saver, run_tool=run_tool)
    with pytest.raises(TurnStopped):
        run(graph, user("x"), control=control)
    messages = graph.get_state({"configurable": {"thread_id": "t1"}}).values["messages"]
    results = messages[-1]["content"]
    assert [r["tool_use_id"] for r in results] == ["a", "b"]
    assert "is_error" not in results[0]
    assert results[1]["is_error"] is True
    assert len(model.calls) == 1


def test_deadline_stops_the_turn_with_timeout(saver):
    control = TurnControl(deadline=time.monotonic() - 1)
    with pytest.raises(TurnStopped) as excinfo:
        run(build_graph(ScriptedModel(), checkpointer=saver, run_tool=FakeTools({})), user("x"), control=control)
    assert excinfo.value.code == errors.TIMEOUT


def test_usage_carries_the_billed_calls(saver):
    calls = [{"model": "claude-sonnet-5-5", "kind": "message", "input_tokens": 10}]
    model = ScriptedModel(ModelTurn([text("Hi")], "end_turn", {"input_tokens": 10}, calls))
    events, _ = run(build_graph(model, checkpointer=saver, run_tool=FakeTools({})), user("x"), keep_usage=True)
    assert {"type": "usage", "input_tokens": 10, "calls": calls} in events


def test_tool_events_are_written_to_the_stream_after_its_status(saver):
    model = ScriptedModel(
        ModelTurn([tool_use("a", "propose", x=1)], "tool_use"),
        ModelTurn([text("ok")], "end_turn"),
    )
    event = {"type": "proposal", "proposal": {"id": 7}}
    fake_tools = FakeTools({"propose": ToolOutcome("{}", mutated=True, events=(event,))})
    events, _ = run(build_graph(model, checkpointer=saver, run_tool=fake_tools), user("x"))
    assert events[:3] == [{"type": "status", "tool": "propose"}, {"type": "mutated"}, event]
