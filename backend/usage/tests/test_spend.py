"""spent_usd: what the calls of one feature (a thread id prefix) cost in a time window."""

import datetime as dt
from decimal import Decimal

import pytest
from django.utils import timezone

from usage.models import ModelPrice, UsageRecord
from usage.spend import spent_usd

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def price():
    ModelPrice.objects.create(
        model="m",
        effective_from=timezone.make_aware(dt.datetime(2025, 1, 1)),
        input_per_mtok=Decimal("1"),
        output_per_mtok=Decimal("10"),
        cache_write_5m_per_mtok=Decimal("0"),
        cache_write_1h_per_mtok=Decimal("0"),
        cache_read_per_mtok=Decimal("0"),
    )


def test_only_matching_threads_since_the_start_count():
    now = timezone.now()
    UsageRecord.objects.create(created_at=now, model="m", thread_id="opportunity:1", input_tokens=500_000)
    UsageRecord.objects.create(created_at=now, model="m", thread_id="opportunity:2", output_tokens=100_000)
    UsageRecord.objects.create(created_at=now, model="m", thread_id="chat", input_tokens=9_000_000)
    UsageRecord.objects.create(
        created_at=now - dt.timedelta(days=2), model="m", thread_id="opportunity:3", input_tokens=9_000_000
    )
    assert spent_usd("opportunity:", now - dt.timedelta(days=1)) == Decimal("1.5")


def test_unpriced_models_cost_nothing():
    UsageRecord.objects.create(model="unknown-model", thread_id="opportunity:1", input_tokens=10**9)
    assert spent_usd("opportunity:", timezone.now() - dt.timedelta(hours=1)) == 0
