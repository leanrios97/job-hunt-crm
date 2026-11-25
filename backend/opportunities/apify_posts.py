"""LinkedIn hiring posts through Apify (actor `harvestapi/linkedin-post-search`, pay per event).

The run lifecycle (start, poll, abort, Bearer header, no-redirect opener, safe errors) is the
one of `apify_linkedin`; this module only adds what is specific to the posts actor: its input,
the search queries and how an item becomes a posting. Facts from the actor's public page
(unverified against today's build, see docs/features/opportunities.md):

- input: `searchQueries` (required; each query at most 500 characters and 5 boolean operators),
  `maxPosts` (per query; the default of 100 is expensive, so it is always sent), `postedLimit`
  ('1h', '24h', 'week', 'month'...), `sortBy` ('relevance' | 'date'), `scrapeReactions` and
  `scrapeComments` (each extra item is billed as a post, so both are always sent as false).
- output item: type, id, linkedinUrl, content, author{name, publicIdentifier, type, linkedinUrl,
  info, avatar}, postedAt{timestamp, date}, engagement. There is no email field: the contact
  is read from `content` (see post_analysis). Reposts have unknown field names, so they are
  detected defensively. The avatar URL expires and is never stored.
"""

import datetime as dt
import re
import urllib.parse

from . import apify_linkedin
from .apify_linkedin import ApifyError, RateLimited, RunFailed, RunTimeout, UnreadableItem, parse_posted_date  # noqa: F401
from .links import safe_http_url

SOURCE = "linkedin_post"
ACTOR_ID = "harvestapi~linkedin-post-search"
MAX_QUERY_CHARS = 500
MAX_OPERATORS = 5
MIN_POSTS, MAX_POSTS = 1, 50
MIN_KEYWORD_CHARS = 3
MAX_DEFAULT_KEYWORDS = 3
MAX_URL_LENGTH = 500
MAX_TITLE_CHARS = 120
MAX_CONTENT_CHARS = 20000
# Dataset cap: 50 posts per query at most 20,000 characters each, over a handful of queries, is far
# below this; anything bigger is a runaway answer.
MAX_RESPONSE_BYTES = 5 * 1024 * 1024
# "Hiring" announcements in Spanish and English, most specific first. {kw} is the keyword.
QUERY_TEMPLATES = ('"estamos buscando" {kw}', '"buscamos" {kw}', '"we\'re hiring" {kw}')

_OPERATOR = re.compile(r"\b(?:AND|OR|NOT)\b", re.IGNORECASE)
_REPOST_KEY_TOKENS = ("repost", "reshare", "originalpost", "sharedpost")
_REPOST_TYPES = {"repost", "reshare", "share", "shared"}


class IsRepost(UnreadableItem):
    """The item reshares someone else's post: it is not the author's own announcement."""


# --- queries -------------------------------------------------------------------------


def count_operators(query):
    return len(_OPERATOR.findall(query))


def _valid_query(query):
    return len(query) <= MAX_QUERY_CHARS and count_operators(query) <= MAX_OPERATORS


def validate_queries(queries):
    """(valid queries, how many were skipped). Only a query that is too long or has too many
    operators counts as skipped; blank, non-text and repeated entries are dropped silently."""
    valid, skipped = [], 0
    for query in queries or []:
        if not isinstance(query, str) or not query.strip():
            continue
        query = query.strip()
        if not _valid_query(query):
            skipped += 1
        elif query not in valid:
            valid.append(query)
    return valid, skipped


def default_queries(keywords, max_queries):
    """Queries derived from up to three usable keywords, one template at a time so that every
    keyword is covered before a template repeats, cut to `max_queries`. Keywords that are too
    short or already carry quotes, parentheses or operators are skipped."""
    usable = []
    for keyword in keywords or []:
        if not isinstance(keyword, str):
            continue
        keyword = " ".join(keyword.split())
        if len(keyword) < MIN_KEYWORD_CHARS or any(c in keyword for c in '"()') or count_operators(keyword):
            continue
        usable.append(f'"{keyword}"' if " " in keyword else keyword)
        if len(usable) == MAX_DEFAULT_KEYWORDS:
            break
    queries = [template.format(kw=kw) for template in QUERY_TEMPLATES for kw in usable]
    return [q for q in queries if _valid_query(q)][: max(int(max_queries), 0)]


def queries_for(saved, keywords, max_queries):
    """(queries, skipped): the saved post queries when any is valid; the defaults derived from the
    keywords only when nothing was saved. Queries the user wrote that are all invalid give no
    queries at all (the caller reports it): silently searching something else would spend credits
    on phrases the user never chose."""
    valid, skipped = validate_queries(saved)
    if valid:
        return valid[: max(int(max_queries), 0)], skipped
    if any(isinstance(query, str) and query.strip() for query in saved or []):
        return [], skipped
    return default_queries(keywords, max_queries), skipped


# --- actor input ----------------------------------------------------------------------


def clamp_posts(value):
    return max(MIN_POSTS, min(MAX_POSTS, int(value)))


def posted_limit(scheduled, recent_success, max_age_days):
    """The actor's `postedLimit`: '24h' for a scheduled run right after a recent good one (only the
    new posts are needed) or for a window of one day; otherwise the smallest limit covering the
    recency window: 'week' up to 7 days, 'month' up to 31, else '3months'."""
    if max_age_days <= 1 or (scheduled and recent_success):
        return "24h"
    if max_age_days <= 7:
        return "week"
    if max_age_days <= 31:
        return "month"
    return "3months"


def build_input(queries, max_posts, posted_limit):
    return {
        "searchQueries": list(queries),
        "maxPosts": clamp_posts(max_posts),
        "postedLimit": posted_limit,
        "sortBy": "date",
        "scrapeReactions": False,
        "scrapeComments": False,
    }


def run(actor_input, token, timeout_seconds, max_items, max_charge_usd=None, clock=None):
    """One actor run for every query; the dataset items (see apify_linkedin.run_actor)."""
    kwargs = {} if clock is None else {"clock": clock}
    return apify_linkedin.run_actor(
        actor_input, token, timeout_seconds, max_items, actor_id=ACTOR_ID, max_charge_usd=max_charge_usd,
        max_response_bytes=MAX_RESPONSE_BYTES, **kwargs
    )


# --- normalize -----------------------------------------------------------------------


def _text(value):
    return value.strip() if isinstance(value, str) else ""


def _is_repost(item):
    kind = item.get("type")
    if isinstance(kind, str) and kind.strip().lower() in _REPOST_TYPES:
        return True
    for key, value in item.items():
        if not any(token in str(key).lower() for token in _REPOST_KEY_TOKENS):
            continue
        if isinstance(value, bool):
            if value:
                return True
        elif isinstance(value, (int, float)):
            continue  # a counter ("repostsCount"), not a reshared post
        elif value:
            return True
    return False


def _published_at(posted):
    if isinstance(posted, str):
        return parse_posted_date(posted)
    if not isinstance(posted, dict):
        return None
    parsed = parse_posted_date(posted.get("date"))
    if parsed is not None:
        return parsed
    millis = posted.get("timestamp")
    if isinstance(millis, bool) or not isinstance(millis, (int, float)):
        return None
    try:
        return dt.datetime.fromtimestamp(millis / 1000, tz=dt.timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None


def _profile_url(value):
    """The author's profile link without query or fragment (it can carry tracking and
    miniProfileUrn parameters), or "" when it is not a safe http(s) URL."""
    url = safe_http_url(value, max_length=MAX_URL_LENGTH * 2)
    if not url:
        return ""
    parts = urllib.parse.urlsplit(url)
    return safe_http_url(urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, "", "")), max_length=MAX_URL_LENGTH) or ""


def _provisional_title(content):
    for line in content.splitlines():
        line = " ".join(line.split())
        if line:
            return line[:MAX_TITLE_CHARS]
    return ""


def normalize(item):
    """An actor item as a posting dict (Opportunity fields). Raises only UnreadableItem (IsRepost
    for a reshare); every other field is optional and an odd one is ignored."""
    try:
        return _normalize(item)
    except UnreadableItem:
        raise
    except Exception as exc:  # defensive: the real output shape is unverified
        raise UnreadableItem(exc.__class__.__name__) from None


def _normalize(item):
    if not isinstance(item, dict):
        raise UnreadableItem("not an object")
    raw_id = item.get("id")
    if isinstance(raw_id, bool) or not isinstance(raw_id, (str, int)) or not str(raw_id).strip():
        raise UnreadableItem("no id")
    url = safe_http_url(item.get("linkedinUrl"), max_length=MAX_URL_LENGTH)
    content = _text(item.get("content"))[:MAX_CONTENT_CHARS]
    if not url or not content:
        raise UnreadableItem("no url or content")
    if _is_repost(item):
        raise IsRepost("reshare")
    author = item.get("author") if isinstance(item.get("author"), dict) else {}
    return {
        "external_id": str(raw_id).strip(),
        "kind": "post",
        "url": url,
        "title": _provisional_title(content),
        "company_name": "",
        "description": content,
        "work_mode": "",
        "location": "",
        "countries": [],
        "seniority": "",
        "tags": [],
        "published_at": _published_at(item.get("postedAt")),
        "author_name": _text(author.get("name")),
        "author_headline": _text(author.get("info")),
        "author_url": _profile_url(author.get("linkedinUrl")),
    }
