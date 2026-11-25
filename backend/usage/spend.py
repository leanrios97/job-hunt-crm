"""What the Claude calls of one feature cost: the public helper behind spend caps.

A feature keys its calls with a thread id prefix (the opportunities analysis records
"opportunity:<id>"), so its spend is the cost of the records under that prefix. usage never
imports the features that call this.
"""

from . import repositories
from .pricing import total_cost


def spent_usd(thread_prefix, since, book=None):
    """Unrounded USD cost of the records whose thread id starts with `thread_prefix`,
    created at or after `since`. Unpriced models count as 0, as in the reports."""
    records = repositories.records_with_thread_prefix(thread_prefix, since)
    return total_cost(records.iterator(), book=book)
