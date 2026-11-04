"""Seed price versions: Anthropic's pricing page on 2026-11-03, first-party API, USD/MTok.

effective_from is 2026-01-01, before any usage can have been recorded. Rows are data,
frozen here on purpose: later changes are new versions, never edits of these.
"""

import datetime as dt
from decimal import Decimal

from django.db import migrations

SOURCE_URL = "https://platform.claude.com/docs/en/about-claude/pricing"
EFFECTIVE_FROM = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)

# model: (input, 5m cache write, 1h cache write, cache read, output)
PRICES = {
    "claude-fable-5-1": ("10", "12.50", "20", "0.25", "50"),
    "claude-mythos-5-1": ("10", "12.50", "20", "0.25", "50"),
    "claude-fable-5": ("10", "12.50", "20", "1", "50"),
    "claude-mythos-5": ("10", "12.50", "20", "1", "50"),
    "claude-opus-5-5": ("4", "5", "8", "0.20", "20"),
    "claude-opus-5": ("5", "6.25", "10", "0.50", "25"),
    "claude-opus-4-8": ("5", "6.25", "10", "0.50", "25"),
    "claude-opus-4-7": ("5", "6.25", "10", "0.50", "25"),
    "claude-opus-4-6": ("5", "6.25", "10", "0.50", "25"),
    "claude-opus-4-5": ("5", "6.25", "10", "0.50", "25"),
    "claude-sonnet-5-5": ("2", "2.50", "4", "0.10", "10"),
    "claude-sonnet-5": ("2", "2.50", "4", "0.20", "10"),
    "claude-sonnet-4-6": ("3", "3.75", "6", "0.30", "15"),
    "claude-sonnet-4-5": ("3", "3.75", "6", "0.30", "15"),
    # Prompts up to 100K tokens; the higher tier above that is not modeled.
    "claude-haiku-5-5": ("0.10", "0.125", "0.20", "0.01", "0.50"),
    "claude-haiku-4-5": ("1", "1.25", "2", "0.10", "5"),
}


def seed(apps, schema_editor):
    ModelPrice = apps.get_model("usage", "ModelPrice")
    for model, (input_, write_5m, write_1h, read, output) in PRICES.items():
        ModelPrice.objects.get_or_create(
            model=model,
            effective_from=EFFECTIVE_FROM,
            defaults={
                "input_per_mtok": Decimal(input_),
                "cache_write_5m_per_mtok": Decimal(write_5m),
                "cache_write_1h_per_mtok": Decimal(write_1h),
                "cache_read_per_mtok": Decimal(read),
                "output_per_mtok": Decimal(output),
                "currency": "USD",
                "source": "seed",
                "source_url": SOURCE_URL,
            },
        )


def unseed(apps, schema_editor):
    apps.get_model("usage", "ModelPrice").objects.filter(source="seed", effective_from=EFFECTIVE_FROM).delete()


class Migration(migrations.Migration):
    dependencies = [("usage", "0001_initial")]

    operations = [migrations.RunPython(seed, unseed)]
