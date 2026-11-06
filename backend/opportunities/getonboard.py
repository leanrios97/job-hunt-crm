"""Get on Board public API (https://www.getonbrd.com/api-doc.html), no authentication.

Facts this module relies on, checked against the live API and its OpenAPI spec:

- `GET /api/v0/search/jobs?query=&page=&per_page=&remote=&expand=` returns JSON:API
  `{data: [job], meta: {page, per_page, total_pages}}`.
- `expand=["company","tags","seniority",...]` inlines those relationships (name,
  `locale_key`), so no lookup endpoint (/companies, /tags, /seniorities) is needed.
- `links.public_url` is the posting's page.
- `min_salary`/`max_salary` carry no unit in the API; the public job page marks them as
  gross salary in USD per month (schema.org `currency=USD`, `unitText=MONTH`).
"""

import datetime as dt
import email.utils
import json
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal, InvalidOperation

from .links import safe_http_url
from .text import html_to_text

SOURCE = "getonboard"
SEARCH_URL = "https://www.getonbrd.com/api/v0/search/jobs"
JOB_PAGE_URL = "https://www.getonbrd.com/jobs/"
# Generic on purpose: no contact data in the headers.
USER_AGENT = "job-hunt-crm"
# Per socket operation; the run's deadline also caps it (see _request_once).
TIMEOUT_SECONDS = 10
PER_PAGE = 50
MAX_PAGES = 3
MAX_RESPONSE_BYTES = 5 * 1024 * 1024
CHUNK_BYTES = 64 * 1024
# A 5xx is retried once, after this pause; a 429 is never retried (the run stops).
SERVER_ERROR_RETRIES = 1
RETRY_BACKOFF_SECONDS = 2
# Opportunity.url's max_length (checked by a test): a longer public_url is not used.
MAX_URL_LENGTH = 500
# Module-level so tests can replace it.
sleep = time.sleep
EXPAND = ["company", "tags", "seniority", "location_regions", "location_tenants", "location_cities"]

SALARY_CURRENCY = "USD"
SALARY_PERIOD = "monthly"

# remote_modality -> JobApplication.WorkMode.
WORK_MODES = {
    "fully_remote": "remote",
    "remote_local": "remote",
    "temporarily_remote": "remote",
    "hybrid": "hybrid",
    "no_remote": "onsite",
}
# Seniority locale_key -> JobApplication.Seniority. "Expert" sits above senior; the
# closest level the CRM has is lead.
SENIORITIES = {
    "no_experience": "junior",
    "junior": "junior",
    "semi_senior": "semi_senior",
    "senior": "senior",
    "expert": "lead",
}
# (headline field, body field) in reading order; "projects" is the company's pitch.
SECTIONS = [
    ("description_headline", "description"),
    ("functions_headline", "functions"),
    ("desirable_headline", "desirable"),
    ("benefits_headline", "benefits"),
    (None, "projects"),
]


class SourceError(Exception):
    """The source could not be read (HTTP error, timeout, unreadable body)."""


class ServerError(SourceError):
    """A 5xx answer: worth one more try after a short pause."""


class RateLimited(SourceError):
    """HTTP 429: the source asks to slow down. `retry_after` is in seconds, or None."""

    def __init__(self, retry_after=None):
        super().__init__("HTTP 429")
        self.retry_after = retry_after


class DeadlineReached(Exception):
    """The run's time budget ran out; `partial` holds the jobs read so far."""

    def __init__(self, partial):
        super().__init__("time budget reached")
        self.partial = partial


def retry_after_seconds(value, now=None):
    """A Retry-After header (seconds or an HTTP date) as whole seconds, or None."""
    if value is None:
        return None
    value = str(value).strip()
    if value.isdigit():
        return int(value)
    try:
        when = email.utils.parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=dt.timezone.utc)
    now = now or dt.datetime.now(dt.timezone.utc)
    return max(0, int((when - now).total_seconds()))


def _remaining(deadline, clock):
    return None if deadline is None else deadline - clock()


def _read_body(response, deadline, clock):
    """The body in chunks, so neither a slow trickle nor a huge answer can outlive the run."""
    chunks, size = [], 0
    while True:
        if deadline is not None and clock() > deadline:
            raise DeadlineReached([])
        chunk = response.read(CHUNK_BYTES)
        if not chunk:
            return b"".join(chunks)
        size += len(chunk)
        if size > MAX_RESPONSE_BYTES:
            raise SourceError("response too large")
        chunks.append(chunk)


def _request_once(request, deadline, clock):
    remaining = _remaining(deadline, clock)
    if remaining is not None and remaining <= 0:
        raise DeadlineReached([])
    timeout = TIMEOUT_SECONDS if remaining is None else min(TIMEOUT_SECONDS, remaining)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return _read_body(response, deadline, clock)
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise RateLimited(retry_after_seconds((exc.headers or {}).get("Retry-After"))) from exc
        if exc.code >= 500:
            raise ServerError(f"HTTP {exc.code}") from exc
        raise SourceError(f"HTTP {exc.code}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise SourceError(f"unreachable ({exc.__class__.__name__})") from exc


def _request(request, deadline, clock):
    """The body of `request`; a 5xx is retried SERVER_ERROR_RETRIES times if the deadline allows."""
    for attempt in range(SERVER_ERROR_RETRIES + 1):
        try:
            return _request_once(request, deadline, clock)
        except ServerError:
            remaining = _remaining(deadline, clock)
            if attempt == SERVER_ERROR_RETRIES or (remaining is not None and remaining <= RETRY_BACKOFF_SECONDS):
                raise
            sleep(RETRY_BACKOFF_SECONDS)
    raise AssertionError("unreachable")


def fetch_page(query, number, remote=None, deadline=None, clock=time.monotonic):
    """One page of search results. Raises SourceError (RateLimited on a 429) or
    DeadlineReached, never anything else from I/O. `deadline` is a `clock()` value."""
    params = {"query": query, "page": number, "per_page": PER_PAGE, "expand": json.dumps(EXPAND)}
    if remote:
        params["remote"] = "true"
    url = f"{SEARCH_URL}?{urllib.parse.urlencode(params)}"
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    raw = _request(request, deadline, clock)
    try:
        body = json.loads(raw)
    except ValueError as exc:
        raise SourceError("response is not JSON") from exc
    if not isinstance(body, dict) or not isinstance(body.get("data"), list):
        raise SourceError("unexpected response shape")
    return body


def search(query, remote=None, deadline=None, clock=time.monotonic):
    """Every job of up to MAX_PAGES pages. `deadline` is a `clock()` value."""
    jobs = []
    for number in range(1, MAX_PAGES + 1):
        if deadline is not None and clock() > deadline:
            raise DeadlineReached(jobs)
        try:
            body = fetch_page(query, number, remote=remote, deadline=deadline, clock=clock)
        except DeadlineReached as exc:
            raise DeadlineReached(jobs) from exc
        jobs.extend(body["data"])
        total = (body.get("meta") or {}).get("total_pages") or 1
        if number >= total or not body["data"]:
            break
    return jobs


def _one(attrs, name):
    return (attrs.get(name) or {}).get("data") or None


def _many(attrs, name):
    data = (attrs.get(name) or {}).get("data")
    return data if isinstance(data, list) else []


def _name(item):
    return ((item or {}).get("attributes") or {}).get("name") or ""


def slug(name):
    """A country or region name as Get on Board slugs it: "Costa Rica" -> "costa_rica"."""
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return "_".join(plain.lower().split())


def _amount(value):
    if value in (None, ""):
        return None
    try:
        amount = Decimal(str(value))
    except InvalidOperation:
        return None
    return amount if amount > 0 else None


def _description(attrs):
    blocks = []
    for headline_field, body_field in SECTIONS:
        body = html_to_text(attrs.get(body_field))
        if not body:
            continue
        headline = (attrs.get(headline_field) or "").strip() if headline_field else ""
        blocks.append(f"{headline}\n{body}" if headline else body)
    return "\n\n".join(blocks)


def _remote_places(attrs):
    """(text, slugs) of where a remote_local posting is open: its countries and regions.

    The slug is the relationship's id ("argentina", "south_america"): Get on Board's ids are
    already its slugs and, unlike the names, do not change with the site's language.
    slug(name) only covers an item without an id.
    """
    places = [p for p in _many(attrs, "location_tenants") + _many(attrs, "location_regions") if _name(p)]
    return ", ".join(_name(p) for p in places), [str(p.get("id") or slug(_name(p))) for p in places]


def _office_places(attrs):
    """(text, slugs) of where an office or hybrid posting is: its first city with its country,
    and the slug of every city's country. City ids are numeric, so countries are slugged by
    name. Without cities, the plain `countries` list (minus the "Remote" marker)."""
    cities = [c for c in _many(attrs, "location_cities") if c.get("attributes")]
    if cities:
        first = cities[0]["attributes"]
        text = ", ".join(part for part in (first.get("name"), first.get("country")) if part)
        countries = sorted({slug(c["attributes"]["country"]) for c in cities if c["attributes"].get("country")})
        return text, countries
    names = [c for c in attrs.get("countries") or [] if isinstance(c, str) and c and c != "Remote"]
    return ", ".join(names), [slug(c) for c in names]


def _geography(attrs, modality):
    """(location text, country and region slugs) of a posting."""
    if modality == "fully_remote":
        return "", []
    if modality == "remote_local":
        return _remote_places(attrs)
    return _office_places(attrs)


def _url(raw):
    """The posting's public page when it is a safe http(s) URL, else its job page on the site."""
    links = raw.get("links") if isinstance(raw.get("links"), dict) else {}
    public = safe_http_url(links.get("public_url"), max_length=MAX_URL_LENGTH)
    return public or f"{JOB_PAGE_URL}{urllib.parse.quote(str(raw['id']), safe='')}"


def normalize(raw):
    """A job payload as the fields of an Opportunity, plus `remote_modality`. Texts are not
    cut here: the service fits them to the model fields."""
    attrs = raw.get("attributes") or {}
    modality = attrs.get("remote_modality") or ""
    location, countries = _geography(attrs, modality)
    salary_min, salary_max = _amount(attrs.get("min_salary")), _amount(attrs.get("max_salary"))
    has_salary = salary_min is not None or salary_max is not None
    seniority_key = ((_one(attrs, "seniority") or {}).get("attributes") or {}).get("locale_key") or ""
    published = attrs.get("published_at")
    applications = attrs.get("applications_count")
    return {
        "external_id": str(raw["id"]),
        "url": _url(raw),
        "title": (attrs.get("title") or "").strip(),
        "company_name": _name(_one(attrs, "company")),
        "description": _description(attrs),
        "salary_min": salary_min,
        "salary_max": salary_max,
        "salary_currency": SALARY_CURRENCY if has_salary else "",
        "salary_period": SALARY_PERIOD if has_salary else "",
        "work_mode": WORK_MODES.get(modality, ""),
        "remote_modality": modality,
        "location": location,
        "countries": countries,
        "seniority": SENIORITIES.get(seniority_key, ""),
        "tags": [_name(t) for t in _many(attrs, "tags") if _name(t)],
        "published_at": (
            dt.datetime.fromtimestamp(published, tz=dt.timezone.utc)
            if isinstance(published, (int, float)) and not isinstance(published, bool)
            else None
        ),
        "applications_count": applications if isinstance(applications, int) and applications >= 0 else None,
    }
