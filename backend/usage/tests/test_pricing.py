"""Price resolution by date and the cost math."""

import datetime as dt
from decimal import Decimal
from types import SimpleNamespace

import pytest

from usage.models import ModelPrice
from usage.pricing import PriceBook, cost, priced_cost, total_cost

UTC = dt.timezone.utc
JAN = dt.datetime(2026, 1, 1, tzinfo=UTC)
JUN = dt.datetime(2026, 6, 1, tzinfo=UTC)


def price(model="test-model", effective_from=JAN, **rates):
    values = {
        "input_per_mtok": Decimal("3"),
        "output_per_mtok": Decimal("15"),
        "cache_write_5m_per_mtok": Decimal("3.75"),
        "cache_write_1h_per_mtok": Decimal("6"),
        "cache_read_per_mtok": Decimal("0.30"),
        **rates,
    }
    return ModelPrice(model=model, effective_from=effective_from, **values)


def test_cost_adds_every_token_kind_at_its_rate():
    tokens = {
        "input_tokens": 1_000_000,
        "output_tokens": 100_000,
        "cache_creation_5m_input_tokens": 200_000,
        "cache_creation_1h_input_tokens": 100_000,
        "cache_read_input_tokens": 2_000_000,
    }
    # 3 + 1.5 + 0.75 + 0.6 + 0.6
    assert cost(tokens, price()) == Decimal("6.45")


def test_cost_of_a_few_tokens_keeps_precision():
    assert cost({"input_tokens": 7, "output_tokens": 3}, price()) == Decimal("0.000066")


def test_missing_token_fields_count_as_zero():
    assert cost({"output_tokens": 1_000_000}, price()) == Decimal("15")


def test_resolves_the_version_in_effect_before_and_after_a_change():
    old, new = price(), price(effective_from=JUN, input_per_mtok=Decimal("2"))
    book = PriceBook([new, old])
    assert book.resolve("test-model", JUN - dt.timedelta(seconds=1)) is old
    assert book.resolve("test-model", JUN) is new
    assert book.resolve("test-model", JUN + dt.timedelta(days=30)) is new


def test_nothing_before_the_first_version():
    assert PriceBook([price()]).resolve("test-model", JAN - dt.timedelta(seconds=1)) is None


def test_unknown_model_has_no_price():
    assert PriceBook([price()]).resolve("other-model", JUN) is None




def test_dated_snapshot_and_alias_resolve_to_their_model():
    haiku = price(model="claude-haiku-4-5")
    book = PriceBook([haiku])
    assert book.resolve("claude-haiku-4-5-20251001", JUN) is haiku
    assert book.resolve("claude-haiku-4-5-latest", JUN) is haiku


def test_a_sibling_version_is_never_priced_with_its_family_row():
    book = PriceBook([price(model="claude-opus-5"), price(model="claude-sonnet-5")])
    assert book.resolve("claude-opus-5-6", JUN) is None
    assert book.resolve("claude-sonnet-5-6-20261201", JUN) is None
    assert book.resolve("claude-opus-5-55", JUN) is None


@pytest.mark.django_db
def test_an_unpriced_sibling_version_is_reported_as_unpriced():
    from django.utils import timezone

    from usage.models import UsageRecord
    from usage.summary import summarize

    UsageRecord.objects.create(created_at=JUN, model="claude-opus-5-6", input_tokens=1000)
    day = timezone.localtime(JUN).date()
    report = summarize(day, day)
    assert report["unpriced_models"] == ["claude-opus-5-6"]
    assert report["totals"]["cost_usd"] == 0


def test_current_is_the_version_in_effect_per_model():
    old, new, other = price(), price(effective_from=JUN), price(model="other")
    assert PriceBook([old, new, other]).current(JUN) == {"test-model": new, "other": other}


@pytest.mark.django_db
def test_seed_prices_the_assistant_model():
    seeded = PriceBook().resolve("claude-sonnet-5-5", JUN)
    assert seeded.source == ModelPrice.Source.SEED
    assert (seeded.input_per_mtok, seeded.output_per_mtok) == (Decimal("2"), Decimal("10"))
    assert seeded.cache_read_per_mtok == Decimal("0.10")


def test_total_cost_prices_calls_at_one_moment_and_skips_unpriced_models():
    book = PriceBook([price(effective_from=JAN), price(effective_from=JUN, input_per_mtok=Decimal("6"))])
    calls = [
        {"model": "test-model", "input_tokens": 1_000_000},
        {"model": "test-model-20260101", "output_tokens": 1_000_000},
        {"model": "unknown", "input_tokens": 10**9},
    ]
    assert total_cost(calls, at=JAN, book=book) == Decimal("18")
    assert total_cost(calls, at=JUN, book=book) == Decimal("21")
    assert total_cost([], at=JAN, book=book) == Decimal(0)


def test_total_cost_prices_records_at_their_own_time():
    book = PriceBook([price(effective_from=JAN), price(effective_from=JUN, input_per_mtok=Decimal("6"))])
    early = SimpleNamespace(model="test-model", created_at=JAN, input_tokens=1_000_000)
    late = SimpleNamespace(model="test-model", created_at=JUN, input_tokens=1_000_000)
    assert total_cost([early, late], book=book) == Decimal("9")


def test_priced_cost_is_none_for_an_unpriced_model():
    book = PriceBook([price()])
    assert priced_cost({"model": "unknown", "input_tokens": 5}, book, at=JUN) is None
    assert priced_cost({"model": "test-model", "input_tokens": 1_000_000}, book, at=JUN) == Decimal("3")
