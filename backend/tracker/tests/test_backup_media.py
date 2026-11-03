import os
import shutil

import pytest
from django.core.management import CommandError, call_command


def backup(source, target):
    call_command("backup_media", source=str(source), backup_dir=str(target))


def write(root, name, content=b"data"):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    return path


def test_copies_the_tree_into_a_media_folder(tmp_path):
    source = tmp_path / "live"
    write(source, "attachments/2026/10/a.pdf", b"pdf")
    backup(source, tmp_path / "backups")
    assert (tmp_path / "backups/media/attachments/2026/10/a.pdf").read_bytes() == b"pdf"


def test_only_new_files_are_copied(tmp_path):
    source = tmp_path / "live"
    write(source, "a.pdf")
    backup(source, tmp_path / "backups")
    copy = tmp_path / "backups/media/a.pdf"
    os.utime(copy, (1, 1))
    backup(source, tmp_path / "backups")
    assert copy.stat().st_mtime == 1


def test_a_partial_copy_is_replaced(tmp_path):
    source = tmp_path / "live"
    write(source, "a.pdf", b"complete")
    write(tmp_path / "backups/media", "a.pdf", b"com")
    backup(source, tmp_path / "backups")
    assert (tmp_path / "backups/media/a.pdf").read_bytes() == b"complete"


def test_files_deleted_from_the_source_stay_in_the_backup(tmp_path):
    # Older database snapshots still point at them.
    source = tmp_path / "live"
    path = write(source, "a.pdf")
    backup(source, tmp_path / "backups")
    path.unlink()
    backup(source, tmp_path / "backups")
    assert (tmp_path / "backups/media/a.pdf").exists()


def test_no_temp_files_are_left_behind(tmp_path):
    source = tmp_path / "live"
    write(source, "a.pdf")
    backup(source, tmp_path / "backups")
    assert [p.name for p in (tmp_path / "backups/media").iterdir()] == ["a.pdf"]


def test_a_missing_source_means_nothing_to_back_up(tmp_path):
    backup(tmp_path / "missing", tmp_path / "backups")
    assert not (tmp_path / "backups/media").exists()


def fail_on(monkeypatch, name, error):
    original = shutil.copyfile

    def copyfile(source, target):
        if str(source).endswith(name):
            raise error
        return original(source, target)

    monkeypatch.setattr(shutil, "copyfile", copyfile)


def test_an_unreadable_file_does_not_stop_the_others_and_fails_at_the_end(tmp_path, monkeypatch, capsys):
    source = tmp_path / "live"
    for name in ("a.pdf", "b.pdf", "c.pdf"):
        write(source, name)
    fail_on(monkeypatch, "b.pdf", PermissionError("denied"))

    with pytest.raises(CommandError):
        backup(source, tmp_path / "backups")

    copies = {path.name for path in (tmp_path / "backups/media").iterdir()}
    assert copies == {"a.pdf", "c.pdf"}
    assert "b.pdf" in capsys.readouterr().err


def test_a_file_deleted_during_the_run_is_not_a_failure(tmp_path, monkeypatch):
    source = tmp_path / "live"
    write(source, "a.pdf")
    write(source, "b.pdf")
    fail_on(monkeypatch, "a.pdf", FileNotFoundError("gone"))

    backup(source, tmp_path / "backups")

    assert [path.name for path in (tmp_path / "backups/media").iterdir()] == ["b.pdf"]


def test_the_summary_gives_the_count_and_the_size(tmp_path, capsys):
    source = tmp_path / "live"
    write(source, "a.pdf", b"123")
    write(source, "b.pdf", b"45")
    backup(source, tmp_path / "backups")
    backup(source, tmp_path / "backups")
    assert "0 new file(s), 2 file(s) and 5 bytes in the source" in capsys.readouterr().out
