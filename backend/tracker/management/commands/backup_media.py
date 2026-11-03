"""Copy new uploaded files into the backup folder. Nothing is ever deleted there: older
database snapshots still point at files that were removed since."""

import os
import shutil
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError


def needs_copy(source, target):
    # Stored names are unique and files never change, so the size only differs on a
    # copy that was cut off.
    return not target.exists() or target.stat().st_size != source.stat().st_size


def copy_file(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(f".{target.name}.tmp")
    try:
        shutil.copyfile(source, temp)
        os.replace(temp, target)
    finally:
        temp.unlink(missing_ok=True)


class Command(BaseCommand):
    help = "Copy new files from MEDIA_ROOT to BACKUP_DIR/media. Never deletes anything."

    def add_arguments(self, parser):
        parser.add_argument("--source", help="Folder to back up (default: MEDIA_ROOT).")
        parser.add_argument("--backup-dir", help="Destination parent (default: BACKUP_DIR).")

    def handle(self, *args, source=None, backup_dir=None, **options):
        source = Path(source or settings.MEDIA_ROOT)
        backup_dir = Path(backup_dir or settings.BACKUP_DIR) / "media"
        if not source.is_dir():
            self.stdout.write(f"No media folder at {source}, nothing to back up.")
            return

        copied = files = total_bytes = 0
        failed = []
        for path in source.rglob("*"):
            target = backup_dir / path.relative_to(source)
            try:
                if not path.is_file():
                    continue
                size = path.stat().st_size
                if needs_copy(path, target):
                    copy_file(path, target)
                    copied += 1
            except FileNotFoundError:
                continue  # deleted while this was running
            except OSError as exc:
                failed.append(path)
                self.stderr.write(f"Could not copy {path}: {exc}")
                continue
            files += 1
            total_bytes += size
        self.stdout.write(
            self.style.SUCCESS(
                f"Media backup: {copied} new file(s), {files} file(s) and {total_bytes} bytes "
                f"in the source, in {backup_dir}"
            )
        )
        if failed:
            raise CommandError(f"Media backup: {len(failed)} file(s) could not be copied.")
