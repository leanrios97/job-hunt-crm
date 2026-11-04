"""Price resolution and cost math.

A record's price is the version of its model with the greatest effective_from <= the
record's created_at. A model matches a price row with the same id, or that id followed by a
snapshot date or an alias only (claude-haiku-4-5-20251001, claude-haiku-4-5-latest). A
sibling version (claude-opus-5-6 against a claude-opus-5 row) never matches: it stays
unpriced until it has its own row.
"""

import bisect
import re
from collections import defaultdict
from decimal import Decimal

from .models import TOKEN_PRICE_FIELDS, ModelPrice

MILLION = Decimal(1_000_000)
# What may follow a priced model id in the id the API reports.
SNAPSHOT_SUFFIX = re.compile(r"-(?:\d{8}|latest)")


def cost(tokens, price):
    """USD cost of `tokens` (a record, or a dict of token fields) at `price`."""
    get = tokens.get if isinstance(tokens, dict) else lambda name, default=0: getattr(tokens, name, default)
    total = sum(Decimal(get(field, 0) or 0) * getattr(price, rate) for field, rate in TOKEN_PRICE_FIELDS.items())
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
                self._match[model] = next(
                    (m for m in self._versions if model.startswith(m) and SNAPSHOT_SUFFIX.fullmatch(model[len(m):])),
                    None,
                )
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
