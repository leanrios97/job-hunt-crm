"""The Registry class: separate tool sets for separate agents."""

import json

import pytest

from assistant import tools
from assistant.tools import registry
from assistant.tools.registry import Registry, ToolError, string


def make_registry():
    reg = Registry()

    @reg.register("echo", "Echo the text.", {"text": string("Text.")}, required=["text"])
    def echo(arguments):
        return {"echo": arguments["text"]}

    @reg.register("fail", "Always fails.")
    def fail(arguments):
        raise ToolError("nope")

    return reg


def test_a_separate_registry_does_not_leak_into_the_default_one():
    reg = make_registry()
    assert set(reg.tools) == {"echo", "fail"}
    assert "echo" not in tools.TOOLS
    assert "echo" not in {d["name"] for d in tools.definitions()}


def test_a_separate_registry_lists_only_its_tools_sorted():
    names = [d["name"] for d in make_registry().definitions()]
    assert names == ["echo", "fail"]


def test_a_separate_registry_runs_and_validates_its_tools():
    reg = make_registry()
    outcome = reg.run("echo", {"text": "hi"})
    assert not outcome.is_error
    assert json.loads(outcome.content) == {"echo": "hi"}

    assert reg.run("echo", {}).is_error
    assert json.loads(reg.run("fail", {}).content) == {"error": "nope"}


def test_a_separate_registry_does_not_run_default_tools():
    outcome = make_registry().run("list_catalog", {})
    assert outcome.is_error
    assert "Unknown tool" in outcome.content


@pytest.mark.django_db
def test_the_module_level_api_is_the_default_registry():
    assert registry.TOOLS is registry.default.tools
    assert registry.definitions() == registry.default.definitions()
    assert not registry.run_tool("list_catalog", {}).is_error


def test_run_forwards_context_to_the_handler_outside_the_model_input():
    reg = Registry()

    @reg.register("whoami", "Who is bound.")
    def whoami(arguments, session):
        return {"session": session}

    assert json.loads(reg.run("whoami", {}, session="s1").content) == {"session": "s1"}
    # The context is not part of the schema, so the model cannot pass it.
    assert reg.run("whoami", {"session": "evil"}, session="s1").is_error


@pytest.mark.django_db
def test_a_handler_can_attach_events_to_a_successful_outcome():
    from assistant.tools.registry import WithEvents

    reg = Registry()

    @reg.register("note", "Take a note.", writes=True)
    def note(arguments):
        return WithEvents({"ok": True}, [{"type": "noted", "id": 1}])

    outcome = reg.run("note", {})
    assert json.loads(outcome.content) == {"ok": True}
    assert outcome.events == ({"type": "noted", "id": 1},)
    assert outcome.mutated


def test_outcomes_have_no_events_by_default():
    reg = make_registry()
    assert reg.run("echo", {"text": "hi"}).events == ()
    assert reg.run("fail", {}).events == ()
