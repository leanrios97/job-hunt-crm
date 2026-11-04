"""Storing what each Claude call used."""

import logging

import pytest
from django.db import OperationalError, connection

from assistant.models import Conversation
from usage import recording
from usage.models import THREAD_ID_MAX_LENGTH, UsageRecord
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


def test_one_row_per_call_keyed_by_its_thread():
    fallback = {**CALL, "model": "claude-opus-5-5", "kind": "fallback_message"}
    record_calls("t1", [CALL, fallback])
    rows = list(UsageRecord.objects.order_by("id"))
    assert [(r.model, r.kind, r.thread_id) for r in rows] == [
        ("claude-sonnet-5-5", "message", "t1"), ("claude-opus-5-5", "fallback_message", "t1"),
    ]
    assert (rows[0].input_tokens, rows[0].cache_creation_input_tokens, rows[0].cache_read_input_tokens) == (
        120, 400, 1000,
    )


def test_deleting_the_conversation_keeps_the_usage():
    Conversation.objects.create(thread_id="t1", title="Hi")
    record_calls("t1", [CALL])
    Conversation.objects.all().delete()
    assert UsageRecord.objects.get().thread_id == "t1"


def test_recording_failure_is_logged_not_raised(monkeypatch, caplog):
    def broken(*args, **kwargs):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(UsageRecord.objects, "bulk_create", broken)
    with caplog.at_level(logging.WARNING, logger="usage.recording"):
        assert record_calls("t1", [CALL]) == []
    assert "Could not record Claude usage" in caplog.text


def test_nothing_to_record():
    assert record_calls("t1", []) == []
    assert not UsageRecord.objects.exists()


def busy_timeout():
    with connection.cursor() as cursor:
        cursor.execute("PRAGMA busy_timeout")
        return cursor.fetchone()[0]


def test_the_write_waits_for_the_database_lock_briefly_then_restores_the_wait(monkeypatch):
    before = busy_timeout()
    seen = []
    original = UsageRecord.objects.bulk_create

    def spy(records):
        seen.append(busy_timeout())
        return original(records)

    monkeypatch.setattr(UsageRecord.objects, "bulk_create", spy)
    record_calls("t1", [CALL])
    assert seen == [int(recording.LOCK_WAIT_SECONDS * 1000)] and recording.LOCK_WAIT_SECONDS <= 2
    assert busy_timeout() == before


def test_a_lost_write_logs_what_it_held_so_it_can_be_rebuilt(monkeypatch, caplog):
    def locked(*args, **kwargs):
        raise OperationalError("database is locked")

    monkeypatch.setattr(UsageRecord.objects, "bulk_create", locked)
    with caplog.at_level(logging.WARNING, logger="usage.recording"):
        record_calls("thread-42", [CALL])
    [entry] = [r for r in caplog.records if r.name == "usage.recording"]
    assert entry.levelno == logging.WARNING
    message = entry.getMessage()
    assert "thread-42" in message and "claude-sonnet-5-5" in message and "'input_tokens': 120" in message


def test_an_overlong_thread_id_is_cut_to_the_column():
    record_calls("x" * 100, [CALL])
    assert UsageRecord.objects.get().thread_id == "x" * THREAD_ID_MAX_LENGTH


def test_a_model_without_a_price_is_warned_about_once_per_process(monkeypatch, caplog):
    monkeypatch.setattr(recording, "_checked_models", set())
    with caplog.at_level(logging.WARNING, logger="usage.recording"):
        record_calls("t1", [{**CALL, "model": "claude-opus-5-6"}, CALL])
        record_calls("t2", [{**CALL, "model": "claude-opus-5-6"}])
    warnings = [r.getMessage() for r in caplog.records if r.name == "usage.recording"]
    assert len(warnings) == 1 and "claude-opus-5-6" in warnings[0]
    assert UsageRecord.objects.filter(model="claude-opus-5-6").count() == 2
