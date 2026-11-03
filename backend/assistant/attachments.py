"""Files in a conversation.

The checkpointed history only holds `attachment_ref` blocks, not the file: base64 there
would bloat the thread database. expand() builds the image and document blocks on a copy,
right before each request. The reference carries everything needed for that, so it keeps
working after the row is hidden, and the request stays byte-identical on every replay:
earlier turns must never change, or their thinking blocks stop being valid. That is also
why a missing file fails the turn instead of being replaced by a notice.

A file enters a thread through claim(), right before it is checkpointed. Once claimed its
bytes are kept for good: deleting it only hides it.
"""

import base64
import json

from django.core.files.storage import default_storage
from django.db import transaction

from tracker import attachments as uploads
from tracker.models import Attachment

REF = "attachment_ref"

# Keep in sync with frontend/src/components/assistant/attachments.ts (a test compares them).
MAX_PER_MESSAGE = 5
MAX_PDF_BYTES = 10_000_000
# The API takes 10 MB of base64 per image, which is 7.5 MB of raw bytes. Stay a little under.
MAX_IMAGE_BYTES = 7_000_000
# Every request replays every file of the thread. Under the API's 128 MB per request, and
# under 20 files, past which it applies a stricter limit to image dimensions.
MAX_THREAD_BYTES = 40_000_000
MAX_THREAD_FILES = 20


class Unavailable(Exception):
    """A file of the thread is gone from disk: every later request would fail too."""


class Unreadable(Exception):
    """A file of the thread could not be read this time. Retrying may work."""


class Invalid(Exception):
    """A file cannot be sent to the assistant."""


def read_problem(attachment):
    """Why the assistant cannot read this file, or None when it can."""
    media_type, size = attachment.media_type, attachment.size
    if media_type == uploads.PDF:
        return "This PDF is too large to read." if size > MAX_PDF_BYTES else None
    if media_type in uploads.IMAGES:
        return "This image is too large to read." if size > MAX_IMAGE_BYTES else None
    return "Only PDFs and images can be read."


def reference(attachment):
    return {
        "type": REF,
        "id": attachment.id,
        "name": attachment.original_name,
        "path": attachment.file.name,
        "media_type": attachment.media_type,
        "size": attachment.size,
    }


def resolve(ids):
    """References of the files to send with a message. Raises Invalid."""
    found = Attachment.objects.visible().in_bulk(set(ids))
    if set(ids) - set(found):
        raise Invalid("Unknown attachment.")
    for attachment in found.values():
        if problem := read_problem(attachment):
            raise Invalid(problem)
    return [reference(found[pk]) for pk in dict.fromkeys(ids)]


def claim(references):
    """Marks files as part of a thread, or raises Invalid if one was deleted meanwhile.

    The update only matches visible rows, and Attachment.remove() hides a row before it
    reads the flag, so a claim and a delete can never both think they won.
    """
    if not references:
        return
    ids = {r["id"] for r in references}
    with transaction.atomic():
        if Attachment.objects.visible().filter(pk__in=ids).update(sent_to_assistant=True) != len(ids):
            raise Invalid("Attachment deleted.")  # also undoes the rows that did match


def listing(references):
    """Tells the model the ids and names of a turn's files. Names are JSON-quoted with
    their angle brackets escaped, so one cannot add lines or tags of its own."""
    lines = [f"id {r['id']}: {_quoted(r['name'])} ({r['media_type']})" for r in references]
    return "<attachments>\n" + "\n".join(lines) + "\n</attachments>"


def _quoted(name):
    return json.dumps(name, ensure_ascii=False).replace("<", "\\u003c").replace(">", "\\u003e")


def _nested(block):
    content = block.get("content")
    return content if block.get("type") == "tool_result" and isinstance(content, list) else []


def _references(messages):
    for message in messages:
        content = message["content"]
        if message["role"] != "user" or not isinstance(content, list):
            continue
        for block in content:
            for item in (block, *_nested(block)):
                if item.get("type") == REF:
                    yield item


def referenced(messages):
    return list(_references(messages))


def total_bytes(messages):
    return sum(r["size"] for r in _references(messages))


def over_budget(messages):
    return len(referenced(messages)) > MAX_THREAD_FILES or total_bytes(messages) > MAX_THREAD_BYTES


def _load(ref):
    try:
        with default_storage.open(ref["path"], "rb") as file:
            data = file.read()
    except FileNotFoundError as exc:
        raise Unavailable(ref["path"]) from exc
    except OSError as exc:
        raise Unreadable(ref["path"]) from exc
    source = {
        "type": "base64",
        "media_type": ref["media_type"],
        "data": base64.standard_b64encode(data).decode(),
    }
    return {"type": "document" if ref["media_type"] == uploads.PDF else "image", "source": source}


def _expand_block(block):
    if block.get("type") == REF:
        return _load(block)
    if nested := _nested(block):
        return {**block, "content": [_expand_block(item) for item in nested]}
    return block


def expand(messages):
    """The history as the API must see it. A new list: the state is never changed."""
    return [
        {**m, "content": [_expand_block(b) for b in m["content"]]} if referenced([m]) else m
        for m in messages
    ]
