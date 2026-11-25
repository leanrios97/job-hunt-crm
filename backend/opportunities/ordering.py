"""Inbox ordering: the sortable columns and the filter that applies them (query composition, so
it lives beside the repositories rather than in the API module)."""

from django.db import connections
from django.db.models import F, Value
from django.db.models.functions import NullIf
from rest_framework.filters import OrderingFilter

from .collation import text_sort_key

# The columns `?ordering=` accepts (asc, or desc with "-"); anything else is ignored by DRF.
ORDERINGS = [
    "score", "ai_score", "title", "company_name", "source", "work_mode", "location", "published_at", "fetched_at",
]
# Compared ignoring case and accents: "beta" sorts between "Alpha" and "gamma", "Ávila" between
# "Avellaneda" and "Azul", "ñ" after "n" (see collation.py).
TEXT_ORDERINGS = {"title", "company_name", "location"}
# Stored as "" when unknown (blank=True without null): compared as NULL so they sort last too.
BLANKABLE_ORDERINGS = {"title", "company_name", "work_mode", "location"}
# Appended after the requested fields so equal values keep one order across pages: newest first, then id.
TIE_BREAKERS = ["-published_at", "-id"]


class StableOrderingFilter(OrderingFilter):
    """DRF's OrderingFilter (whitelist, default ordering) plus empty values last, case-insensitive
    text and the tie-breakers, so a page boundary never splits or repeats rows."""

    def get_ordering(self, request, queryset, view):
        ordering = list(super().get_ordering(request, queryset, view) or [])
        taken = {field.lstrip("-") for field in ordering}
        return ordering + [field for field in TIE_BREAKERS if field.lstrip("-") not in taken]

    def filter_queryset(self, request, queryset, view):
        connection = connections[queryset.db]
        expressions = []
        for field in self.get_ordering(request, queryset, view):
            name = field.lstrip("-")
            column = text_sort_key(name, connection) if name in TEXT_ORDERINGS else F(name)
            if name in BLANKABLE_ORDERINGS:
                column = NullIf(column, Value(""))
            expressions.append(column.desc(nulls_last=True) if field.startswith("-") else column.asc(nulls_last=True))
        return queryset.order_by(*expressions)
