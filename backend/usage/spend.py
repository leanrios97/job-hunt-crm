"""What the Claude calls of one feature cost: the public helper behind spend caps.

A feature keys its calls with a thread id prefix (the opportunities analysis records
"opportunity:<id>"), so its spend is the cost of the records under that prefix. usage never
imports the features that call this.
"""

from decimal import Decimal

from .models import UsageRecord
from .pricing import PriceBook, cost


def spent_usd(thread_prefix, since, book=None):
    """Unrounded USD cost of the records whose thread id starts with `thread_prefix`,
    created at or after `since`. Unpriced models count as 0, as in the reports."""
    book = book or PriceBook()
    total = Decimal(0)
    records = UsageRecord.objects.filter(thread_id__startswith=thread_prefix, created_at__gte=since)
    for record in records.iterator():
        price = book.resolve(record.model, record.created_at)
        if price is not None:
            total += cost(record, price)
    return total
