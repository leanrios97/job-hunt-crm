"""Price versions: refresh from Anthropic's pricing page.

A refresh only adds rows: a model whose prices match its current version is left
alone; a changed (or new) model gets a new version that starts counting at the date the
page gives for it, when that date is past and later than the current version, else now.
"""

import datetime as dt
import logging
import urllib.error
import urllib.request

from django.db import transaction
from django.utils import timezone

from . import pricing_page
from .models import ModelPrice
from .pricing import PriceBook

logger = logging.getLogger(__name__)

FETCH_TIMEOUT_SECONDS = 10
MAX_PAGE_BYTES = 2_000_000
USER_AGENT = "job-hunt-crm/usage-price-refresh"
FIELDS = {
    "input": "input_per_mtok",
    "output": "output_per_mtok",
    "cache_write_5m": "cache_write_5m_per_mtok",
    "cache_write_1h": "cache_write_1h_per_mtok",
    "cache_read": "cache_read_per_mtok",
}


class RefreshError(Exception):
    """The pricing page could not be fetched or read; the message is shown to the user."""


def fetch_page(url=pricing_page.PRICING_URL):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/markdown, text/plain"})
    try:
        with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT_SECONDS) as response:
            return response.read(MAX_PAGE_BYTES).decode("utf-8", errors="replace")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise RefreshError(f"Could not fetch the pricing page: {exc}") from exc


def _start_of_day(date):
    return timezone.make_aware(dt.datetime.combine(date, dt.time.min))


def _effective_from(parsed, current, now):
    """The page's date for this price if it is past and after the current version, else now."""
    if parsed.effective_from is not None:
        start = _start_of_day(parsed.effective_from)
        if start <= now and (current is None or start > current.effective_from):
            return start
    return now


def same_prices(parsed, price):
    return all(getattr(parsed, key) == getattr(price, field) for key, field in FIELDS.items())


def price_values(price):
    return {key: float(getattr(price, field)) for key, field in FIELDS.items()}


def refresh(fetch=fetch_page, now=None):
    """Adds a version for every model whose prices changed. Returns the summary."""
    now = now or timezone.now()
    try:
        result = pricing_page.parse(fetch(pricing_page.PRICING_URL))
    except pricing_page.PricingPageError as exc:
        raise RefreshError(f"Could not read the pricing page: {exc}") from exc

    updated, unchanged = [], []
    with transaction.atomic():
        current = PriceBook().current(now)
        for parsed in result.prices:
            previous = current.get(parsed.model)
            if previous is not None and same_prices(parsed, previous):
                unchanged.append(parsed.model)
                continue
            effective_from = _effective_from(parsed, previous, now)
            price = ModelPrice.objects.create(
                model=parsed.model,
                effective_from=effective_from,
                source=ModelPrice.Source.WEB,
                source_url=pricing_page.PRICING_URL.removesuffix(".md"),
                **{field: getattr(parsed, key) for key, field in FIELDS.items()},
            )
            updated.append(
                {
                    "model": parsed.model,
                    "effective_from": effective_from.isoformat(),
                    "prices": price_values(price),
                    "previous": price_values(previous) if previous is not None else None,
                }
            )
    logger.info("Price refresh: %d updated, %d unchanged", len(updated), len(unchanged))
    return {
        "updated": updated,
        "unchanged": unchanged,
        "errors": result.errors,
        "source_url": pricing_page.PRICING_URL.removesuffix(".md"),
    }
