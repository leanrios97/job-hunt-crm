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


# Query parameters that only say where a click came from, never which posting it is.
TRACKING_PARAMS = {"ref", "trk", "gclid", "fbclid"}
TRACKING_PREFIXES = ("utm_",)


def _is_tracking(name):
    name = name.lower()
    return name in TRACKING_PARAMS or name.startswith(TRACKING_PREFIXES)


def comparable_url(url):
    """A key under which two links to the same posting compare equal.

    Scheme and host are lowercased, the fragment and a trailing slash dropped, and tracking
    parameters (utm_*, ref, trk, gclid, fbclid) removed. The rest of the query is kept,
    sorted, since many boards identify the posting with it (?id=123). Paths keep their case.
    """
    url = (url or "").strip()
    if not url:
        return ""
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return url
    query = sorted(
        (name, value)
        for name, value in urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
        if not _is_tracking(name)
    )
    return urllib.parse.urlunsplit(
        (parts.scheme.lower(), parts.netloc.lower(), parts.path.rstrip("/"), urllib.parse.urlencode(query), "")
    )
