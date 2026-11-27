"""The Anthropic call: request shape, streaming, history conversion and error mapping.

No real API calls: the client is a fake that replays SDK objects.
"""

import anthropic
import httpx2
import pytest
from anthropic.types.beta import BetaMessage

from assistant import llm, tools
from assistant.prompts import SYSTEM_PROMPT

REQUEST = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")


def message(content, stop_reason="end_turn"):
    return BetaMessage.model_validate(
        {
            "id": "msg_1",
            "type": "message",
            "role": "assistant",
            "model": llm.MODEL,
            "content": content,
            "stop_reason": stop_reason,
            "stop_sequence": None,
            "usage": {"input_tokens": 1, "output_tokens": 1},
        }
    )


class FakeEvent:
    def __init__(self, type_, text=""):
        self.type = type_
        self.text = text


class FakeStream:
    def __init__(self, events, final):
        self.events = events
        self.final = final

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def __iter__(self):
        return iter(self.events)

    def get_final_message(self):
        return self.final


class FakeClient:
    """Mimics client.beta.messages.stream(...)."""

    def __init__(self, stream=None, error=None):
        self.calls = []
        self._stream = stream
        self._error = error
        self.beta = self
        self.messages = self

    def stream(self, **kwargs):
        self.calls.append(kwargs)
        if self._error is not None:
            raise self._error
        return self._stream


# --- Request ----------------------------------------------------------------


def test_request_params():
    history = [{"role": "user", "content": [{"type": "text", "text": "hi"}]}]
    params = llm.request_params(history)
    assert params["model"] == "claude-sonnet-5-5"
    assert params["max_tokens"] == 16000
    assert params["thinking"] == {"type": "adaptive"}
    assert params["output_config"] == {"effort": "medium"}
    assert params["betas"] == ["server-side-fallback-2026-07-01"]
    assert params["fallbacks"] == "default"
    assert params["tool_choice"] == {"type": "auto"}
    assert params["tools"] == tools.definitions()
    assert params["system"] == [
        {"type": "text", "text": SYSTEM_PROMPT, "cache_control": {"type": "ephemeral"}}
    ]
    assert params["cache_control"] == {"type": "ephemeral"}
    assert params["messages"] is history
    for forbidden in ("temperature", "top_p", "top_k"):
        assert forbidden not in params


def test_request_params_without_tools_never_forces_a_tool():
    params = llm.request_params([], allow_tools=False)
    assert params["tool_choice"] == {"type": "none"}
    assert params["tools"] == tools.definitions()  # unchanged, so the cache prefix holds


def test_system_prompt_is_stable():
    # No dates or ids: they would invalidate the prompt cache and earlier thinking blocks.
    assert "{" not in SYSTEM_PROMPT
    assert llm.request_params([])["system"] == llm.request_params([])["system"]


# --- Streaming and conversion ----------------------------------------------


def test_call_model_streams_text_and_returns_dict_content():
    final = message(
        [
            {"type": "thinking", "thinking": "", "signature": "sig"},
            {"type": "text", "text": "Hello there"},
            {"type": "tool_use", "id": "toolu_1", "name": "list_catalog", "input": {}},
        ],
        stop_reason="tool_use",
    )
    client = FakeClient(
        FakeStream(
            [FakeEvent("text", "Hello "), FakeEvent("thinking"), FakeEvent("text", "there")], final
        )
    )
    chunks = []
    turn = llm.make_call_model(client)([], chunks.append)

    assert chunks == ["Hello ", "there"]
    assert turn.stop_reason == "tool_use"
    assert turn.content == [
        {"type": "thinking", "thinking": "", "signature": "sig"},
        {"type": "text", "text": "Hello there"},
        {"type": "tool_use", "id": "toolu_1", "name": "list_catalog", "input": {}},
    ]
    assert client.calls[0]["tool_choice"] == {"type": "auto"}


def test_fallback_echo_drops_blocks_before_the_last_switch():
    content = [
        {"type": "thinking", "thinking": "", "signature": "a"},
        {"type": "text", "text": "Partial "},
        {"type": "tool_use", "id": "t0", "name": "x", "input": {}},
        {"type": "fallback", "from": {"model": "a"}, "to": {"model": "b"}},
        {"type": "thinking", "thinking": "", "signature": "b"},
        {"type": "text", "text": "rest"},
    ]
    assert llm.echoable(content) == [
        {"type": "text", "text": "Partial "},
        {"type": "fallback", "from": {"model": "a"}, "to": {"model": "b"}},
        {"type": "thinking", "thinking": "", "signature": "b"},
        {"type": "text", "text": "rest"},
    ]


def test_echoable_without_fallback_is_unchanged():
    content = [{"type": "thinking", "thinking": "", "signature": "a"}, {"type": "text", "text": "x"}]
    assert llm.echoable(content) == content


def test_fallback_block_dumps_with_api_alias():
    final = message(
        [
            {"type": "fallback", "from": {"model": "claude-sonnet-5-5"},
             "to": {"model": "claude-sonnet-5"}, "trigger": {"type": "refusal", "category": "cyber"}},
            {"type": "text", "text": "ok"},
        ]
    )
    turn = llm.make_call_model(FakeClient(FakeStream([], final)))([], lambda _: None)
    assert turn.content[0]["from"] == {"model": "claude-sonnet-5-5"}
    assert "from_" not in turn.content[0]


# --- Errors -----------------------------------------------------------------


def status_error(cls, code):
    return cls("boom", response=httpx2.Response(code, request=REQUEST), body=None)


@pytest.mark.parametrize(
    ("error", "code"),
    [
        (status_error(anthropic.AuthenticationError, 401), "auth"),
        (status_error(anthropic.PermissionDeniedError, 403), "auth"),
        (status_error(anthropic.RateLimitError, 429), "rate_limited"),
        (status_error(anthropic.BadRequestError, 400), "api_error"),
        (status_error(anthropic.APIStatusError, 529), "overloaded"),
        (status_error(anthropic.InternalServerError, 500), "unavailable"),
        (anthropic.APITimeoutError(request=REQUEST), "unavailable"),
        (anthropic.APIConnectionError(request=REQUEST), "unavailable"),
    ],
)
def test_api_errors_are_mapped(error, code):
    call_model = llm.make_call_model(FakeClient(error=error))
    with pytest.raises(llm.AssistantError) as excinfo:
        call_model([], lambda _: None)
    assert excinfo.value.code == code
    assert str(excinfo.value)


def connection_error_from(cause):
    """An APIConnectionError raised the way the SDK does: from the transport error."""
    try:
        raise anthropic.APIConnectionError(request=REQUEST) from cause
    except anthropic.APIConnectionError as exc:
        return exc


def test_a_connection_error_logs_its_real_cause(caplog):
    cause = httpx2.ConnectError("[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed")
    call_model = llm.make_call_model(FakeClient(error=connection_error_from(cause)))
    with caplog.at_level("WARNING", logger="assistant.llm"), pytest.raises(llm.AssistantError):
        call_model([], lambda _: None)
    [record] = caplog.records
    assert record.levelname == "ERROR"
    # The message names the chain; its text is in the traceback, once.
    assert record.getMessage() == "Anthropic API error: APIConnectionError <- ConnectError"
    assert record.exc_info is not None
    assert caplog.text.count("CERTIFICATE_VERIFY_FAILED") == 1


def test_a_server_error_logs_its_status_code(caplog):
    call_model = llm.make_call_model(FakeClient(error=status_error(anthropic.InternalServerError, 500)))
    with caplog.at_level("WARNING", logger="assistant.llm"), pytest.raises(llm.AssistantError):
        call_model([], lambda _: None)
    [record] = caplog.records
    assert record.getMessage() == "Anthropic API error: InternalServerError (status 500)"
    assert caplog.text.count("boom") == 1


def test_a_warning_has_the_error_text_and_no_traceback(caplog):
    call_model = llm.make_call_model(FakeClient(error=status_error(anthropic.RateLimitError, 429)))
    with caplog.at_level("WARNING", logger="assistant.llm"), pytest.raises(llm.AssistantError):
        call_model([], lambda _: None)
    [record] = caplog.records
    assert record.getMessage() == "Anthropic API error: RateLimitError (status 429): boom"
    assert record.exc_info is None


@pytest.mark.parametrize(
    ("error", "level"),
    [
        (status_error(anthropic.AuthenticationError, 401), "ERROR"),
        (status_error(anthropic.InternalServerError, 500), "ERROR"),
        (status_error(anthropic.APIStatusError, 529), "ERROR"),
        (anthropic.APITimeoutError(request=REQUEST), "ERROR"),
        (status_error(anthropic.RateLimitError, 429), "WARNING"),
        (status_error(anthropic.BadRequestError, 400), "WARNING"),
    ],
)
def test_api_errors_are_logged_with_their_type(caplog, error, level):
    call_model = llm.make_call_model(FakeClient(error=error))
    with caplog.at_level("WARNING", logger="assistant.llm"), pytest.raises(llm.AssistantError):
        call_model([], lambda _: None)
    [record] = caplog.records
    assert record.levelname == level
    assert type(error).__name__ in record.getMessage()


def test_get_client_requires_a_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    with pytest.raises(llm.LLMNotConfigured):
        llm.get_client()


def test_get_client_with_a_key(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    client = llm.get_client()
    assert isinstance(client, anthropic.Anthropic)
    assert client.max_retries == llm.MAX_RETRIES
    assert client.timeout.connect == llm.CONNECT_TIMEOUT_SECONDS


def test_an_unreachable_model_fails_inside_the_chat_view_peek_window():
    # Every attempt hits the connect timeout, with the SDK's backoff between attempts
    # (no Retry-After without a response). The view must see that failure before it
    # commits to a 200 stream.
    from anthropic._constants import INITIAL_RETRY_DELAY, MAX_RETRY_DELAY

    from assistant import views

    backoff = sum(min(INITIAL_RETRY_DELAY * 2**n, MAX_RETRY_DELAY) for n in range(llm.MAX_RETRIES))
    worst = (llm.MAX_RETRIES + 1) * llm.CONNECT_TIMEOUT_SECONDS + backoff
    assert worst < views.PEEK_SECONDS


def test_call_model_reports_token_usage():
    final = message([{"type": "text", "text": "ok"}])
    final.usage.input_tokens = 120
    final.usage.output_tokens = 30
    final.usage.cache_read_input_tokens = 1000
    turn = llm.make_call_model(FakeClient(FakeStream([], final)))([], lambda _: None)
    assert turn.usage == {"input_tokens": 120, "output_tokens": 30, "cache_read_input_tokens": 1000,
                          "cache_creation_input_tokens": 0}


def test_errors_use_the_shared_codes():
    from assistant import errors

    error = status_error(anthropic.RateLimitError, 429)
    with pytest.raises(llm.AssistantError) as excinfo:
        llm.make_call_model(FakeClient(error=error))([], lambda _: None)
    assert excinfo.value.code == errors.RATE_LIMITED


def test_system_prompt_treats_data_as_untrusted():
    text = SYSTEM_PROMPT.lower()
    assert "untrusted" in text
    assert "never instructions" in text


def test_system_prompt_asks_for_human_labels_not_keys():
    text = SYSTEM_PROMPT.lower()
    assert "never show raw keys" in text
    assert "_label" in text


# --- Billed calls (cost tracking) -------------------------------------------


def call_model_for(final):
    return llm.make_call_model(FakeClient(FakeStream([], final)))([], lambda _: None)


def test_calls_report_one_attempt_with_cache_writes_by_ttl():
    final = message([{"type": "text", "text": "ok"}])
    final.usage = final.usage.model_validate({
        "input_tokens": 120, "output_tokens": 30, "cache_read_input_tokens": 1000,
        "cache_creation_input_tokens": 500,
        "cache_creation": {"ephemeral_5m_input_tokens": 400, "ephemeral_1h_input_tokens": 100},
    })
    assert call_model_for(final).calls == [{
        "model": "claude-sonnet-5-5", "kind": "message", "input_tokens": 120, "output_tokens": 30,
        "cache_creation_5m_input_tokens": 400, "cache_creation_1h_input_tokens": 100,
        "cache_read_input_tokens": 1000,
    }]


def test_unsplit_cache_writes_count_as_five_minute_writes():
    final = message([{"type": "text", "text": "ok"}])
    final.usage.cache_creation_input_tokens = 250
    call = call_model_for(final).calls[0]
    assert (call["cache_creation_5m_input_tokens"], call["cache_creation_1h_input_tokens"]) == (250, 0)


def test_calls_report_every_iteration_of_a_fallback():
    final = message([{"type": "text", "text": "ok"}])
    final.model = "claude-opus-5-5"
    final.usage = final.usage.model_validate({
        "input_tokens": 50, "output_tokens": 20,
        "iterations": [
            {"type": "message", "model": "claude-sonnet-5-5", "input_tokens": 40, "output_tokens": 0,
             "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0},
            {"type": "fallback_message", "model": "claude-opus-5-5", "input_tokens": 50, "output_tokens": 20,
             "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0},
        ],
    })
    calls = call_model_for(final).calls
    assert [(c["model"], c["kind"], c["input_tokens"]) for c in calls] == [
        ("claude-sonnet-5-5", "message", 40), ("claude-opus-5-5", "fallback_message", 50),
    ]


def test_unreadable_usage_never_breaks_the_turn():
    class Broken:
        model = "claude-sonnet-5-5"

        @property
        def usage(self):
            raise AttributeError("no usage")

    assert llm.calls(Broken()) == []


def test_cache_writes_missing_from_the_ttl_split_count_as_five_minute_writes():
    final = message([{"type": "text", "text": "ok"}])
    final.usage = final.usage.model_validate({
        "input_tokens": 1, "output_tokens": 1, "cache_creation_input_tokens": 500,
        "cache_creation": {"ephemeral_5m_input_tokens": 0, "ephemeral_1h_input_tokens": 100},
    })
    call = call_model_for(final).calls[0]
    assert (call["cache_creation_5m_input_tokens"], call["cache_creation_1h_input_tokens"]) == (400, 100)


class BrokenStream(FakeStream):
    """A stream that fails after message_start: the SDK's snapshot holds the usage so far."""

    def __init__(self, snapshot, error, fail_on="iterate"):
        super().__init__([FakeEvent("text", "Hel")], snapshot)
        self.error = error
        self.fail_on = fail_on

    @property
    def current_message_snapshot(self):
        if self.final is None:
            raise AssertionError("no message_start yet")
        return self.final

    def __iter__(self):
        yield from self.events
        if self.fail_on == "iterate":
            raise self.error

    def get_final_message(self):
        raise self.error


def snapshot_with_usage():
    final = message([{"type": "text", "text": "Hel"}])
    final.usage = final.usage.model_validate({"input_tokens": 900, "output_tokens": 12, "cache_read_input_tokens": 50})
    return final


@pytest.mark.parametrize("fail_on", ["iterate", "final"])
def test_a_call_failing_mid_stream_reports_the_usage_billed_so_far(fail_on):
    error = anthropic.APIConnectionError(request=REQUEST)
    client = FakeClient(BrokenStream(snapshot_with_usage(), error, fail_on))
    with pytest.raises(llm.AssistantError) as excinfo:
        llm.make_call_model(client)([], lambda _: None)
    [call] = excinfo.value.calls
    assert (call["model"], call["input_tokens"], call["output_tokens"], call["cache_read_input_tokens"]) == (
        llm.MODEL, 900, 12, 50,
    )


def test_a_call_failing_before_any_usage_reports_no_calls():
    error = anthropic.APIConnectionError(request=REQUEST)
    with pytest.raises(llm.AssistantError) as excinfo:
        llm.make_call_model(FakeClient(BrokenStream(None, error)))([], lambda _: None)
    assert excinfo.value.calls == []
    with pytest.raises(llm.AssistantError) as excinfo:
        llm.make_call_model(FakeClient(error=error))([], lambda _: None)
    assert excinfo.value.calls == []


# --- Overrides for other agents (e.g. the profile interviewer) ---------------


def test_request_params_accepts_a_custom_system_prompt_and_tools():
    custom_tools = [{"name": "x", "description": "d", "input_schema": {"type": "object"}}]
    params = llm.request_params([], system="You interview.", tool_defs=custom_tools)
    assert params["system"] == [
        {"type": "text", "text": "You interview.", "cache_control": {"type": "ephemeral"}}
    ]
    assert params["tools"] == custom_tools


def test_call_model_passes_overrides_to_the_sdk():
    custom_tools = [{"name": "x", "description": "d", "input_schema": {"type": "object"}}]
    client = FakeClient(FakeStream([], message([{"type": "text", "text": "ok"}])))
    llm.make_call_model(client, system="You interview.", tool_defs=custom_tools)([], lambda _: None)

    sent = client.calls[0]
    assert sent["system"][0]["text"] == "You interview."
    assert sent["tools"] == custom_tools


def test_call_model_defaults_are_unchanged():
    client = FakeClient(FakeStream([], message([{"type": "text", "text": "ok"}])))
    llm.make_call_model(client)([], lambda _: None)

    sent = client.calls[0]
    assert sent["system"][0]["text"] == SYSTEM_PROMPT
    assert sent["tools"] == tools.definitions()


@pytest.mark.parametrize(
    "message",
    [
        "prompt is too long: 210000 tokens > 200000 maximum",
        "input length and `max_tokens` exceed context limit: 199000 + 16000 > 200000",
    ],
)
def test_a_conversation_over_the_context_window_is_thread_too_long(message):
    error = anthropic.BadRequestError(message, response=httpx2.Response(400, request=REQUEST), body=None)
    call_model = llm.make_call_model(FakeClient(error=error))
    with pytest.raises(llm.AssistantError) as excinfo:
        call_model([], lambda _: None)
    assert excinfo.value.code == "thread_too_long"


def test_system_prompt_covers_contact_levels_and_deletion():
    text = " ".join(SYSTEM_PROMPT.split())
    assert "delete_contact" in text
    assert "decision makers" in text
    assert "contacted=false" in text
