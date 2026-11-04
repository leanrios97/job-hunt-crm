"""Price resolution and cost math.

A record's price is the version of its model with the greatest effective_from <= the
record's created_at. A model matches a price row with the same id, else the longest
price id it starts with (dated snapshots such as claude-haiku-4-5-20251001).
"""

import bisect
from collections import defaultdict
from decimal import Decimal

from .models import ModelPrice

MILLION = Decimal(1_000_000)

# Token field of a UsageRecord -> price field of a ModelPrice.
RATES = (
    ("input_tokens", "input_per_mtok"),
    ("output_tokens", "output_per_mtok"),
    ("cache_creation_5m_input_tokens", "cache_write_5m_per_mtok"),
    ("cache_creation_1h_input_tokens", "cache_write_1h_per_mtok"),
    ("cache_read_input_tokens", "cache_read_per_mtok"),
)
PRICE_FIELDS = tuple(price for _, price in RATES)


def cost(tokens, price):
    """USD cost of `tokens` (a record, or a dict of token fields) at `price`."""
    get = tokens.get if isinstance(tokens, dict) else lambda name, default=0: getattr(tokens, name, default)
    total = sum(Decimal(get(field, 0) or 0) * getattr(price, rate) for field, rate in RATES)
    return Decimal(total) / MILLION


class PriceBook:
    """All price versions in memory, resolved by model and time."""

    def __init__(self, prices=None):
        versions = defaultdict(list)
        for price in prices if prices is not None else ModelPrice.objects.all():
            versions[price.model].append(price)
        self._versions = {}
        for model, rows in versions.items():
            rows.sort(key=lambda p: (p.effective_from, p.id or 0))
            self._versions[model] = (rows, [p.effective_from for p in rows])
        self._match = {}

    def models(self):
        return sorted(self._versions)

    def history(self, model):
        return list(self._versions.get(model, ((), ()))[0])

    def _key(self, model):
        if model not in self._match:
            if model in self._versions:
                self._match[model] = model
            else:
                prefixes = [m for m in self._versions if model.startswith(m + "-")]
                self._match[model] = max(prefixes, key=len) if prefixes else None
        return self._match[model]

    def resolve(self, model, at):
        """The price version in effect for `model` at `at`, or None."""
        key = self._key(model)
        if key is None:
            return None
        rows, starts = self._versions[key]
        index = bisect.bisect_right(starts, at) - 1
        return rows[index] if index >= 0 else None

    def current(self, at):
        """{model: version in effect at `at`} for every model with one."""
        result = {}
        for model in self._versions:
            price = self.resolve(model, at)
            if price is not None:
                result[model] = price
        return result
