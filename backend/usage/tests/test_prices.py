"""Refreshing prices from the page: only real changes add versions."""

import datetime as dt
from decimal import Decimal
from pathlib import Path

import pytest

from usage import prices
from usage.models import ModelPrice
from usage.pricing import PriceBook

FIXTURE = (Path(__file__).parent / "fixtures" / "pricing.md").read_text(encoding="utf-8")
NOW = dt.datetime(2026, 11, 3, 15, 0, tzinfo=dt.timezone.utc)
SONNET_ROW = "| Claude Sonnet 5.5 "

pytestmark = pytest.mark.django_db


def serve(page):
    return lambda url: page


def sonnet_input_at(new_input):
    """The saved page with Claude Sonnet 5.5's input price changed."""
    start = FIXTURE.index(SONNET_ROW)
    end = FIXTURE.index("\n", start)
    row = FIXTURE[start:end].replace("$2 / MTok ", f"${new_input} / MTok", 1)
    return FIXTURE[:start] + row + FIXTURE[end:]


def test_unchanged_page_adds_no_version():
    before = ModelPrice.objects.count()
    summary = prices.refresh(fetch=serve(FIXTURE), now=NOW)
    assert summary["updated"] == []
    assert "claude-sonnet-5-5" in summary["unchanged"]
    assert ModelPrice.objects.count() == before


def test_changed_price_adds_a_version_from_now():
    summary = prices.refresh(fetch=serve(sonnet_input_at("2.50")), now=NOW)
    assert [u["model"] for u in summary["updated"]] == ["claude-sonnet-5-5"]
    update = summary["updated"][0]
    assert update["effective_from"] == NOW.isoformat()
    assert update["previous"]["input"] == 2.0 and update["prices"]["input"] == 2.5
    new = ModelPrice.objects.get(model="claude-sonnet-5-5", effective_from=NOW)
    assert new.source == ModelPrice.Source.WEB
    assert new.source_url == "https://platform.claude.com/docs/en/about-claude/pricing"
    book = PriceBook()
    assert book.resolve("claude-sonnet-5-5", NOW - dt.timedelta(seconds=1)).input_per_mtok == Decimal("2")
    assert book.resolve("claude-sonnet-5-5", NOW).input_per_mtok == Decimal("2.5")


def test_refresh_twice_adds_one_version():
    page = sonnet_input_at("2.50")
    prices.refresh(fetch=serve(page), now=NOW)
    again = prices.refresh(fetch=serve(page), now=NOW + dt.timedelta(minutes=5))
    assert again["updated"] == []
    assert ModelPrice.objects.filter(model="claude-sonnet-5-5").count() == 2


def test_a_published_effective_date_is_used():
    page = sonnet_input_at("2.50").replace(SONNET_ROW, "| Claude Sonnet 5.5<sup>9</sup> ").replace(
        "* **MTok:**", "*<sup>9 New price effective October 15, 2026.</sup>*\n\n* **MTok:**"
    )
    update = prices.refresh(fetch=serve(page), now=NOW)["updated"][0]
    assert update["effective_from"].startswith("2026-10-15T00:00:00")


def test_a_future_published_date_starts_now():
    page = sonnet_input_at("2.50").replace(SONNET_ROW, "| Claude Sonnet 5.5<sup>9</sup> ").replace(
        "* **MTok:**", "*<sup>9 New price effective December 1, 2026.</sup>*\n\n* **MTok:**"
    )
    assert prices.refresh(fetch=serve(page), now=NOW)["updated"][0]["effective_from"] == NOW.isoformat()


def test_a_new_model_gets_its_first_version():
    ModelPrice.objects.filter(model="claude-haiku-5-5").delete()
    summary = prices.refresh(fetch=serve(FIXTURE), now=NOW)
    assert [u["model"] for u in summary["updated"]] == ["claude-haiku-5-5"]
    assert summary["updated"][0]["previous"] is None


def test_an_unreadable_page_is_a_refresh_error():
    with pytest.raises(prices.RefreshError, match="Could not read the pricing page"):
        prices.refresh(fetch=serve("<html>maintenance</html>"), now=NOW)


def test_a_fetch_failure_is_a_refresh_error(monkeypatch):
    import urllib.error

    def fail(*args, **kwargs):
        raise urllib.error.URLError("timed out")

    monkeypatch.setattr(prices.urllib.request, "urlopen", fail)
    with pytest.raises(prices.RefreshError, match="Could not fetch"):
        prices.refresh(now=NOW)
