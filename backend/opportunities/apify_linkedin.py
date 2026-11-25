"""LinkedIn jobs through Apify (actor `valig/linkedin-jobs-scraper`, pay per result).

Facts this module relies on, from the public Apify API docs (https://docs.apify.com/api/v2):

- `POST /v2/acts/{actorId}/runs` (the actor id uses `~`: `valig~linkedin-jobs-scraper`) takes
  the actor input as the JSON body and answers 201 `{data: {id, status, defaultDatasetId}}`
  without waiting. The optional `maxItems` query parameter caps the charged results.
- `GET /v2/actor-runs/{runId}` answers `{data: {status, defaultDatasetId}}`; terminal states are
  SUCCEEDED, FAILED, ABORTED and TIMED-OUT (READY, RUNNING, TIMING-OUT and ABORTING are not).
- `POST /v2/actor-runs/{runId}/abort` stops a run that is still going.
- `GET /v2/datasets/{datasetId}/items?format=json&clean=true` is a bare JSON array of items.
- Authentication is `Authorization: Bearer <token>`. The token is read only from the
  APIFY_TOKEN environment variable, never goes in a URL, and never appears in an exception
  message or a log line (HTTP errors are reduced to their status code).

The actor's real output is NOT verified against a live run: `normalize` is defensive (every
field is optional except id, url and title) and an unreadable item is skipped, never fatal.

Remote filtering is not applied: the actor input has no verified remote switch, so the
search is not narrowed by work mode. The preferences' work-mode filter and the score handle
it afterwards, using the posting's `workType` when the actor reports one.
"""

import datetime as dt
import json
import os
import random
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal

from .links import safe_http_url
from .text import html_to_text

SOURCE = "linkedin"
API_BASE = "https://api.apify.com/v2"
ACTOR_ID = "valig~linkedin-jobs-scraper"
# Generic on purpose: no contact data in the headers.
USER_AGENT = "job-hunt-crm"
# Per HTTP call; the run's own deadline also caps it.
HTTP_TIMEOUT_SECONDS = 30
POLL_SECONDS = 5
# A dataset download (and every other answer) is cut at this size: the default limit of 50 jobs
# with full descriptions is well under it, and a runaway answer must not fill the memory.
MAX_RESPONSE_BYTES = 10 * 1024 * 1024
CHUNK_BYTES = 64 * 1024
# A status poll or a dataset download that fails for a passing reason (5xx, 429, timeout,
# connection) is tried up to RETRY_ATTEMPTS times, waiting RETRY_BASE_SECONDS, then double.
RETRY_ATTEMPTS = 3
RETRY_BASE_SECONDS = 0.5
# Up to this fraction is added to each wait, so retries of parallel callers do not line up.
RETRY_JITTER = 0.25
MIN_LIMIT, MAX_LIMIT = 1, 1000
MAX_SKIP_IDS = 500
MAX_URL_LENGTH = 500
# Module-level so tests can replace them.
sleep = time.sleep
jitter = random.random

SUCCEEDED = "SUCCEEDED"
FAILED_STATES = {"FAILED", "ABORTED", "TIMED-OUT"}

# experienceLevel (LinkedIn's wording, lowercased) -> JobApplication.Seniority. "Mid-Senior
# level" is ambiguous (semi-senior or senior) and stays unknown rather than guessed.
SENIORITIES = {
    "internship": "junior",
    "entry level": "junior",
    "associate": "semi_senior",
    "director": "lead",
    "executive": "lead",
}
WORK_MODES = {"remote": "remote", "hybrid": "hybrid", "on-site": "onsite", "onsite": "onsite", "on site": "onsite"}


class ApifyError(Exception):
    """Apify could not be read (HTTP error, unreachable, unreadable body, bad run).

    `run_started` is True when the failure came after Apify accepted a run: that run may have
    been billed, so the credit guard charges it (see service._read_linkedin).
    """

    run_started = False
    # A passing failure (5xx, 429, timeout, connection): the same GET may work a moment later.
    retryable = False
    # The run was already aborted when this was raised: nothing left to abort.
    aborted = False


class RateLimited(ApifyError):
    """HTTP 429. `retry_after` is in seconds, or None."""

    retryable = True

    def __init__(self, retry_after=None):
        super().__init__("HTTP 429")
        self.retry_after = retry_after


class RunFailed(ApifyError):
    """The actor run ended FAILED, ABORTED or TIMED-OUT."""


class RunTimeout(ApifyError):
    """The run did not finish in time; it was aborted."""

    aborted = True


class UnreadableItem(ValueError):
    """An item that cannot become a posting (not a dict, or no id, url or title)."""


def api_token():
    """The token from the environment ("" when unset or blank)."""
    return os.environ.get("APIFY_TOKEN", "").strip()


# --- HTTP ----------------------------------------------------------------------


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Apify's API never needs a redirect, and urllib would forward the Authorization header to
    wherever a 3xx points. Refusing it makes any 3xx an HTTPError (so ApifyError("HTTP 3xx"))."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _build_opener(*handlers):
    return urllib.request.build_opener(_NoRedirect, *handlers)


# Built on first use (tests replace it; building it creates an SSL context).
_opener = None


def _get_opener():
    global _opener
    if _opener is None:
        _opener = _build_opener()
    return _opener


def _retry_after(headers):
    value = str((headers or {}).get("Retry-After") or "").strip()
    return int(value) if value.isdigit() else None


def _http(method, url, token, body=None, timeout=HTTP_TIMEOUT_SECONDS, *, max_bytes=MAX_RESPONSE_BYTES, give_up_at=None, clock=time.monotonic):
    """One Apify call, its JSON answer parsed. Raises ApifyError (RateLimited on a 429) whose
    message never carries the token (nor anything from the server's error text). The answer is
    refused past `max_bytes`, and the download is cut when `clock()` passes `give_up_at` (the
    per-call `timeout` only limits each socket operation, so a trickling server could go on).
    An error is `retryable` when it is passing: 5xx, 429, timeout, connection."""
    data = None if body is None else json.dumps(body).encode("utf-8")
    headers = {"Authorization": f"Bearer {token}", "User-Agent": USER_AGENT, "Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with _get_opener().open(request, timeout=timeout) as response:
            chunks, size = [], 0
            while True:
                chunk = response.read(CHUNK_BYTES)
                if not chunk:
                    break
                size += len(chunk)
                if size > max_bytes:
                    raise ApifyError("response too large")
                if give_up_at is not None and clock() > give_up_at:
                    raise ApifyError("download exceeded its time limit")
                chunks.append(chunk)
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise RateLimited(_retry_after(exc.headers)) from None
        error = ApifyError(f"HTTP {exc.code}")
        error.retryable = exc.code >= 500
        raise error from None
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        error = ApifyError(f"unreachable ({exc.__class__.__name__})")
        error.retryable = True
        raise error from None
    try:
        return json.loads(b"".join(chunks))
    except ValueError:
        raise ApifyError("response is not JSON") from None


# --- Actor input -----------------------------------------------------------------


def date_posted_for(max_age_days):
    """The actor's `datePosted` value covering the recency window."""
    if max_age_days <= 1:
        return "r86400"
    if max_age_days <= 7:
        return "r604800"
    return "r2592000"


def clamp_limit(value):
    return max(MIN_LIMIT, min(MAX_LIMIT, int(value)))


def cap_skip_ids(ids):
    """The first MAX_SKIP_IDS ids (callers pass them most recent first)."""
    return list(ids)[:MAX_SKIP_IDS]


def build_input(keyword, location, max_age_days, limit, skip_ids):
    data = {"keywords": keyword}
    if location:
        data["location"] = location
    data["datePosted"] = date_posted_for(max_age_days)
    data["limit"] = clamp_limit(limit)
    skip = cap_skip_ids(skip_ids)
    if skip:
        data["skipJobId"] = skip
    return data


# --- Run lifecycle ------------------------------------------------------------------


def _remaining(deadline, clock):
    return deadline - clock()


def _abort(run_id, token):
    """Stops a run, best effort: it never raises (the caller is already failing with its own,
    more useful error)."""
    try:
        _http("POST", f"{API_BASE}/actor-runs/{run_id}/abort", token, timeout=HTTP_TIMEOUT_SECONDS)
    except Exception:  # noqa: BLE001 - nothing an abort does may hide the original error
        pass


def _get_with_retries(url, token, deadline, clock, **limits):
    """A GET that is tried up to RETRY_ATTEMPTS times while it fails for a passing reason (5xx,
    429, timeout, connection), waiting 0.5 s, then 1 s (plus jitter), or the Retry-After of a
    429 if longer. Never waits past `deadline`: with less time left than the wait, the error is
    raised at once. Any other error (a 4xx, an unreadable answer) is raised on the first try."""
    attempt = 0
    if limits:  # a bounded download is also timed on the caller's clock
        limits = {**limits, "clock": clock}
    while True:
        try:
            return _http("GET", url, token, timeout=HTTP_TIMEOUT_SECONDS, **limits)
        except ApifyError as exc:
            attempt += 1
            if not exc.retryable or attempt >= RETRY_ATTEMPTS:
                raise
            wait = RETRY_BASE_SECONDS * 2 ** (attempt - 1)
            wait += wait * RETRY_JITTER * jitter()
            if isinstance(exc, RateLimited) and exc.retry_after:
                wait = max(wait, exc.retry_after)
            if wait >= _remaining(deadline, clock):
                raise
            sleep(wait)


def run_actor(
    actor_input, token, timeout_seconds, max_items, clock=time.monotonic, actor_id=ACTOR_ID, max_charge_usd=None,
    max_response_bytes=MAX_RESPONSE_BYTES,
):
    """Starts one run, waits for it (at most `timeout_seconds`) and returns its dataset items.

    The same lifecycle serves every actor (`actor_id` uses `~`, e.g. the posts actor in
    apify_posts). On timeout the run is aborted and RunTimeout is raised; a run that ends FAILED,
    ABORTED or TIMED-OUT raises RunFailed. `max_items` also goes to Apify as `maxItems`, a hard
    cap on what a pay-per-result run may charge; `max_charge_usd`, when given, goes as
    `maxTotalChargeUsd`, the cap that applies to pay-per-event actors.

    Once Apify accepted the run, whatever goes wrong (an Apify error or an unexpected one) makes a
    best-effort abort first, so a run nobody reads is not left running (and billing). The status
    poll and the dataset download are retried a little (see `_get_with_retries`); the start call
    never is, because repeating it could start a second billed run.
    """
    deadline = clock() + timeout_seconds
    caps = {"maxItems": int(max_items)}
    if max_charge_usd is not None:
        caps["maxTotalChargeUsd"] = f"{float(max_charge_usd):.5f}".rstrip("0").rstrip(".")
    start_url = f"{API_BASE}/acts/{_path_id(actor_id, 'actor')}/runs?{urllib.parse.urlencode(caps)}"
    started = _http("POST", start_url, token, actor_input, timeout=HTTP_TIMEOUT_SECONDS)
    run = started.get("data") if isinstance(started, dict) else None
    if not isinstance(run, dict):
        raise ApifyError("unexpected response starting the run")
    run_id = _path_id(run.get("id"), "run")
    try:
        return _read_run(run_id, token, deadline, timeout_seconds, max_items, clock, max_response_bytes)
    except Exception as exc:
        if isinstance(exc, ApifyError):
            exc.run_started = True  # Apify accepted the run: it may be billed even though this failed
        if not getattr(exc, "aborted", False):
            _abort(run_id, token)
        raise


def _path_id(value, what):
    """An id from the API as one URL path segment. Only text or integers are ids: anything else
    (or a blank) is a malformed answer, and the value is quoted so it cannot add path or query."""
    if isinstance(value, bool) or not isinstance(value, (str, int)) or not str(value).strip():
        raise ApifyError(f"unexpected {what} id")
    return urllib.parse.quote(str(value), safe="")


def _read_run(run_id, token, deadline, timeout_seconds, max_items, clock, max_response_bytes):
    while True:
        state = _get_with_retries(f"{API_BASE}/actor-runs/{run_id}", token, deadline, clock)
        run = state.get("data") if isinstance(state, dict) else None
        if not isinstance(run, dict):
            raise ApifyError("unexpected response polling the run")
        status = run.get("status")
        if status == SUCCEEDED:
            break
        if status in FAILED_STATES:
            raise RunFailed(f"run ended {status}")
        remaining = _remaining(deadline, clock)
        if remaining <= 0:
            _abort(run_id, token)
            raise RunTimeout(f"run did not finish within {timeout_seconds} s and was aborted")
        sleep(min(POLL_SECONDS, remaining))
    dataset_id = _path_id(run.get("defaultDatasetId"), "dataset")
    query = urllib.parse.urlencode({"format": "json", "clean": "true", "limit": int(max_items)})
    # The run succeeded and is paid for: the download may use one more HTTP timeout past the
    # deadline (the slack service._manual_timeout reserves), but no longer than that.
    items = _get_with_retries(
        f"{API_BASE}/datasets/{dataset_id}/items?{query}", token, deadline, clock,
        max_bytes=max_response_bytes, give_up_at=deadline + HTTP_TIMEOUT_SECONDS,
    )
    if not isinstance(items, list):
        raise ApifyError("unexpected dataset shape")
    return items


# --- normalize ---------------------------------------------------------------------


def parse_posted_date(value):
    """`postedDate` ("YYYY-MM-DD" or an ISO datetime) as an aware UTC datetime; midnight for a
    date only; None when missing or unreadable."""
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    try:
        parsed = dt.datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


# One amount, or a range "90,000 - 120,000" / "90k to 120k" / "120,000/yr - USD 150,000/yr".
# Only the first matched range is read: numbers elsewhere in the text are not salary.
_NUMBER = r"\d[\d,]*(?:\.\d+)?(?:\s*[kK])?(?!\w)"
_RANGE = re.compile(
    rf"(?<![\d,.])(?P<low>{_NUMBER})"
    rf"(?:\s*/\s*[A-Za-z]+)?(?:\s*(?:-|\u2013|\u2014|to)\s*(?:US\$|USD|EUR|\u20ac|\$)?\s*(?P<high>{_NUMBER}))?"
)
# Only an explicit currency counts: a bare "$" is ambiguous (USD, CAD, AUD, ARS...).
_USD = re.compile(r"\bUS\$|\bUSD\b")
_EUR = re.compile(r"€|\bEUR\b")
_PERIODS = (
    (re.compile(r"/\s*h(?:ou)?r\b|\bhour", re.I), "hourly"),
    (re.compile(r"/\s*y(?:ea)?r\b|\byear|\bannual", re.I), "yearly"),
    (re.compile(r"/\s*mo(?:nth)?\b|\bmonth", re.I), "monthly"),
)
NO_SALARY = (None, None, "", "")


def _salary(text):
    """(min, max, currency, period) of a salary text like "USD 120,000/yr - 150,000/yr". Anything
    without an explicit currency (USD, US$, EUR or the euro sign; never a bare "$") and exactly
    one period stays unknown: a wrong guess would distort the salary filter."""
    if not isinstance(text, str) or not text.strip():
        return NO_SALARY
    is_usd, is_eur = bool(_USD.search(text)), bool(_EUR.search(text))
    periods = {name for pattern, name in _PERIODS if pattern.search(text)}
    # Two currencies or two periods ("5,000 per month for 1 year") are ambiguous: unknown.
    if is_usd == is_eur or len(periods) != 1:
        return NO_SALARY
    found = _RANGE.search(text)
    if not found:
        return NO_SALARY
    amounts = [_amount(found.group("low"))]
    if found.group("high"):
        amounts.append(_amount(found.group("high")))
    if any(a <= 0 for a in amounts):
        return NO_SALARY
    return min(amounts), max(amounts), "USD" if is_usd else "EUR", periods.pop()


def _amount(text):
    thousands = text.strip().lower().endswith("k")
    value = Decimal(text.strip().rstrip("kK").strip().replace(",", ""))
    return value * 1000 if thousands else value


def _text(value):
    return value.strip() if isinstance(value, str) else ""


def _description(item):
    plain = _text(item.get("description"))
    return plain or html_to_text(item.get("descriptionHtml") if isinstance(item.get("descriptionHtml"), str) else "")


def normalize(item):
    """An actor item as the posting dict `getonboard.normalize` returns. Raises only
    UnreadableItem (the item is not usable); every other field is optional."""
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
    url = safe_http_url(item.get("url"), max_length=MAX_URL_LENGTH)
    title = _text(item.get("title"))
    if not url or not title:
        raise UnreadableItem("no url or title")
    salary_min, salary_max, currency, period = _salary(item.get("salary"))
    contract = _text(item.get("contractType"))
    applications = item.get("applicationsCount")
    return {
        "external_id": str(raw_id).strip(),
        "url": url,
        "title": title,
        "company_name": _text(item.get("companyName")),
        "description": _description(item),
        "salary_min": salary_min,
        "salary_max": salary_max,
        "salary_currency": currency,
        "salary_period": period,
        "work_mode": WORK_MODES.get(_text(item.get("workType")).lower(), ""),
        # Get on Board's own vocabulary: LinkedIn has no equivalent, so geography filters see
        # "no information" and keep the posting.
        "remote_modality": "",
        "location": _text(item.get("location")),
        "countries": [],
        "seniority": SENIORITIES.get(_text(item.get("experienceLevel")).lower(), ""),
        "tags": [contract] if contract else [],
        "published_at": parse_posted_date(item.get("postedDate")),
        "applications_count": (
            applications if isinstance(applications, int) and not isinstance(applications, bool) and applications >= 0 else None
        ),
    }
