"""The Claude call behind the assistant's agent node (official anthropic SDK).

`make_call_model(client)` returns the function the graph calls once per agent step. It
streams text deltas to `on_text` and returns the full response content as plain,
JSON-serializable dicts, so the checkpointer can persist the history and the next
request can replay it unchanged (thinking blocks included).
"""

import logging
import os
import re
from dataclasses import dataclass, field
from typing import Callable

import anthropic

from . import attachments, errors, tools
from .prompts import SYSTEM_PROMPT

logger = logging.getLogger(__name__)

MODEL = "claude-sonnet-5-5"
MAX_TOKENS = 16000
# Multistep tool use: "medium" is the recommended starting point for this model.
EFFORT = "medium"
# Server-side fallback in its "default" form: a policy decline is retried on the
# recommended model inside the same request. The scalar form needs this exact header.
FALLBACK_BETA = "server-side-fallback-2026-07-01"
REQUEST_TIMEOUT_SECONDS = 110.0
CONNECT_TIMEOUT_SECONDS = 10.0
# The SDK's own default, pinned: with the connect timeout and its backoff, an unreachable
# API fails within the chat view's PEEK_SECONDS, so it is answered with a 503 (a test
# checks the budget). Retries still absorb a transient 529 or 5xx.
MAX_RETRIES = 2
HTTP_OVERLOADED = 529
HTTP_SERVER_ERROR = 500
CACHE = {"type": "ephemeral"}
# How the API words the content block it refuses, e.g. "...content.0.document.source...".
FILE_ERROR = re.compile(r"\b(pdf|image|document)\b", re.IGNORECASE)
# How the API words a request over the context window ("prompt is too long: N tokens >
# M maximum", "input length and `max_tokens` exceed context limit: ...").
CONTEXT_ERROR = re.compile(r"prompt is too long|exceed context limit|context window", re.IGNORECASE)


class LLMNotConfigured(Exception):
    """No Anthropic credentials in the environment."""


class AssistantError(Exception):
    """A failure to show the user; `code` lets the UI pick a translated message."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        # What the failed call was billed for before failing, as ModelTurn.calls.
        self.calls = []


USAGE_FIELDS = (
    "input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens",
)


@dataclass(frozen=True)
class ModelTurn:
    content: list[dict]
    stop_reason: str | None
    # Token counts of this call (USAGE_FIELDS), for the per-turn log line.
    usage: dict = field(default_factory=dict)
    # One entry per billed attempt ({"model", "kind", CALL_FIELDS}), for cost tracking.
    calls: list[dict] = field(default_factory=list)


def get_client():
    if not (os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN")):
        raise LLMNotConfigured("Set ANTHROPIC_API_KEY to enable the assistant.")
    return anthropic.Anthropic(
        timeout=anthropic.Timeout(REQUEST_TIMEOUT_SECONDS, connect=CONNECT_TIMEOUT_SECONDS),
        max_retries=MAX_RETRIES,
    )


def request_params(messages, allow_tools=True, system=None, tool_defs=None):
    """Keyword arguments of one Messages API request.

    Tools and system come first and never change, so a breakpoint on the system prompt
    caches both; the top-level cache_control caches the growing conversation tail.
    `allow_tools=False` keeps the same tools but forbids calling them ("none", never a
    forced choice), to make the model wrap up when a turn runs too long.
    `system` and `tool_defs` let another agent reuse this call with its own prompt and
    tools; they default to the CRM assistant's.
    """
    if system is None:
        system = SYSTEM_PROMPT
    if tool_defs is None:
        tool_defs = tools.definitions()
    return {
        "model": MODEL,
        "max_tokens": MAX_TOKENS,
        "system": [{"type": "text", "text": system, "cache_control": CACHE}],
        "tools": tool_defs,
        "tool_choice": {"type": "auto" if allow_tools else "none"},
        "messages": messages,
        "thinking": {"type": "adaptive"},
        "output_config": {"effort": EFFORT},
        "cache_control": CACHE,
        "betas": [FALLBACK_BETA],
        "fallbacks": "default",
    }


def make_call_model(client, system=None, tool_defs=None) -> Callable[..., ModelTurn]:
    overrides = {"system": system, "tool_defs": tool_defs}

    def call_model(messages, on_text, allow_tools=True):
        opened = []
        try:
            return _stream_once(client, messages, on_text, allow_tools, opened, overrides)
        except AssistantError as exc:
            # A stream that fails after it started was billed for its input (and any
            # output so far): the SDK's snapshot holds message_start/message_delta usage.
            exc.calls = _billed_so_far(opened)
            raise

    return call_model


def _billed_so_far(opened):
    """The calls of the stream in `opened`, from its snapshot; [] before message_start."""
    if not opened:
        return []
    try:
        snapshot = opened[0].current_message_snapshot
    except Exception:
        return []
    return calls(snapshot)


def _stream_once(client, messages, on_text, allow_tools, opened, overrides):
    """One streamed request; the stream is put in `opened` as soon as it starts."""
    try:
        params = request_params(attachments.expand(messages), allow_tools, **overrides)
        with client.beta.messages.stream(**params) as stream:
            opened.append(stream)
            for event in stream:
                if event.type == "text":
                    on_text(event.text)
            final = stream.get_final_message()
    except attachments.Unavailable as exc:
        raise AssistantError(errors.ATTACHMENT_UNAVAILABLE, "A file of this thread is missing.") from exc
    except attachments.Unreadable as exc:
        logger.warning("Could not read an attachment: %s", exc)
        raise AssistantError(errors.ATTACHMENT_UNREADABLE, "A file could not be read.") from exc
    except anthropic.BadRequestError as exc:
        # A file the API refuses (encrypted PDF, huge image) stays in the history, so
        # the code tells the UI that only a new conversation gets past it.
        if attachments.referenced(messages) and FILE_ERROR.search(str(exc)):
            logger.warning("Anthropic API rejected a file: %s", exc)
            raise AssistantError(errors.ATTACHMENT_REJECTED, "The model refused a file.") from exc
        raise _to_assistant_error(exc) from exc
    except anthropic.APIError as exc:
        raise _to_assistant_error(exc) from exc
    return ModelTurn(
        echoable([_block_to_dict(b) for b in final.content]),
        final.stop_reason,
        _usage(final),
        calls(final),
    )


def _usage(message):
    usage = message.usage
    return {name: getattr(usage, name, None) or 0 for name in USAGE_FIELDS}


# The token fields and kind of a reported call; usage/tests/test_contract.py pins them to
# what the usage app stores (this module never imports it).
PLAIN_KIND = "message"
CALL_FIELDS = (
    "input_tokens", "output_tokens", "cache_creation_5m_input_tokens",
    "cache_creation_1h_input_tokens", "cache_read_input_tokens",
)


def _call(usage, model, kind):
    """One attempt's tokens, cache writes split by TTL.

    Writes the split does not account for (no split at all, or a split that sums to less
    than cache_creation_input_tokens) count as 5-minute writes, so none goes unbilled.
    """
    written = getattr(usage, "cache_creation_input_tokens", None) or 0
    split = getattr(usage, "cache_creation", None)
    write_1h = (getattr(split, "ephemeral_1h_input_tokens", None) or 0) if split else 0
    write_5m = (getattr(split, "ephemeral_5m_input_tokens", None) or 0) if split else 0
    write_5m += max(written - write_5m - write_1h, 0)
    return {
        "model": model,
        "kind": kind,
        "input_tokens": getattr(usage, "input_tokens", None) or 0,
        "output_tokens": getattr(usage, "output_tokens", None) or 0,
        "cache_creation_5m_input_tokens": write_5m,
        "cache_creation_1h_input_tokens": write_1h,
        "cache_read_input_tokens": getattr(usage, "cache_read_input_tokens", None) or 0,
    }


def calls(message):
    """What each billed attempt of the request used.

    With `usage.iterations` (a fallback, compaction or advisor ran) the top-level usage
    covers only the attempt that produced the message, so every iteration is reported,
    at the model that ran it. Never raises: cost tracking must not break a turn.
    """
    try:
        usage = message.usage
        iterations = getattr(usage, "iterations", None) or []
        if iterations:
            return [
                _call(it, getattr(it, "model", None) or message.model, getattr(it, "type", None) or PLAIN_KIND)
                for it in iterations
            ]
        return [_call(usage, message.model, PLAIN_KIND)]
    except Exception:
        logger.exception("Could not read the usage of a model response")
        return []


def _block_to_dict(block):
    # Same dump the SDK uses when it sends a response block back as input: API field
    # names (`from`, not `from_`), only the fields the API returned.
    return block.model_dump(
        mode="json",
        by_alias=True,
        exclude_unset=True,
        exclude=getattr(block, "__api_exclude__", None),
    )


# Blocks that belong to the declining model and must not be echoed after a fallback.
_DECLINED_TYPES = {"thinking", "redacted_thinking", "tool_use", "server_tool_use"}


def echoable(content):
    """Content as it may be sent back after a mid-output fallback.

    Before the last `fallback` block, only the declining model's text (and the boundary
    markers) are kept; everything from the last boundary on is echoed as is.
    """
    boundaries = [i for i, block in enumerate(content) if block.get("type") == "fallback"]
    if not boundaries:
        return content
    last = boundaries[-1]
    head = [b for b in content[:last] if b.get("type") not in _DECLINED_TYPES]
    return head + content[last:]


def _describe(exc, with_text):
    """The exception's type and HTTP status, then every chained cause: the SDK's
    "Connection error." alone hides the transport failure (DNS, TLS, refused connection)
    that caused it. `with_text` adds each one's message, for a log line without traceback."""
    parts = []
    seen = set()
    while exc is not None and id(exc) not in seen:
        seen.add(id(exc))
        part = type(exc).__name__
        status_code = getattr(exc, "status_code", None)
        if status_code is not None:
            part += f" (status {status_code})"
        if with_text:
            part += f": {exc}"
        parts.append(part)
        exc = exc.__cause__ or exc.__context__
    return " <- ".join(parts)


def _is_our_fault(exc):
    """Failures nobody fixes by rewording the message: the service is down, unreachable or
    misconfigured. Logged as errors with the traceback; rate limits and rejected requests
    only warn."""
    if isinstance(exc, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
        return True
    if isinstance(exc, anthropic.APIStatusError):
        return exc.status_code >= HTTP_SERVER_ERROR
    return isinstance(exc, anthropic.APIConnectionError)


def _to_assistant_error(exc):
    """Most specific first: the subclasses come before APIStatusError and the timeout
    before the connection error it extends."""
    if _is_our_fault(exc):
        # The messages are in the traceback, the line only names the chain.
        logger.error("Anthropic API error: %s", _describe(exc, with_text=False), exc_info=exc)
    else:
        logger.warning("Anthropic API error: %s", _describe(exc, with_text=True))
    if isinstance(exc, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
        return AssistantError(errors.AUTH, "The Anthropic API key was rejected.")
    if isinstance(exc, anthropic.RateLimitError):
        return AssistantError(errors.RATE_LIMITED, "Too many requests. Try again in a minute.")
    if isinstance(exc, anthropic.BadRequestError) and CONTEXT_ERROR.search(str(exc)):
        # Only a new conversation gets past it: the history never shrinks.
        return AssistantError(errors.THREAD_TOO_LONG, "The conversation is over the model's context window.")
    if isinstance(exc, anthropic.BadRequestError):
        return AssistantError(errors.API_ERROR, "The request to the model was rejected.")
    if isinstance(exc, anthropic.APIStatusError):
        if exc.status_code == HTTP_OVERLOADED:
            return AssistantError(errors.OVERLOADED, "The model is overloaded. Try again shortly.")
        if exc.status_code >= HTTP_SERVER_ERROR:
            return AssistantError(errors.UNAVAILABLE, "The model service is unavailable.")
        return AssistantError(errors.API_ERROR, f"The model returned an error ({exc.status_code}).")
    if isinstance(exc, anthropic.APITimeoutError):
        return AssistantError(errors.UNAVAILABLE, "The model took too long to answer.")
    if isinstance(exc, anthropic.APIConnectionError):
        return AssistantError(errors.UNAVAILABLE, "Could not reach the model service.")
    return AssistantError(errors.API_ERROR, "Unexpected error from the model service.")
