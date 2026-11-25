"""Stores Opportunity.english_level on the rows that still have none (the rules detect it on the
fly meanwhile). Idempotent: only rows with an empty level are read, and each is written at most once."""

import logging

from django.core.management.base import BaseCommand

from opportunities import rules
from opportunities.models import Opportunity

logger = logging.getLogger(__name__)

BATCH_SIZE = 500


class Command(BaseCommand):
    help = "Detects and stores the required English level of the opportunities that have none yet."

    def add_arguments(self, parser):
        parser.add_argument("--batch-size", type=int, default=BATCH_SIZE, help="Rows read and written per batch.")

    def handle(self, *args, batch_size=BATCH_SIZE, **options):
        batch_size = max(1, batch_size)
        scanned = updated = failed = 0
        last_pk = 0
        while True:
            batch = list(
                Opportunity.objects.filter(pk__gt=last_pk, english_level="")
                .order_by("pk").only("pk", "title", "description")[:batch_size]
            )
            if not batch:
                break
            last_pk = batch[-1].pk
            scanned += len(batch)
            changed = []
            for row in batch:
                try:
                    level = rules.ensure_english_level(row)
                except Exception as exc:
                    logger.warning("Could not detect the English level of one row (%s)", exc.__class__.__name__)
                    failed += 1
                    continue
                if level and level != row.english_level:
                    row.english_level = level
                    changed.append(row)
            if changed:
                Opportunity.objects.bulk_update(changed, ["english_level"])
                updated += len(changed)
        self.stdout.write(f"{scanned} rows scanned, {updated} rows updated, {failed} failed.")
