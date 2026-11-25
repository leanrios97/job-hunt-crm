"""Tool registry: definitions sent to the model, input validation and execution."""

import json
import logging
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Callable

from django.db import transaction

logger = logging.getLogger(__name__)

INTERNAL_ERROR = "Internal error while running the tool."


class ToolError(Exception):
    """A problem the model can act on; `detail` is a message or a field -> errors dict."""

    def __init__(self, detail):
        super().__init__(detail)
        self.detail = detail


class Blocks(list):
    """A handler result sent as content blocks instead of JSON text (see assistant/attachments.py)."""


@dataclass(frozen=True)
class ToolOutcome:
    content: str | list[dict]
    is_error: bool = False
    # True when a write tool succeeded, so the UI knows to refetch.
    mutated: bool = False
    # Extra stream events of a successful call (e.g. {"type": "proposal", ...}); the graph
    # writes them to the turn's custom stream as they are.
    events: tuple = ()


@dataclass(frozen=True)
class WithEvents:
    """A handler result plus the stream events to send when the call succeeds."""

    result: Any
    events: tuple | list = ()


@dataclass
class Tool:
    name: str
    description: str
    input_schema: dict
    handler: Callable[[dict], Any]
    writes: bool = False


class Registry:
    """A set of tools one agent can call. The CRM assistant uses `default`; other agents
    (e.g. the profile interviewer) keep their own instance so their tools never leak."""

    def __init__(self):
        self.tools: dict[str, Tool] = {}

    def register(self, name, description, properties=None, required=(), writes=False):
        def decorator(handler):
            self.tools[name] = Tool(name, description, obj(properties or {}, required), handler, writes)
            return handler

        return decorator

    def definitions(self):
        """Tool definitions for the Messages API, sorted by name so the prompt prefix (and
        its cache) is byte-identical on every request."""
        return [
            {"name": t.name, "description": t.description, "input_schema": t.input_schema}
            for t in sorted(self.tools.values(), key=lambda t: t.name)
        ]

    def run(self, name, arguments, **context) -> ToolOutcome:
        """Validate the input, run the handler and wrap the result. Never raises.

        `context` (e.g. the interview session) goes to the handler as keyword arguments,
        outside the model input, so the model can never set it.
        """
        tool = self.tools.get(name)
        if tool is None:
            return _error(f"Unknown tool: {name}.")
        if not isinstance(arguments, dict):
            return _error("The tool input must be a JSON object.")
        problems = validate(tool.input_schema, arguments)
        if problems:
            return _error(" ".join(problems))
        try:
            if tool.writes:
                with transaction.atomic():
                    result = tool.handler(arguments, **context)
            else:
                result = tool.handler(arguments, **context)
        except ToolError as exc:
            return _error(exc.detail)
        except Exception:
            # A bug must not break the conversation. The details go to the log only: they
            # could leak internals into the model's context.
            logger.exception("Assistant tool %s failed", name)
            return _error(INTERNAL_ERROR)
        events = ()
        if isinstance(result, WithEvents):
            result, events = result.result, tuple(result.events)
        content = list(result) if isinstance(result, Blocks) else dumps(result)
        return ToolOutcome(content, mutated=tool.writes, events=events)


# The CRM assistant's tools, exposed as the module-level API the rest of the code uses.
default = Registry()
TOOLS: dict[str, Tool] = default.tools
register_tool = default.register
definitions = default.definitions
run_tool = default.run


def _error(detail):
    return ToolOutcome(dumps({"error": detail}), is_error=True)


def dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)


# --- Schemas and validation -------------------------------------------------


def obj(properties, required=()):
    return {
        "type": "object",
        "properties": properties,
        "required": list(required),
        "additionalProperties": False,
    }


def string(description, enum=None, nullable=False):
    schema = {"type": ["string", "null"] if nullable else "string", "description": description}
    if enum is not None:
        schema["enum"] = [*enum, None] if nullable else list(enum)
    return schema


def integer(description, nullable=False):
    return {"type": ["integer", "null"] if nullable else "integer", "description": description}


def number(description, nullable=False):
    return {"type": ["number", "null"] if nullable else "number", "description": description}


def two_decimals(value):
    """A JSON number as a Decimal rounded half-up to cents, e.g. 0.1 + 0.2 -> 0.30."""
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def boolean(description):
    return {"type": "boolean", "description": description}


def id_list(description):
    return {"type": "array", "items": {"type": "integer"}, "description": description}


_TYPE_CHECKS = {
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "array": lambda v: isinstance(v, list),
    "object": lambda v: isinstance(v, dict),
    "null": lambda v: v is None,
}


def validate(schema, value, path="input"):
    """Check `value` against the subset of JSON Schema the tool schemas use.

    The API does not guarantee schema-valid input without strict tool use, so handlers
    only ever see input that passed this check.
    """
    types = schema.get("type")
    types = [types] if isinstance(types, str) else types or []
    if types and not any(_TYPE_CHECKS[t](value) for t in types):
        return [f"{path} must be of type {' or '.join(types)}."]
    if "enum" in schema and value not in schema["enum"]:
        allowed = ", ".join(str(v) or '""' for v in schema["enum"] if v is not None)
        return [f"{path} must be one of: {allowed}."]
    problems = []
    if isinstance(value, dict) and "properties" in schema:
        properties = schema["properties"]
        for key in schema.get("required", []):
            if key not in value:
                problems.append(f"{key} is required.")
        for key, item in value.items():
            if key not in properties:
                problems.append(f"Unexpected field: {key}.")
            else:
                problems += validate(properties[key], item, key)
    if isinstance(value, list) and "items" in schema:
        for index, item in enumerate(value):
            problems += validate(schema["items"], item, f"{path}[{index}]")
    return problems
