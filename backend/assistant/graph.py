"""The assistant's LangGraph: an agent node and a tools node, looping until the model
stops calling tools.

The history in the state is the exact Messages API conversation (plain dicts), and it is
append-only: every node returns new messages, the reducer appends them, and earlier
turns are never edited, so thinking blocks and the prompt cache stay valid.

Progress goes out through LangGraph's custom stream (`stream_mode="custom"`):
{"type": "token", "text"}, {"type": "status", "tool"}, {"type": "error", "code",
"message"}, {"type": "usage", ...token counts, "calls"?} after each model call, and
{"type": "mutated"} when a write tool succeeded, then any events the tool attached
(ToolOutcome.events, e.g. the interviewer's {"type": "proposal"}).

A TurnControl passed as the run context stops the turn when the client goes away or the
deadline passes; it is checked before every model call and every tool.
"""

import math
import operator
import threading
import time
from dataclasses import dataclass, field
from typing import Annotated, TypedDict

from django.db import connections
from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime

from . import attachments, errors, tools

# Agent calls per user message. The last one may not call tools, so a turn always ends
# with an answer instead of a dangling tool call.
MAX_AGENT_STEPS = 10

REFUSAL_NOTE = "(This request was declined.)"
CUT_OFF_NOTE = "(The answer was cut off.)"
EMPTY_NOTE = "(No answer.)"
NOT_RUN = "Not run: the turn was stopped before this tool started."
FILE_OVER_BUDGET = "This conversation holds too many files to read another one: ask the user to start a new one."


@dataclass
class TurnControl:
    cancel: threading.Event = field(default_factory=threading.Event)
    # time.monotonic() value after which the turn stops; infinity means no deadline.
    deadline: float = math.inf

    def stop_code(self):
        if self.cancel.is_set():
            return TurnStopped.CANCELLED
        if time.monotonic() >= self.deadline:
            return errors.TIMEOUT
        return None


class TurnStopped(Exception):
    """The turn was cancelled (client gone) or ran out of time (errors.TIMEOUT)."""

    CANCELLED = "cancelled"

    def __init__(self, code):
        super().__init__(code)
        self.code = code


NO_CONTROL = TurnControl()


class AssistantState(TypedDict):
    messages: Annotated[list[dict], operator.add]
    # Agent calls in the current user turn; each new user message resets it to 0.
    steps: int


def tool_uses(message):
    return [b for b in message["content"] if b.get("type") == "tool_use"]


def _has_text(content):
    return any(b.get("type") == "text" and b.get("text", "").strip() for b in content)


def build_graph(call_model, *, checkpointer, run_tool=tools.run_tool, max_steps=MAX_AGENT_STEPS):
    def agent(state, runtime: Runtime[TurnControl]):
        control = runtime.context or NO_CONTROL
        if code := control.stop_code():
            raise TurnStopped(code)
        write = runtime.stream_writer
        steps = state.get("steps", 0)
        turn = call_model(
            state["messages"],
            lambda delta: write({"type": "token", "text": delta}),
            allow_tools=steps < max_steps,
        )
        usage = {"type": "usage", **turn.usage}
        if turn.calls:
            usage["calls"] = turn.calls
        write(usage)
        content = turn.content
        has_tool_use = bool(tool_uses({"content": content}))
        # Checked before any tool runs: a refusal or a truncation can cut a tool call
        # off mid-input. Only text is kept, since a tool_use without its result would
        # make every later request fail.
        if turn.stop_reason == "refusal":
            write({"type": "error", "code": errors.REFUSAL, "message": "The request was declined."})
            content = [{"type": "text", "text": REFUSAL_NOTE}]
        elif turn.stop_reason == "max_tokens" and has_tool_use:
            write({"type": "error", "code": errors.MAX_TOKENS, "message": "Cut off in a tool call."})
            content = [b for b in content if b.get("type") == "text"] or [
                {"type": "text", "text": CUT_OFF_NOTE}
            ]
        elif turn.stop_reason == "max_tokens":
            write({"type": "error", "code": errors.TRUNCATED, "message": "The answer was cut off."})
        elif not has_tool_use and not _has_text(content):
            # Never persist an assistant turn without an answer.
            write({"type": "error", "code": errors.EMPTY_REPLY, "message": "Empty answer."})
            content = [*content, {"type": "text", "text": EMPTY_NOTE}]
        return {"messages": [{"role": "assistant", "content": content}], "steps": steps + 1}

    def run_tools(state, runtime: Runtime[TurnControl]):
        control = runtime.context or NO_CONTROL
        write = runtime.stream_writer
        results = []
        try:
            for block in tool_uses(state["messages"][-1]):
                if control.stop_code():
                    # Every tool_use still needs a result; the agent node stops the turn next.
                    results.append(_result(block, tools.ToolOutcome(NOT_RUN, is_error=True)))
                    continue
                write({"type": "status", "tool": block["name"]})
                outcome = run_tool(block["name"], block.get("input"))
                if outcome.mutated:
                    write({"type": "mutated"})
                for event in outcome.events:
                    write(event)
                results.append(_checked_result(block, outcome, state["messages"], results))
        finally:
            # With custom streaming LangGraph runs nodes on pool threads, and Django opens
            # one connection per thread: close this thread's instead of leaking it.
            connections.close_all()
        # Every result of a parallel call goes back in one user message.
        return {"messages": [{"role": "user", "content": results}]}

    def next_node(state):
        return "tools" if tool_uses(state["messages"][-1]) else END

    builder = StateGraph(AssistantState, context_schema=TurnControl)
    builder.add_node("agent", agent)
    builder.add_node("tools", run_tools)
    builder.add_edge(START, "agent")
    builder.add_conditional_edges("agent", next_node, ["tools", END])
    builder.add_edge("tools", "agent")
    return builder.compile(checkpointer=checkpointer)


def _checked_result(block, outcome, history, earlier_results):
    """The tool's result, or an error when the file it read cannot enter the thread."""
    result = _result(block, outcome)
    message = {"role": "user", "content": [*earlier_results, result]}
    if attachments.over_budget([*history, message]):
        return _result(block, tools.ToolOutcome(FILE_OVER_BUDGET, is_error=True))
    try:
        attachments.claim(attachments.referenced([{"role": "user", "content": [result]}]))
    except attachments.Invalid as exc:
        return _result(block, tools.ToolOutcome(str(exc), is_error=True))
    return result


def _result(block, outcome):
    result = {"type": "tool_result", "tool_use_id": block["id"], "content": outcome.content}
    if outcome.is_error:
        result["is_error"] = True
    return result
