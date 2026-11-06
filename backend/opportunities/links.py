"""URL helpers for postings: which links are safe to store and show."""

import urllib.parse

SAFE_SCHEMES = {"http", "https"}


def safe_http_url(value, max_length=None):
    """`value` when it is an absolute http(s) URL with a host (and fits `max_length`), else None.

    Anything else (javascript:, data:, relative or protocol-relative links, stray whitespace
    or control characters) is refused: the URL ends up in an <a href> and in an application.
    """
    if not isinstance(value, str) or not value or value != value.strip():
        return None
    if max_length is not None and len(value) > max_length:
        return None
    if any(ord(c) < 0x20 or ord(c) == 0x7F or c.isspace() for c in value):
        return None
    try:
        parts = urllib.parse.urlsplit(value)
    except ValueError:
        return None
    if parts.scheme.lower() not in SAFE_SCHEMES or not parts.hostname:
        return None
    return value
