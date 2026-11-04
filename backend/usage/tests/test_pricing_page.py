"""The pricing page parser, on a saved copy of the page (no network)."""

import datetime as dt
import time
from decimal import Decimal
from pathlib import Path

import pytest

from usage import pricing_page
from usage.pricing_page import PricingPageError, model_id, parse

FIXTURE = (Path(__file__).parent / "fixtures" / "pricing.md").read_text(encoding="utf-8")


def by_model(result):
    return {p.model: p for p in result.prices}


def test_model_id_from_the_display_name():
    assert model_id("Claude Sonnet 5.5") == "claude-sonnet-5-5"
    assert model_id("Claude  Opus 4") == "claude-opus-4"


def test_reads_every_current_model_from_the_saved_page():
    prices = by_model(parse(FIXTURE))
    sonnet = prices["claude-sonnet-5-5"]
    assert (sonnet.input, sonnet.cache_write_5m, sonnet.cache_write_1h, sonnet.cache_read, sonnet.output) == (
        Decimal("2"), Decimal("2.50"), Decimal("4"), Decimal("0.10"), Decimal("10"),
    )
    assert prices["claude-opus-5-5"].output == Decimal("20")
    # Footnote markers and "(limited availability)" links are not part of the name.
    assert prices["claude-fable-5-1"].cache_read == Decimal("0.25")
    assert "claude-mythos-5-1" in prices


def test_skips_retired_models_and_the_long_prompt_tier():
    prices = by_model(parse(FIXTURE))
    assert "claude-opus-4-1" not in prices
    assert "claude-haiku-3-5" not in prices
    assert prices["claude-haiku-5-5"].input == Decimal("0.10")


def test_matches_the_seeded_prices():
    from importlib import import_module

    seed = import_module("usage.migrations.0002_seed_prices").PRICES
    parsed = {
        p.model: tuple(str(v.normalize()) for v in (p.input, p.cache_write_5m, p.cache_write_1h, p.cache_read, p.output))
        for p in parse(FIXTURE).prices
    }
    expected = {m: tuple(str(Decimal(v).normalize()) for v in values) for m, values in seed.items()}
    assert parsed == expected


def test_a_footnote_date_is_not_read_without_an_effective_phrase():
    # Sonnet 5's footnote mentions dates ("through August 31, 2026") that are no price start.
    assert by_model(parse(FIXTURE))["claude-sonnet-5"].effective_from is None


def test_reads_the_effective_date_of_a_footnoted_price():
    page = FIXTURE.replace(
        "| Claude Opus 5.5 ",
        "| Claude Opus 5.5<sup>9</sup> ",
    ).replace(
        "* **MTok:**",
        "*<sup>9 New Opus 5.5 prices effective October 15, 2026.</sup>*\n\n* **MTok:**",
    )
    assert by_model(parse(page))["claude-opus-5-5"].effective_from == dt.date(2026, 10, 15)


def test_a_row_without_prices_is_an_error_not_a_failure():
    page = FIXTURE.replace(
        "| Claude Fable 5.1 ", "| Claude Broken 1 | n/a | n/a | n/a | n/a | n/a |\n| Claude Fable 5.1 ", 1
    )
    result = parse(page)
    assert any(e.startswith("Claude Broken 1") for e in result.errors)
    assert "claude-sonnet-5-5" in by_model(result)


@pytest.mark.parametrize(
    "page",
    ["", "# Pricing\n\nNothing here.", "## Model pricing\n\nComing soon.\n\n## Other"],
)
def test_a_page_without_the_table_raises(page):
    with pytest.raises(PricingPageError):
        parse(page)


def test_a_table_without_a_known_column_raises():
    page = "## Model pricing\n\n| Model | Price |\n| --- | --- |\n| Claude X | $1 / MTok |\n"
    with pytest.raises(PricingPageError):
        parse(page)


def test_the_url_is_the_markdown_page():
    assert pricing_page.PRICING_URL == "https://platform.claude.com/docs/en/about-claude/pricing.md"


# --- Hostile pages: bounded work, bounded numbers ----------------------------

HEADER = (
    "## Model pricing\n\n"
    "| Model | Base Input Tokens | 5m Cache Writes | 1h Cache Writes | Cache Hits & Refreshes | Output Tokens |\n"
    "|---|---|---|---|---|---|\n"
)
GOOD_ROW = "| Claude Test 1 | $1 / MTok | $1.25 / MTok | $2 / MTok | $0.10 / MTok | $5 / MTok |\n"


def timed_parse(page):
    started = time.monotonic()
    try:
        return parse(page)
    finally:
        assert time.monotonic() - started < 2


def test_a_section_over_the_size_cap_is_refused_before_any_regex_work():
    page = HEADER + GOOD_ROW + "x" * (pricing_page.MAX_SECTION_CHARS + 1)
    with pytest.raises(PricingPageError, match="too large"):
        timed_parse(page)


@pytest.mark.parametrize(
    "junk",
    [
        "<" * 150_000,
        "<sup>1 " * 20_000,
        "[" * 150_000,
        "(" * 150_000,
    ],
    ids=["angles", "unterminated-sup", "brackets", "parentheses"],
)
def test_pathological_markup_is_parsed_in_bounded_time(junk):
    page = HEADER + GOOD_ROW + f"| Claude Test 2 {junk} | $1 / MTok | $1 / MTok | $1 / MTok | $1 / MTok | $1 / MTok |\n"
    result = timed_parse(page)
    assert "claude-test-1" in {p.model for p in result.prices}


@pytest.mark.parametrize("price", ["$1001", "$99999999", "$1.1234567", "$123456.5"])
def test_out_of_range_prices_are_row_errors(price):
    row = f"| Claude Test 2 | {price} / MTok | $1 / MTok | $1 / MTok | $1 / MTok | $1 / MTok |\n"
    result = timed_parse(HEADER + GOOD_ROW + row)
    assert [p.model for p in result.prices] == ["claude-test-1"]
    assert len(result.errors) == 1 and result.errors[0].startswith("Claude Test 2")


def test_the_largest_sane_price_is_read():
    row = "| Claude Test 2 | $1000 / MTok | $0.000001 / MTok | $1 / MTok | $1 / MTok | $1 / MTok |\n"
    prices = {p.model: p for p in timed_parse(HEADER + GOOD_ROW + row).prices}
    assert prices["claude-test-2"].input == Decimal("1000")
    assert prices["claude-test-2"].cache_write_5m == Decimal("0.000001")
