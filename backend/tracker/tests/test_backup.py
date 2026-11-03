import re
import sqlite3

import pytest
from django.core.management import CommandError, call_command

from tracker.management.commands import backup_db

BACKUP_NAME = re.compile(r"^db-\d{8}-\d{6}\.sqlite3$")


@pytest.fixture
def source_db(tmp_path):
    """A small SQLite file standing in for the live database (never the real one)."""
    path = tmp_path / "live" / "db.sqlite3"
    path.parent.mkdir()
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE item (id INTEGER PRIMARY KEY, name TEXT)")
    con.executemany("INSERT INTO item (name) VALUES (?)", [("a",), ("b",), ("c",)])
    con.commit()
    con.close()
    return path


@pytest.fixture
def backup_dir(tmp_path):
    return tmp_path / "backups"


def run_backup(source, backup_dir, keep=14):
    call_command(
        "backup_db", source=str(source), backup_dir=str(backup_dir), keep=keep
    )


def backups_in(directory):
    return sorted(p.name for p in directory.iterdir() if BACKUP_NAME.match(p.name))


def test_creates_backup_with_same_data(source_db, backup_dir):
    run_backup(source_db, backup_dir)

    [name] = backups_in(backup_dir)
    con = sqlite3.connect(backup_dir / name)
    try:
        rows = con.execute("SELECT name FROM item ORDER BY id").fetchall()
        assert con.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    finally:
        con.close()
    assert rows == [("a",), ("b",), ("c",)]


def test_backup_file_name_pattern_and_no_temp_left(source_db, backup_dir):
    run_backup(source_db, backup_dir)

    names = [p.name for p in backup_dir.iterdir()]
    assert len(names) == 1
    assert BACKUP_NAME.match(names[0])


def test_backup_does_not_modify_source(source_db, backup_dir):
    before = source_db.read_bytes()
    run_backup(source_db, backup_dir)
    assert source_db.read_bytes() == before


def test_integrity_failure_removes_file_and_errors(source_db, backup_dir, monkeypatch):
    monkeypatch.setattr(backup_db, "integrity_check", lambda path: "*** corrupted page")

    with pytest.raises(CommandError, match="integrity"):
        run_backup(source_db, backup_dir)

    assert list(backup_dir.iterdir()) == []


def test_retention_keeps_newest_and_ignores_unrelated_files(source_db, backup_dir):
    backup_dir.mkdir()
    old = [
        "db-20200101-000000.sqlite3",
        "db-20200102-000000.sqlite3",
        "db-20200103-000000.sqlite3",
        "db-20200104-000000.sqlite3",
    ]
    unrelated = ["db.sqlite3", "notes.txt", "db-manual.sqlite3", "db-20200101-000000.sqlite3.bak"]
    for name in old + unrelated:
        (backup_dir / name).write_bytes(b"x")

    run_backup(source_db, backup_dir, keep=3)

    remaining = backups_in(backup_dir)
    assert len(remaining) == 3
    assert remaining[:2] == ["db-20200103-000000.sqlite3", "db-20200104-000000.sqlite3"]
    assert remaining[2] not in old
    for name in unrelated:
        assert (backup_dir / name).exists()


def test_refuses_when_source_missing(tmp_path, backup_dir):
    missing = tmp_path / "nope" / "db.sqlite3"

    with pytest.raises(CommandError, match="does not exist"):
        run_backup(missing, backup_dir)

    assert not missing.exists()
    assert not backup_dir.exists() or list(backup_dir.iterdir()) == []


def test_rejects_keep_below_one(source_db, backup_dir):
    with pytest.raises(CommandError, match="keep"):
        run_backup(source_db, backup_dir, keep=0)
    assert not backup_dir.exists() or list(backup_dir.iterdir()) == []


def test_defaults_come_from_settings(source_db, backup_dir, settings):
    settings.BACKUP_DIR = str(backup_dir)
    settings.BACKUP_KEEP = 1
    settings.BACKUP_SOURCE = str(source_db)

    call_command("backup_db")
    call_command("backup_db")

    assert len(backups_in(backup_dir)) == 1
