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
import json
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal, InvalidOperation

from .text import html_to_text

SOURCE = "getonboard"
SEARCH_URL = "https://www.getonbrd.com/api/v0/search/jobs"
JOB_PAGE_URL = "https://www.getonbrd.com/jobs/"
# Generic on purpose: no contact data in the headers.
USER_AGENT = "job-hunt-crm"
TIMEOUT_SECONDS = 10
PER_PAGE = 50
MAX_PAGES = 3
MAX_RESPONSE_BYTES = 5 * 1024 * 1024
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


class DeadlineReached(Exception):
    """The run's time budget ran out; `partial` holds the jobs read so far."""

    def __init__(self, partial):
        super().__init__("time budget reached")
        self.partial = partial


def fetch_page(query, number, remote=None):
    """One page of search results. Raises SourceError, never anything else from I/O."""
    params = {"query": query, "page": number, "per_page": PER_PAGE, "expand": json.dumps(EXPAND)}
    if remote:
        params["remote"] = "true"
    url = f"{SEARCH_URL}?{urllib.parse.urlencode(params)}"
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            raw = response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as exc:
        raise SourceError(f"HTTP {exc.code}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise SourceError(f"unreachable ({exc.__class__.__name__})") from exc
    if len(raw) > MAX_RESPONSE_BYTES:
        raise SourceError("response too large")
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
        body = fetch_page(query, number, remote=remote)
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


def _geography(attrs, modality):
    """(location text, country and region slugs) of a posting."""
    if modality == "fully_remote":
        return "", []
    if modality == "remote_local":
        places = _many(attrs, "location_tenants") + _many(attrs, "location_regions")
        named = [p for p in places if _name(p)]
        return ", ".join(_name(p) for p in named), [str(p.get("id") or slug(_name(p))) for p in named]
    cities = [c for c in _many(attrs, "location_cities") if c.get("attributes")]
    if cities:
        first = cities[0]["attributes"]
        text = ", ".join(part for part in (first.get("name"), first.get("country")) if part)
        countries = sorted({slug(c["attributes"]["country"]) for c in cities if c["attributes"].get("country")})
        return text, countries
    names = [c for c in attrs.get("countries") or [] if isinstance(c, str) and c and c != "Remote"]
    return ", ".join(names), [slug(c) for c in names]


def normalize(raw):
    """A job payload as the fields of an Opportunity, plus `remote_modality`."""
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
        "url": (raw.get("links") or {}).get("public_url") or f"{JOB_PAGE_URL}{raw['id']}",
        "title": (attrs.get("title") or "").strip()[:300],
        "company_name": _name(_one(attrs, "company"))[:200],
        "description": _description(attrs),
        "salary_min": salary_min,
        "salary_max": salary_max,
        "salary_currency": SALARY_CURRENCY if has_salary else "",
        "salary_period": SALARY_PERIOD if has_salary else "",
        "work_mode": WORK_MODES.get(modality, ""),
        "remote_modality": modality,
        "location": location[:200],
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
