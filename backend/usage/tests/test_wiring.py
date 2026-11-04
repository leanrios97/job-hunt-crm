"""Dependency direction: usage knows the assistant, the assistant never imports usage."""

import re
from pathlib import Path

import assistant
from assistant import service
from usage.recording import record_calls

USAGE_IMPORT = re.compile(r"^\s*(from\s+usage[\s.]|import\s+usage\b)", re.MULTILINE)


def test_the_assistant_never_imports_usage():
    sources = Path(assistant.__file__).parent.rglob("*.py")
    offenders = [p.name for p in sources if "tests" not in p.parts and USAGE_IMPORT.search(p.read_text("utf-8"))]
    assert offenders == []


def test_usage_registers_its_recorder_with_the_assistant_at_startup():
    assert service.usage_recorder() is record_calls


def test_the_built_service_records_with_the_registered_recorder(tmp_path, monkeypatch, settings):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    settings.ASSISTANT_DB_PATH = tmp_path / "assistant.sqlite3"
    service.reset_service()
    try:
        assert service.get_service().record_usage is record_calls
    finally:
        service.reset_service()
