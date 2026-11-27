import itertools
import json
import time

from django.http import StreamingHttpResponse
from rest_framework import serializers, status
from rest_framework.decorators import api_view, parser_classes, renderer_classes
from rest_framework.exceptions import ParseError, UnsupportedMediaType
from rest_framework.parsers import JSONParser
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from config.origin import origin_allowed

from . import attachments, errors
from .llm import LLMNotConfigured
from .service import KEEPALIVE, TurnRejected, get_service

ENTITY_TYPES = ("application", "prospect", "company", "contact", "cv_variant", "content_project", "content_piece")
# Keep in sync with frontend/src/modules/assistant/model/limits.ts (a test compares them).
MAX_MESSAGE_LENGTH = 10000


class EntitySerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=ENTITY_TYPES)
    id = serializers.IntegerField(min_value=1)


class PageContextSerializer(serializers.Serializer):
    """The screen the user is on. These field defaults are the only page-context defaults."""

    route = serializers.CharField(max_length=300, allow_blank=True, default="/")
    entity = EntitySerializer(allow_null=True, required=False, default=None)
    language = serializers.ChoiceField(choices=("es", "en"), default="en")


class ChatRequestSerializer(serializers.Serializer):
    thread_id = serializers.UUIDField()
    message = serializers.CharField(max_length=MAX_MESSAGE_LENGTH, allow_blank=True)
    context = PageContextSerializer(required=False)
    attachment_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        max_length=attachments.MAX_PER_MESSAGE,
        required=False,
        default=list,
    )

    def validate(self, attrs):
        if not attrs["message"] and not attrs["attachment_ids"]:
            raise serializers.ValidationError({"message": "Send some text or a file."})
        if "context" not in attrs:
            defaults = PageContextSerializer(data={})
            defaults.is_valid(raise_exception=True)
            attrs["context"] = dict(defaults.validated_data)
        return attrs


class ChatThrottle(AnonRateThrottle):
    """Per-client limit on assistant turns (rate in REST_FRAMEWORK, scope "assistant")."""

    scope = "assistant"


class EventStreamRenderer(JSONRenderer):
    """Lets content negotiation accept `Accept: text/event-stream` (what the browser
    sends) instead of answering 406. The stream itself bypasses renderers; this only
    renders the JSON errors returned before it starts."""

    media_type = "text/event-stream"
    format = "event-stream"


def sse(event):
    if event is KEEPALIVE:
        # A comment line: keeps proxies from timing out, and makes a write fail (and the
        # turn stop) once the client is gone. EventSource-style parsers ignore it.
        return ": keepalive\n\n"
    return f"event: {event['type']}\ndata: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"


class SseBody:
    """The response body. Django calls close() when the response ends, including when
    the client went away, and that cancels the turn."""

    def __init__(self, events, head=(), iterator=None):
        self._events = events
        # `head`: events already taken from `iterator` (the turn's own) before the response.
        self._iterator = itertools.chain(head, iterator if iterator is not None else iter(events))

    def __iter__(self):
        return self

    def __next__(self):
        return sse(next(self._iterator))

    def close(self):
        close = getattr(self._events, "close", None)
        if close is not None:
            close()


def _error(code, detail, http_status, headers=None):
    return Response({"detail": detail, "code": code}, status=http_status, headers=headers)


# --- Pieces shared with other chat endpoints (e.g. the profile interview) ----


def refuse(request):
    """The error response for a cross-site or throttled chat request, or None to go on."""
    if not origin_allowed(request):
        return _error(errors.FORBIDDEN, "Cross-site request refused.", status.HTTP_403_FORBIDDEN)
    throttle = ChatThrottle()
    if not throttle.allow_request(request, None):
        wait = throttle.wait()
        headers = {"Retry-After": str(int(wait))} if wait else None
        return _error(errors.RATE_LIMITED, "Too many messages.", status.HTTP_429_TOO_MANY_REQUESTS, headers)
    return None


def parse(serializer_class, request):
    """(validated data, None), or (None, the error response) for a bad body."""
    try:
        payload = serializer_class(data=request.data)
    except UnsupportedMediaType:
        # Only JSON: a form can be posted cross-site without a CORS preflight.
        return None, _error(errors.FORBIDDEN, "Send JSON.", status.HTTP_415_UNSUPPORTED_MEDIA_TYPE)
    except ParseError:
        return None, _error(errors.INVALID_REQUEST, "Malformed JSON.", status.HTTP_400_BAD_REQUEST)
    if not payload.is_valid():
        message_errors = payload.errors.get("message", [])
        code = errors.TOO_LONG if any(e.code == "max_length" for e in message_errors) else errors.INVALID_REQUEST
        if "attachment_ids" in payload.errors:
            code = errors.ATTACHMENT_INVALID
        return None, Response({**payload.errors, "code": code}, status=status.HTTP_400_BAD_REQUEST)
    return payload.validated_data, None


def resolve_attachments(ids):
    """(file references, None), or (None, the error response)."""
    try:
        return attachments.resolve(ids), None
    except attachments.Invalid as exc:
        return None, _error(errors.ATTACHMENT_INVALID, str(exc), status.HTTP_400_BAD_REQUEST)


def event_stream(events, head=(), iterator=None):
    response = StreamingHttpResponse(SseBody(events, head, iterator), content_type="text/event-stream")
    response["Cache-Control"] = "no-cache"
    # nginx: pass each event through as soon as it is written.
    response["X-Accel-Buffering"] = "no"
    return response


# Error events that mean the turn could not run (the model service is down, unreachable,
# misconfigured or throttling us, or the backend broke). When one comes before any output,
# the response carries this status instead of a 200 stream, so monitoring sees it. Other
# errors (a full conversation, a refused file, a truncated answer) are outcomes of a turn
# that ran, and stay events of the stream.
FAILURE_STATUS = {
    errors.UNAVAILABLE: status.HTTP_503_SERVICE_UNAVAILABLE,
    errors.OVERLOADED: status.HTTP_503_SERVICE_UNAVAILABLE,
    # Our key was rejected: the service is unavailable, the user's request is fine.
    errors.AUTH: status.HTTP_503_SERVICE_UNAVAILABLE,
    errors.RATE_LIMITED: status.HTTP_429_TOO_MANY_REQUESTS,
    errors.API_ERROR: status.HTTP_502_BAD_GATEWAY,
    errors.TIMEOUT: status.HTTP_504_GATEWAY_TIMEOUT,
    errors.INTERNAL: status.HTTP_500_INTERNAL_SERVER_ERROR,
}


# How long a turn may go without output before its 200 stream starts. Covers an
# unreachable API with every retry (llm.MAX_RETRIES; a test checks the budget). Headers
# only, so it stays far below nginx's 300s proxy_read_timeout; gunicorn's gthread
# --timeout does not bound a request (see the Dockerfile).
PEEK_SECONDS = 45.0


def _is_failure(event):
    return event is not KEEPALIVE and event["type"] == "error" and event["code"] in FAILURE_STATUS


def _close(events):
    close = getattr(events, "close", None)
    if close is not None:
        close()


def _peek(iterator, deadline):
    """(the events taken, whether the turn failed before any output).

    Stops at the first output (the stream starts with it), at a keepalive past `deadline`
    (the model is thinking), or at `done` after failures only. Once a failure is seen,
    keepalives are skipped whatever the time: only `done` follows it.
    """
    head = []
    failed = False
    for event in iterator:
        if event is KEEPALIVE:
            if failed or time.monotonic() < deadline:
                continue  # nothing was sent yet, so there is no connection to keep alive
            head.append(event)
            return head, False
        head.append(event)
        if event["type"] == "done":
            return head, failed
        if not _is_failure(event):
            return head, False
        failed = True
    return head, False


def turn_response(events):
    """The response of a started turn: a JSON error if it failed before any output, else
    its SSE stream.

    Waits up to PEEK_SECONDS for the first output: a model that cannot be reached fails
    within it (llm.MAX_RETRIES), a model still thinking past it gets the stream started
    with a keepalive. A failure after that stays an error event (the 200 is already
    sent). The JSON error has the event's code and message, plus `mutated` (from the
    turn's `done`): the turn was saved even though it failed.
    """
    try:
        iterator = iter(events)
        head, failed = _peek(iterator, time.monotonic() + PEEK_SECONDS)
    except BaseException:
        _close(events)
        raise
    if not failed:
        return event_stream(events, head, iterator)
    _close(events)
    failure = head[0]
    return Response(
        {"detail": failure["message"], "code": failure["code"], "mutated": head[-1]["mutated"]},
        status=FAILURE_STATUS[failure["code"]],
    )


@api_view(["POST"])
@parser_classes([JSONParser])
@renderer_classes([JSONRenderer, EventStreamRenderer])
def chat(request):
    """Run one assistant turn and stream it as Server-Sent Events.

    Events: status (a tool started), token (answer text), error, and a final done whose
    `mutated` tells the UI to refetch; comment lines are keepalives. Errors before the
    stream starts are JSON with a `code` from assistant/errors.py, and so is a turn that
    failed before any output (see turn_response), with `mutated` added.
    """
    refused = refuse(request)
    if refused is not None:
        return refused
    data, invalid = parse(ChatRequestSerializer, request)
    if invalid is not None:
        return invalid

    try:
        service = get_service()
    except LLMNotConfigured as exc:
        return _error(errors.NOT_CONFIGURED, str(exc), status.HTTP_503_SERVICE_UNAVAILABLE)
    references, invalid = resolve_attachments(data["attachment_ids"])
    if invalid is not None:
        return invalid
    thread_id = str(data["thread_id"])
    try:
        events = service.stream(thread_id, data["message"], data["context"], references)
    except TurnRejected as exc:
        return _error(exc.code, str(exc), exc.status)
    # The worker indexes the conversation once the message is checkpointed (service.py).
    return turn_response(events)
