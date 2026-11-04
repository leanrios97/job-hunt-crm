"""Runs one user turn through the graph on a background worker and yields its events.

Events: {"type": "status", "tool"}, {"type": "token", "text"}, {"type": "error", "code",
"message"} (`message` is diagnostic only, see errors.py), always a final
{"type": "done", "mutated"}, and KEEPALIVE while nothing else happened for a while.

Why a worker thread: the HTTP response must keep writing (keepalives) while the model
thinks, so a dead client is noticed by the failing write. Closing the stream then sets
the turn's cancel flag, which the graph checks before every model call and every tool.
The worker owns every resource of the turn (thread lease, concurrency slot, DB
connections) and always releases them, whether the client stayed or not.

The worker also indexes the conversation (`index_turn`, conversations.record_turn in
production) once the turn's message is in a saved checkpoint, while it still holds the
lease: a turn turned away before that leaves no row, and a delete (which takes the same
lease) can never be followed by a late re-index of the thread it removed.

It also hands every billed attempt of the turn's model calls to `record_usage`, once,
after the turn (next to the last index check, before the lease is released), plus what
a call that failed mid-stream was billed before failing. Never fatal for the turn. In production that is the recorder the usage app
registers with set_usage_recorder at startup: the assistant never imports usage.
"""

import logging
import queue
import sqlite3
import threading
import time
from pathlib import Path

from django.conf import settings
from django.db import connections
from langgraph.checkpoint.sqlite import SqliteSaver

from tracker.models import local_today

from . import attachments, conversations, errors, llm
from .graph import TurnControl, TurnStopped, build_graph, tool_uses
from .history import first_checkpoint_time
from .leases import InMemoryLeases, SqliteLeases

logger = logging.getLogger(__name__)

KEEPALIVE_SECONDS = 15.0
TURN_DEADLINE_SECONDS = 240.0
# A lease outlives the longest possible turn, so it only expires after a crash.
LEASE_SECONDS = TURN_DEADLINE_SECONDS + 60.0
MAX_USER_TURNS = 40
# Turns running at once in one process. Each pins a request thread for its whole
# duration, so this keeps most of gunicorn's threads free for the rest of the app.
MAX_CONCURRENT_TURNS = 2
HTTP_CONFLICT = 409
HTTP_SERVICE_UNAVAILABLE = 503

KEEPALIVE = {"type": "keepalive"}
_END = object()

INTERRUPTED = (
    "The tool call was interrupted: it may or may not have completed. Verify the "
    "current state with a read tool before retrying it."
)


class TurnRejected(Exception):
    """The turn cannot start now; `status` is the HTTP status for the response."""

    def __init__(self, code, status, message):
        super().__init__(message)
        self.code = code
        self.status = status


def page_context_text(context, today):
    entity = context["entity"]
    lines = [
        f"route: {context['route']}",
        f"entity: {entity['type']} {entity['id']}" if entity else "entity: none",
        f"language: {context['language']}",
        f"today: {today.isoformat()}",
    ]
    return "<page_context>\n" + "\n".join(lines) + "\n</page_context>"


def build_user_message(history, text, context, today, references=()):
    """The new user turn, appended after `history` (which is never edited).

    If the previous turn stopped between a tool call and its result (the process died
    mid-turn), the API would reject the history, so the missing results come first.
    Files go before the text, and the text says which id is which.
    """
    content = []
    if history and history[-1]["role"] == "assistant":
        content = [
            {"type": "tool_result", "tool_use_id": block["id"], "content": INTERRUPTED, "is_error": True}
            for block in tool_uses(history[-1])
        ]
    content.extend(references)
    header = page_context_text(context, today)
    if references:
        header = f"{header}\n{attachments.listing(references)}"
    content.append({"type": "text", "text": f"{header}\n\n{text}"})
    return {"role": "user", "content": content}


def user_turns(history):
    """User messages the person typed (tool results also travel as user messages)."""
    return sum(
        1
        for m in history
        if m["role"] == "user" and any(b.get("type") == "text" for b in m["content"])
    )


class TurnStream:
    """Iterator over one turn's events; close() (the client went away) cancels the turn."""

    def __init__(self, events, control, keepalive_seconds, worker):
        self._events = events
        self._control = control
        self._keepalive_seconds = keepalive_seconds
        self._finished = False
        self.worker = worker

    def __iter__(self):
        return self

    def __next__(self):
        if self._finished:
            raise StopIteration
        try:
            item = self._events.get(timeout=self._keepalive_seconds)
        except queue.Empty:
            return KEEPALIVE
        if item is _END:
            self._finished = True
            raise StopIteration
        return item

    def close(self):
        if not self._finished:
            self._finished = True
            self._control.cancel.set()


class ChatService:
    def __init__(
        self,
        graph,
        *,
        leases=None,
        today=local_today,
        max_concurrent=MAX_CONCURRENT_TURNS,
        max_user_turns=MAX_USER_TURNS,
        deadline_seconds=TURN_DEADLINE_SECONDS,
        keepalive_seconds=KEEPALIVE_SECONDS,
        index_turn=None,
        record_usage=None,
    ):
        self.graph = graph
        # Called once per turn, after it, as record_usage(thread_id, calls): every billed
        # attempt of the turn's model calls.
        self.record_usage = record_usage
        # Called as index_turn(thread_id, text, context, references, history=, started_at=).
        self.index_turn = index_turn
        self.leases = leases or InMemoryLeases(ttl=LEASE_SECONDS)
        self.today = today
        self.max_user_turns = max_user_turns
        self.deadline_seconds = deadline_seconds
        self.keepalive_seconds = keepalive_seconds
        self._slots = threading.BoundedSemaphore(max_concurrent)

    def stream(self, thread_id, text, context, references=()):
        """Start the turn and return its TurnStream. Raises TurnRejected when busy."""
        if not self._slots.acquire(blocking=False):
            raise TurnRejected(errors.BUSY, HTTP_SERVICE_UNAVAILABLE, "Too many turns in progress.")
        try:
            token = self.leases.acquire(thread_id)
        except BaseException:
            self._slots.release()
            raise
        if token is None:
            self._slots.release()
            raise TurnRejected(errors.BUSY, HTTP_CONFLICT, "This thread is already running a turn.")

        control = TurnControl(deadline=time.monotonic() + self.deadline_seconds)
        events = queue.Queue()
        worker = threading.Thread(
            target=self._run,
            args=(thread_id, token, text, context, references, control, events.put),
            name=f"assistant-turn-{thread_id}",
            daemon=True,
        )
        worker.start()
        return TurnStream(events, control, self.keepalive_seconds, worker)

    def _run(self, thread_id, token, text, context, references, control, emit):
        started = time.monotonic()
        outcome = "ok"
        mutated = False
        steps = 0
        tokens = dict.fromkeys(llm.USAGE_FIELDS, 0)
        file_count = file_bytes = 0  # what the turn started with
        pending = []  # error events, sent only once the resources are released
        config = {"configurable": {"thread_id": thread_id}}
        history = None
        indexed = False
        billed = []  # every billed attempt of the turn, recorded once after it

        def fail(code, message):
            nonlocal outcome
            outcome = f"error:{code}"
            pending.append({"type": "error", "code": code, "message": message})

        def index_once_saved():
            nonlocal indexed
            if indexed or self.index_turn is None:
                return
            try:
                saved = self.graph.get_state(config).values.get("messages", [])
            except Exception:
                logger.exception("Could not read the saved history (thread %s)", thread_id)
                return
            if len(saved) > len(history):
                indexed = True
                self._index(thread_id, text, context, references, history)

        try:
            history = self.graph.get_state(config).values.get("messages", [])
            if user_turns(history) >= self.max_user_turns:
                fail(errors.THREAD_TOO_LONG, "Start a new conversation.")
                return
            message = build_user_message(history, text, context, self.today(), references)
            if attachments.over_budget([*history, message]):
                fail(errors.ATTACHMENTS_TOO_LARGE, "Too many files in this conversation.")
                return
            file_count = len(attachments.referenced([*history, message]))
            file_bytes = attachments.total_bytes([*history, message])
            # Last step before the checkpoint: nothing can turn this message away after it.
            attachments.claim(references)
            for mode, event in self.graph.stream(
                {"messages": [message], "steps": 0}, config, context=control, stream_mode=["custom", "checkpoints"]
            ):
                if mode == "checkpoints":
                    index_once_saved()
                    continue
                kind = event["type"]
                if kind == "mutated":
                    mutated = True
                elif kind == "usage":
                    steps += 1
                    for name in tokens:
                        tokens[name] += event.get(name) or 0
                    billed.extend(event.get("calls") or [])
                else:
                    if kind == "error":
                        outcome = f"error:{event['code']}"
                    emit(event)
        except attachments.Invalid as exc:
            fail(errors.ATTACHMENT_INVALID, str(exc))
        except TurnStopped as exc:
            if exc.code == errors.TIMEOUT:
                fail(errors.TIMEOUT, "The turn took too long.")
            else:
                outcome = "cancelled"
        except llm.AssistantError as exc:
            billed.extend(exc.calls)
            fail(exc.code, str(exc))
        except Exception:
            logger.exception("Assistant turn failed (thread %s)", thread_id)
            fail(errors.INTERNAL, "Something went wrong.")
        finally:
            # A checkpoint can land without its own event reaching us (the turn failed
            # while it was being saved): look once more while the lease is still held.
            if history is not None:
                index_once_saved()
            # One write per turn, never inside the stream loop: the recorder waits only
            # briefly for the database lock, so `done` is delayed by seconds at most.
            self._record(thread_id, billed)
            # Release before announcing `done`, so the client's next message finds the
            # thread free.
            self._release(thread_id, token)
            logger.info(
                "assistant turn thread=%s outcome=%s duration=%.1fs steps=%d files=%d file_bytes=%d %s",
                thread_id, outcome, time.monotonic() - started, steps, file_count, file_bytes,
                " ".join(f"{name}={value}" for name, value in tokens.items()),
            )
            for event in pending:
                emit(event)
            emit({"type": "done", "mutated": mutated})
            emit(_END)

    def _index(self, thread_id, text, context, references, history):
        """Indexes the conversation. Never fatal: the index is a convenience."""
        try:
            self.index_turn(
                thread_id,
                text,
                context,
                references,
                history=history,
                started_at=lambda: first_checkpoint_time(self.graph.checkpointer, thread_id),
            )
        except Exception:
            logger.exception("Could not index the assistant conversation (thread %s)", thread_id)

    def _record(self, thread_id, calls):
        """Stores what the turn's model calls used. Never fatal: cost tracking is a report."""
        if self.record_usage is None or not calls:
            return
        try:
            self.record_usage(thread_id, calls)
        except Exception:
            logger.exception("Could not record the assistant's usage (thread %s)", thread_id)

    def _release(self, thread_id, token):
        try:
            connections.close_all()
            self.leases.release(thread_id, token)
        except Exception:
            logger.exception("Could not release the assistant lease (thread %s)", thread_id)
        finally:
            self._slots.release()


_service = None
_service_lock = threading.Lock()
# Stores what a turn's model calls used. The usage app registers it at startup
# (usage.apps.UsageConfig.ready), so the assistant never imports the app reporting on it.
_usage_recorder = None


def set_usage_recorder(recorder):
    """Called as recorder(thread_id, calls) by every service built after this."""
    global _usage_recorder
    _usage_recorder = recorder


def usage_recorder():
    return _usage_recorder


def get_service():
    """The process-wide service, built once. Raises llm.LLMNotConfigured without a key.

    One SQLite connection shared by the request threads: SqliteSaver serializes access
    with its own lock, which is why check_same_thread is off.
    """
    global _service
    with _service_lock:
        if _service is None:
            client = llm.get_client()
            path = Path(settings.ASSISTANT_DB_PATH)
            path.parent.mkdir(parents=True, exist_ok=True)
            checkpointer = SqliteSaver(sqlite3.connect(path, check_same_thread=False))
            _service = ChatService(
                build_graph(llm.make_call_model(client), checkpointer=checkpointer),
                leases=SqliteLeases(path, ttl=LEASE_SECONDS),
                index_turn=conversations.record_turn,
                record_usage=_usage_recorder,
            )
        return _service


def reset_service():
    """Forget the built service (tests, or after changing the configuration)."""
    global _service
    with _service_lock:
        _service = None
