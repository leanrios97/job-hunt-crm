"""Back up the SQLite database with the online backup API and prune old backups."""

import os
import re
import sqlite3
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

BACKUP_PREFIX = "db-"
BACKUP_SUFFIX = ".sqlite3"
# Only files matching this pattern are ever counted or pruned.
BACKUP_NAME = re.compile(r"^db-\d{8}-\d{6}\.sqlite3$")


def integrity_check(path):
    """Return the first row of PRAGMA integrity_check ("ok" when the file is healthy)."""
    con = sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True)
    try:
        return con.execute("PRAGMA integrity_check").fetchone()[0]
    finally:
        con.close()


def copy_database(source, target):
    """Copy source into target with SQLite's online backup API.

    The source is opened read-only, so the copy is consistent and safe while the
    app keeps writing to it, and the live file is never modified.
    """
    src = sqlite3.connect(f"{Path(source).resolve().as_uri()}?mode=ro", uri=True)
    try:
        dst = sqlite3.connect(target)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()


def prune(backup_dir, keep):
    """Delete all but the newest `keep` backups; return the deleted names."""
    names = sorted(
        (p.name for p in backup_dir.iterdir() if p.is_file() and BACKUP_NAME.match(p.name)),
        reverse=True,
    )
    removed = names[keep:]
    for name in removed:
        (backup_dir / name).unlink()
    return removed


class Command(BaseCommand):
    help = (
        "Copy the SQLite database to BACKUP_DIR as db-<YYYYMMDD-HHMMSS>.sqlite3 (UTC), "
        "verify it with PRAGMA integrity_check and keep only the newest BACKUP_KEEP backups."
    )

    def add_arguments(self, parser):
        parser.add_argument("--source", help="Database file to back up (default: BACKUP_SOURCE).")
        parser.add_argument("--backup-dir", help="Destination folder (default: BACKUP_DIR).")
        parser.add_argument("--keep", type=int, help="Backups to keep (default: BACKUP_KEEP).")

    def handle(self, *args, source=None, backup_dir=None, keep=None, **options):
        source = Path(source or settings.BACKUP_SOURCE)
        backup_dir = Path(backup_dir or settings.BACKUP_DIR)
        keep = settings.BACKUP_KEEP if keep is None else keep

        if keep < 1:
            raise CommandError(f"--keep must be at least 1, got {keep}.")
        if not source.is_file():
            raise CommandError(f"Source database {source} does not exist, nothing was backed up.")

        backup_dir.mkdir(parents=True, exist_ok=True)
        name = f"{BACKUP_PREFIX}{timezone.now():%Y%m%d-%H%M%S}{BACKUP_SUFFIX}"
        final = backup_dir / name
        # Hidden temp name that never matches BACKUP_NAME, so a half-written file is never counted.
        temp = backup_dir / f".{name}.tmp"

        try:
            copy_database(source, temp)
            result = integrity_check(temp)
            if result != "ok":
                raise CommandError(f"Backup failed the integrity check ({result}), file removed.")
            os.replace(temp, final)
        except sqlite3.Error as exc:
            raise CommandError(f"Backup of {source} failed: {exc}") from exc
        finally:
            temp.unlink(missing_ok=True)

        size = final.stat().st_size
        self.stdout.write(self.style.SUCCESS(f"Backup written: {final} ({size} bytes)"))
        for removed in prune(backup_dir, keep):
            self.stdout.write(f"Pruned old backup: {removed}")
