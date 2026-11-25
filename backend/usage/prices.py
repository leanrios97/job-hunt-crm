"""Price versions: refresh from Anthropic's pricing page.

A refresh only adds rows. Each price on the page starts at a moment:
- the date the page gives for it (a footnote), when that date is in the future: the row
  is stored now and applies from that date (PriceBook ignores it until then);
- that date when it is past and later than the version in effect now;
- else now.
A model whose prices match the version in effect at that moment is left alone. A
different price announced for a moment that already has a row is reported as an error,
never written over: rows are never edited.
"""

import datetime as dt
import logging
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from django.db import transaction
from django.utils import timezone

from . import pricing_page, repositories
from .models import PRICE_FIELDS, ModelPrice
from .pricing import PriceBook

logger = logging.getLogger(__name__)

# Per socket operation, and for the whole download.
FETCH_TIMEOUT_SECONDS = 5
FETCH_DEADLINE_SECONDS = 15
MAX_PAGE_BYTES = 2_000_000
READ_CHUNK_BYTES = 64 * 1024
PRICING_HOST = urllib.parse.urlsplit(pricing_page.PRICING_URL).hostname
USER_AGENT = "job-hunt-crm/usage-price-refresh"
PER_MTOK = "_per_mtok"
# ParsedPrice attribute (the page's column) -> ModelPrice field: input -> input_per_mtok.
PAGE_FIELDS = {field.removesuffix(PER_MTOK): field for field in PRICE_FIELDS}


class RefreshError(Exception):
    """The pricing page could not be fetched or read; the message is shown to the user."""


@dataclass(frozen=True)
class PlannedVersion:
    """A price version the refresh will add."""

    parsed: pricing_page.ParsedPrice
    effective_from: dt.datetime
    # The version in effect at effective_from before this one, if any.
    previous: ModelPrice | None

    @property
    def model(self):
        return self.parsed.model


class PricingRedirects(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to https on the pricing page's own host."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urlsplit(newurl)
        if target.scheme != "https" or target.hostname != PRICING_HOST:
            raise RefreshError(f"The pricing page redirected outside https://{PRICING_HOST}: {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def pricing_opener():
    return urllib.request.build_opener(PricingRedirects)


def fetch_page(url=pricing_page.PRICING_URL, opener=None, clock=time.monotonic):
    """The page's text. Bounded: MAX_PAGE_BYTES, FETCH_DEADLINE_SECONDS in all (checked
    between chunks; one read waits at most FETCH_TIMEOUT_SECONDS), same-host redirects."""
    deadline = clock() + FETCH_DEADLINE_SECONDS
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/markdown, text/plain"})
    chunks, size = [], 0
    try:
        with (opener or pricing_opener()).open(request, timeout=FETCH_TIMEOUT_SECONDS) as response:
            while chunk := response.read(READ_CHUNK_BYTES):
                size += len(chunk)
                if size > MAX_PAGE_BYTES:
                    raise RefreshError(f"The pricing page is larger than {MAX_PAGE_BYTES} bytes.")
                if clock() > deadline:
                    raise RefreshError(f"The pricing page took longer than {FETCH_DEADLINE_SECONDS} seconds.")
                chunks.append(chunk)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise RefreshError(f"Could not fetch the pricing page: {exc}") from exc
    return b"".join(chunks).decode("utf-8", errors="replace")


def _start_of_day(date):
    return timezone.make_aware(dt.datetime.combine(date, dt.time.min))


def _effective_from(parsed, book, now):
    """When the page's price for `parsed` starts counting (see the module docstring)."""
    if parsed.effective_from is None:
        return now
    start = _start_of_day(parsed.effective_from)
    if start > now:
        return start
    current = book.resolve(parsed.model, now)
    if current is None or start > current.effective_from:
        return start
    return now


def _same_prices(parsed, price):
    return all(getattr(parsed, key) == getattr(price, field) for key, field in PAGE_FIELDS.items())


def _price_values(price):
    """A stored version's prices by page column, for the refresh summary."""
    return {key: float(getattr(price, field)) for key, field in PAGE_FIELDS.items()}


def plan_changes(parsed_prices, book, now):
    """(versions to add, unchanged models, errors) for the page's prices. Pure: no writes."""
    planned, unchanged, errors = [], [], []
    for parsed in parsed_prices:
        start = _effective_from(parsed, book, now)
        previous = book.resolve(parsed.model, start)
        if previous is not None and _same_prices(parsed, previous):
            unchanged.append(parsed.model)
        elif previous is not None and previous.effective_from == start:
            errors.append(
                f"{parsed.model}: the page now gives other prices from {start.isoformat()} than the "
                "version stored for that moment; add the new one by hand."
            )
        else:
            planned.append(PlannedVersion(parsed, start, previous))
    return planned, unchanged, errors


def refresh(fetch=fetch_page, now=None):
    """Adds a version for every model whose prices changed. Returns the summary."""
    now = now or timezone.now()
    try:
        result = pricing_page.parse(fetch(pricing_page.PRICING_URL))
    except pricing_page.PricingPageError as exc:
        raise RefreshError(f"Could not read the pricing page: {exc}") from exc

    updated = []
    with transaction.atomic():
        planned, unchanged, conflicts = plan_changes(result.prices, PriceBook(), now)
        for change in planned:
            price = repositories.create_price(
                model=change.model,
                effective_from=change.effective_from,
                source=ModelPrice.Source.WEB,
                source_url=pricing_page.PRICING_PAGE_URL,
                **{field: getattr(change.parsed, key) for key, field in PAGE_FIELDS.items()},
            )
            updated.append(
                {
                    "model": change.model,
                    "effective_from": change.effective_from.isoformat(),
                    "prices": _price_values(price),
                    "previous": _price_values(change.previous) if change.previous is not None else None,
                }
            )
    errors = [*result.errors, *conflicts]
    logger.info(
        "Price refresh: %d updated, %d unchanged, %d errors %s",
        len(updated), len(unchanged), len(errors), errors,
    )
    return {
        "updated": updated,
        "unchanged": unchanged,
        "errors": errors,
        "source_url": pricing_page.PRICING_PAGE_URL,
    }
