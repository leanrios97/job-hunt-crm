"""Storing what each Claude call used."""

import logging

import pytest

from assistant.models import Conversation
from usage.models import UsageRecord
from usage.recording import record_calls

pytestmark = pytest.mark.django_db

CALL = {
    "model": "claude-sonnet-5-5",
    "kind": "message",
    "input_tokens": 120,
    "output_tokens": 30,
    "cache_creation_5m_input_tokens": 400,
    "cache_creation_1h_input_tokens": 0,
    "cache_read_input_tokens": 1000,
}


def test_one_row_per_call_linked_to_its_conversation():
    conversation = Conversation.objects.create(thread_id="t1", title="Hi")
    fallback = {**CALL, "model": "claude-opus-5-5", "kind": "fallback_message"}
    record_calls("t1", [CALL, fallback])
    rows = list(UsageRecord.objects.order_by("id"))
    assert [(r.model, r.kind) for r in rows] == [
        ("claude-sonnet-5-5", "message"), ("claude-opus-5-5", "fallback_message"),
    ]
    assert rows[0].conversation == conversation and rows[0].thread_id == "t1"
    assert (rows[0].input_tokens, rows[0].cache_creation_input_tokens, rows[0].cache_read_input_tokens) == (
        120, 400, 1000,
    )


def test_a_thread_without_a_conversation_row_keeps_its_id():
    record_calls("t-new", [CALL])
    row = UsageRecord.objects.get()
    assert row.thread_id == "t-new" and row.conversation is None


def test_deleting_the_conversation_keeps_the_usage():
    Conversation.objects.create(thread_id="t1", title="Hi")
    record_calls("t1", [CALL])
    Conversation.objects.all().delete()
    assert UsageRecord.objects.get().thread_id == "t1"


def test_recording_failure_is_logged_not_raised(monkeypatch, caplog):
    def broken(*args, **kwargs):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(UsageRecord.objects, "bulk_create", broken)
    with caplog.at_level(logging.ERROR, logger="usage.recording"):
        assert record_calls("t1", [CALL]) == []
    assert "Could not record Claude usage" in caplog.text


def test_nothing_to_record():
    assert record_calls("t1", []) == []
    assert not UsageRecord.objects.exists()
