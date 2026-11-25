"""SORT_KEY: accent- and case-insensitive text ordering on SQLite.

SQLite's LOWER() folds ASCII only and its default collation is binary, so "Ávila" sorts after
"Zárate". SORT_KEY(text) is registered on every SQLite connection and returns a key that compares
correctly byte by byte: casefolded, diacritics stripped, with "ñ" kept as its own letter between
"n" and "o" (Spanish order). NULL and "" have no key (NULL), so blanks keep sorting last.
"""

import unicodedata

from django.db.models import Func, TextField
from django.db.models.functions import Lower

FUNCTION_NAME = "SORT_KEY"
# "ñ" becomes "n" plus the highest BMP code point: after every other "n…" and before "o".
_ENYE = "ñ"
_ENYE_KEY = "n￿"


def sort_key(value):
    if value is None or value == "":
        return None
    folded = unicodedata.normalize("NFC", str(value).casefold())
    parts = []
    for chunk in folded.split(_ENYE):
        decomposed = unicodedata.normalize("NFKD", chunk)
        parts.append("".join(ch for ch in decomposed if not unicodedata.combining(ch)))
    return _ENYE_KEY.join(parts)


def register(sender=None, connection=None, **kwargs):
    """connection_created receiver: adds SORT_KEY to a new SQLite connection."""
    if connection is not None and connection.vendor == "sqlite":
        connection.connection.create_function(FUNCTION_NAME, 1, sort_key, deterministic=True)


class SortKey(Func):
    function = FUNCTION_NAME
    arity = 1
    output_field = TextField()


def text_sort_key(name, connection):
    """The ordering expression for a text column: SORT_KEY on SQLite, LOWER elsewhere."""
    return SortKey(name) if connection.vendor == "sqlite" else Lower(name)
