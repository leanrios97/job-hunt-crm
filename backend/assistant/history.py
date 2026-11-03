"""Reads (and deletes) threads in the LangGraph checkpointer, outside of a chat turn.

The conversations API and the backfill need the history without building the chat
service (which requires an API key), so they open their own short-lived connection to
the same SQLite file.
"""

import datetime as dt
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from django.conf import settings
from langgraph.checkpoint.sqlite import SqliteSaver

from . import attachments
from .graph import build_graph
from .leases import SQLITE_TIMEOUT_SECONDS

# The header build_user_message() puts before what the person typed.
_HEADER = re.compile(
    r"\A<page_context>\n(?P<context>.*?)\n</page_context>\n(?:<attachments>\n.*?\n</attachments>\n)?\n",
    re.DOTALL,
)
_ENTITY = re.compile(r"^entity: (?P<type>\w+) (?P<id>\d+)$", re.MULTILINE)


def db_path():
    return Path(settings.ASSISTANT_DB_PATH)


@contextmanager
def checkpointer():
    """A SqliteSaver on the assistant database, closed on exit."""
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=False, timeout=SQLITE_TIMEOUT_SECONDS)
    try:
        yield SqliteSaver(conn)
    finally:
        conn.close()


def _config(thread_id):
    return {"configurable": {"thread_id": thread_id}}


def _no_model(*args, **kwargs):  # pragma: no cover - reading never calls the model
    raise RuntimeError("Reading the history never calls the model.")


def messages(saver, thread_id):
    """The thread's Messages API history (empty when it has no checkpoint)."""
    graph = build_graph(_no_model, checkpointer=saver)
    return graph.get_state(_config(thread_id)).values.get("messages", [])


def thread_ids(saver):
    saver.setup()
    return [row[0] for row in saver.conn.execute("SELECT DISTINCT thread_id FROM checkpoints")]


def _checkpoint_time(saver, thread_id, order):
    saver.setup()
    row = saver.conn.execute(
        f"SELECT checkpoint_id FROM checkpoints WHERE thread_id = ? AND checkpoint_ns = '' "
        f"ORDER BY checkpoint_id {order} LIMIT 1",
        (thread_id,),
    ).fetchone()
    if row is None:
        return None
    found = saver.get_tuple({"configurable": {"thread_id": thread_id, "checkpoint_ns": "", "checkpoint_id": row[0]}})
    return dt.datetime.fromisoformat(found.checkpoint["ts"]) if found else None


def first_and_last_time(saver, thread_id):
    """When the thread's first and latest checkpoints were written (checkpoint ids sort by time)."""
    return _checkpoint_time(saver, thread_id, "ASC"), _checkpoint_time(saver, thread_id, "DESC")


def first_checkpoint_time(saver, thread_id):
    """When the thread's first checkpoint was written, with any checkpointer (or None).

    Walks every checkpoint of the thread, so it is only for the rare thread that has a
    history but no conversation row yet.
    """
    oldest = None
    for oldest in saver.list(_config(thread_id)):
        pass
    return dt.datetime.fromisoformat(oldest.checkpoint["ts"]) if oldest else None


def delete(saver, thread_id):
    saver.setup()
    saver.delete_thread(thread_id)


# --- Rendering --------------------------------------------------------------


def split_header(text):
    """(page context lines, what the person typed) of a user text block."""
    match = _HEADER.match(text)
    if not match:
        return "", text
    return match["context"], text[match.end():]


def page_entity(context_text):
    """{"type", "id"} from a page context header, or None."""
    match = _ENTITY.search(context_text)
    return {"type": match["type"], "id": int(match["id"])} if match else None


def _typed(message):
    """The text block the person typed, or None for tool results."""
    if message["role"] != "user" or not isinstance(message["content"], list):
        return None
    return next((b for b in message["content"] if b.get("type") == "text"), None)


def first_user_turn(history):
    """(typed text, page entity, file references) of the thread's first message, or None."""
    for message in history:
        block = _typed(message)
        if block is not None:
            context, text = split_header(block["text"])
            return text, page_entity(context), attachments.referenced([message])
    return None


def transcript(history):
    """What the person saw: their messages (with files) and the assistant's answers.

    Thinking, tool calls and tool results are left out. The assistant messages of one
    turn (one per model call) become a single answer.
    """
    rendered = []
    for message in history:
        if message["role"] == "user":
            block = _typed(message)
            if block is None:
                continue
            files = [
                {"id": ref["id"], "name": ref["name"], "media_type": ref["media_type"]}
                for ref in message["content"]
                if ref.get("type") == attachments.REF
            ]
            rendered.append({"role": "user", "text": split_header(block["text"])[1], "attachments": files})
            continue
        text = "\n\n".join(
            b["text"].strip() for b in message["content"] if b.get("type") == "text" and b.get("text", "").strip()
        )
        if not text:
            continue
        if rendered and rendered[-1]["role"] == "assistant":
            rendered[-1]["text"] = f"{rendered[-1]['text']}\n\n{text}"
        else:
            rendered.append({"role": "assistant", "text": text, "attachments": []})
    return rendered
