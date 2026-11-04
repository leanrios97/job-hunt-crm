"""Refreshing prices from the page: only real changes add versions."""

import datetime as dt
from decimal import Decimal
from pathlib import Path

import pytest
from django.utils import timezone

from usage import prices, pricing_page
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


def announced(page, date_text):
    """`page` with Claude Sonnet 5.5's price footnoted as effective on `date_text`."""
    return page.replace(SONNET_ROW, "| Claude Sonnet 5.5<sup>9</sup> ").replace(
        "* **MTok:**", f"*<sup>9 New price effective {date_text}.</sup>*\n\n* **MTok:**"
    )


def test_an_announced_price_is_stored_from_its_future_date_and_not_applied_now():
    update = prices.refresh(fetch=serve(announced(sonnet_input_at("2.50"), "December 1, 2026")), now=NOW)
    assert update["updated"][0]["effective_from"].startswith("2026-12-01T00:00:00")
    assert update["updated"][0]["previous"]["input"] == 2.0
    book = PriceBook()
    assert book.resolve("claude-sonnet-5-5", NOW).input_per_mtok == Decimal("2")
    december = book.history("claude-sonnet-5-5")[-1]
    assert book.resolve("claude-sonnet-5-5", december.effective_from).input_per_mtok == Decimal("2.5")


def test_an_announced_price_is_unchanged_on_the_next_refresh_and_once_in_effect():
    page = announced(sonnet_input_at("2.50"), "December 1, 2026")
    prices.refresh(fetch=serve(page), now=NOW)
    assert prices.refresh(fetch=serve(page), now=NOW + dt.timedelta(minutes=5))["updated"] == []
    # After the date the page drops the footnote: the stored version is already in effect.
    later = dt.datetime(2026, 12, 2, tzinfo=dt.timezone.utc)
    assert prices.refresh(fetch=serve(sonnet_input_at("2.50")), now=later)["updated"] == []
    assert ModelPrice.objects.filter(model="claude-sonnet-5-5").count() == 2


def test_a_changed_announcement_is_reported_not_overwritten():
    prices.refresh(fetch=serve(announced(sonnet_input_at("2.50"), "December 1, 2026")), now=NOW)
    again = prices.refresh(fetch=serve(announced(sonnet_input_at("2.75"), "December 1, 2026")), now=NOW)
    assert again["updated"] == []
    assert any("claude-sonnet-5-5" in error for error in again["errors"])
    assert ModelPrice.objects.filter(model="claude-sonnet-5-5").count() == 2


def parsed(model="m", effective_from=None, **values):
    rates = {"input": Decimal("1"), "output": Decimal("5"), "cache_write_5m": Decimal("1.25"),
             "cache_write_1h": Decimal("2"), "cache_read": Decimal("0.1"), **values}
    return pricing_page.ParsedPrice(model=model, effective_from=effective_from, **rates)


def stored(model="m", effective_from=NOW - dt.timedelta(days=30), **values):
    page = parsed(model, **values)
    return ModelPrice(
        model=model, effective_from=effective_from,
        **{field: getattr(page, key) for key, field in prices.PAGE_FIELDS.items()},
    )


def test_plan_changes_is_pure_and_dates_each_change():
    book = PriceBook([stored("same"), stored("changed"), stored("future")])
    before = ModelPrice.objects.count()
    planned, unchanged, errors = prices.plan_changes(
        [
            parsed("same"),
            parsed("changed", input=Decimal("2")),
            parsed("future", effective_from=dt.date(2026, 12, 1), input=Decimal("3")),
            parsed("new"),
        ],
        book,
        NOW,
    )
    assert unchanged == ["same"] and errors == []
    assert [p.model for p in planned] == ["changed", "future", "new"]
    assert planned[0].effective_from == NOW and planned[2].effective_from == NOW
    assert planned[1].effective_from > NOW
    assert timezone.localtime(planned[1].effective_from).date() == dt.date(2026, 12, 1)
    assert planned[0].previous.model == "changed" and planned[2].previous is None
    assert ModelPrice.objects.count() == before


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

    monkeypatch.setattr(prices, "pricing_opener", lambda: type("Down", (), {"open": fail})())
    with pytest.raises(prices.RefreshError, match="Could not fetch"):
        prices.refresh(now=NOW)


# --- Fetching (no network: a fake opener) -----------------------------------


class FakeResponse:
    def __init__(self, chunks):
        self.chunks = list(chunks)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self, size=-1):
        return self.chunks.pop(0) if self.chunks else b""


class FakeOpener:
    def __init__(self, chunks):
        self.chunks = chunks
        self.requests = []

    def open(self, request, timeout=None):
        self.requests.append((request, timeout))
        return FakeResponse(self.chunks)


def ticking(step):
    """A clock advancing `step` seconds per reading."""
    now = [0.0]

    def clock():
        now[0] += step
        return now[0]

    return clock


def test_fetch_reads_the_page_in_chunks():
    opener = FakeOpener([b"# Pricing\n", "caf\u00e9".encode()])
    assert prices.fetch_page(opener=opener) == "# Pricing\ncaf\u00e9"
    request, timeout = opener.requests[0]
    assert request.full_url == pricing_page.PRICING_URL and timeout <= prices.FETCH_DEADLINE_SECONDS


def test_fetch_refuses_a_page_over_the_size_cap(monkeypatch):
    monkeypatch.setattr(prices, "MAX_PAGE_BYTES", 10)
    with pytest.raises(prices.RefreshError, match="larger than"):
        prices.fetch_page(opener=FakeOpener([b"x" * 6, b"x" * 6]))


def test_fetch_gives_up_past_its_total_deadline():
    chunks = [b"x"] * 100
    with pytest.raises(prices.RefreshError, match="longer than"):
        prices.fetch_page(opener=FakeOpener(chunks), clock=ticking(prices.FETCH_DEADLINE_SECONDS / 4))


@pytest.mark.parametrize(
    "target",
    ["https://evil.example/pricing.md", "http://platform.claude.com/docs/en/about-claude/pricing.md",
     "https://platform.claude.com.evil.example/x"],
)
def test_a_redirect_off_the_pricing_host_is_refused(target):
    import urllib.request

    request = urllib.request.Request(pricing_page.PRICING_URL)
    with pytest.raises(prices.RefreshError, match="redirected"):
        prices.PricingRedirects().redirect_request(request, None, 302, "Found", {}, target)


def test_a_redirect_within_the_pricing_host_is_followed():
    import urllib.request

    request = urllib.request.Request(pricing_page.PRICING_URL)
    target = "https://platform.claude.com/docs/en/pricing.md"
    followed = prices.PricingRedirects().redirect_request(request, None, 301, "Moved", {}, target)
    assert followed.full_url == target


def test_the_default_opener_uses_the_redirect_guard(monkeypatch):
    built = []
    monkeypatch.setattr(prices.urllib.request, "build_opener", lambda *handlers: built.extend(handlers))
    prices.pricing_opener()
    assert built == [prices.PricingRedirects]
