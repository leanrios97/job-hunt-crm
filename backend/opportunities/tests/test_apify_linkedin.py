"""Apify LinkedIn client and normalize (HTTP always mocked; the token is a dummy)."""

import datetime as dt
import email.message
import json
import urllib.error
import urllib.request

import pytest

from opportunities import apify_linkedin as apify

TOKEN = "apify_api_DUMMYSECRET123"

SAMPLE = {
    "id": "3912345678",
    "url": "https://www.linkedin.com/jobs/view/3912345678",
    "title": "Senior Python Developer",
    "location": "Buenos Aires, Argentina",
    "companyName": "Acme",
    "companyUrl": "https://www.linkedin.com/company/acme",
    "recruiterName": "Jane",
    "experienceLevel": "Mid-Senior level",
    "contractType": "Full-time",
    "workType": "Remote",
    "sector": "Software Development",
    "salary": "$120,000.00/yr - $150,000.00/yr",
    "applyType": "EASY_APPLY",
    "postedTimeAgo": "2 days ago",
    "postedDate": "2025-06-10",
    "applicationsCount": "Over 200 applicants",
    "description": "We use Python and Django.",
    "descriptionHtml": "<p>We use Python and Django.</p>",
}


# --- normalize ---------------------------------------------------------------


def test_normalize_documented_sample():
    p = apify.normalize(SAMPLE)
    assert p["external_id"] == "3912345678"
    assert p["url"] == SAMPLE["url"]
    assert p["title"] == "Senior Python Developer"
    assert p["company_name"] == "Acme"
    assert p["location"] == "Buenos Aires, Argentina"
    assert p["description"] == "We use Python and Django."
    assert p["published_at"] == dt.datetime(2025, 6, 10, tzinfo=dt.timezone.utc)
    assert p["work_mode"] == "remote"
    assert p["remote_modality"] == ""
    assert p["countries"] == []
    assert p["tags"] == ["Full-time"]
    # A bare "$" is ambiguous (USD, CAD, AUD, ARS...): the documented sample stays unparsed.
    assert (p["salary_min"], p["salary_max"], p["salary_currency"], p["salary_period"]) == (None, None, "", "")
    assert p["applications_count"] is None  # "Over 200 applicants" is text, not a count


def test_normalize_same_keys_as_getonboard():
    from opportunities import getonboard
    from opportunities.tests.fixtures import job

    assert set(apify.normalize(SAMPLE)) == set(getonboard.normalize(job("a")))


@pytest.mark.parametrize("missing", ["id", "url", "title"])
def test_normalize_drops_items_missing_the_essentials(missing):
    item = {k: v for k, v in SAMPLE.items() if k != missing}
    with pytest.raises(apify.UnreadableItem):
        apify.normalize(item)


@pytest.mark.parametrize(
    "bad",
    [None, "text", 5, [], {"id": "", "url": "u", "title": "t"}, {"id": None, "url": "https://x.example/1", "title": "t"}],
)
def test_normalize_never_raises_anything_else(bad):
    with pytest.raises(apify.UnreadableItem):
        apify.normalize(bad)


def test_normalize_tolerates_sparse_item_and_numeric_id():
    p = apify.normalize({"id": 42, "url": "https://www.linkedin.com/jobs/view/42", "title": " Dev ", "description": None})
    assert p["external_id"] == "42" and p["title"] == "Dev"
    assert p["description"] == "" and p["company_name"] == "" and p["published_at"] is None
    assert p["work_mode"] == "" and p["seniority"] == "" and p["tags"] == []
    assert p["salary_min"] is None and p["salary_currency"] == "" and p["applications_count"] is None


def test_normalize_rejects_unsafe_url():
    with pytest.raises(apify.UnreadableItem):
        apify.normalize({"id": "1", "url": "javascript:alert(1)", "title": "t"})


def test_description_falls_back_to_html_text():
    p = apify.normalize({"id": "1", "url": "https://x.example/1", "title": "t", "descriptionHtml": "<p>Hi</p><p>there</p>"})
    assert p["description"] == "Hi\n\nthere"


@pytest.mark.parametrize(
    "value, expected",
    [
        ("2025-06-10", dt.datetime(2025, 6, 10, tzinfo=dt.timezone.utc)),
        ("2025-06-10T13:45:00Z", dt.datetime(2025, 6, 10, 13, 45, tzinfo=dt.timezone.utc)),
        ("2025-06-10T13:45:00.123Z", dt.datetime(2025, 6, 10, 13, 45, 0, 123000, tzinfo=dt.timezone.utc)),
        ("2025-06-10T13:45:00+02:00", dt.datetime(2025, 6, 10, 11, 45, tzinfo=dt.timezone.utc)),
        ("2025-06-10T13:45:00", dt.datetime(2025, 6, 10, 13, 45, tzinfo=dt.timezone.utc)),
        (" 2025-06-10 ", dt.datetime(2025, 6, 10, tzinfo=dt.timezone.utc)),
        ("", None),
        (None, None),
        ("yesterday", None),
        ("2025-13-45", None),
        (20250610, None),
        (True, None),
    ],
)
def test_published_at_parsing(value, expected):
    assert apify.parse_posted_date(value) == expected


def test_normalize_odd_fields():
    item = dict(
        SAMPLE, salary="Competitive", workType="Full-time", experienceLevel="Director", contractType=None,
        applicationsCount=17, postedDate="garbage",
    )
    p = apify.normalize(item)
    assert p["salary_min"] is None and p["salary_period"] == ""
    assert p["work_mode"] == "" and p["seniority"] == "lead" and p["tags"] == []
    assert p["applications_count"] == 17 and p["published_at"] is None


@pytest.mark.parametrize(
    "work_type, expected", [("Remote", "remote"), ("On-site", "onsite"), ("Hybrid", "hybrid"), ("", ""), (None, ""), (3, "")]
)
def test_work_mode(work_type, expected):
    assert apify.normalize(dict(SAMPLE, workType=work_type))["work_mode"] == expected


@pytest.mark.parametrize(
    "level, expected",
    [
        ("Entry level", "junior"), ("Internship", "junior"), ("Associate", "semi_senior"), ("Mid-Senior level", ""),
        ("Director", "lead"), ("Executive", "lead"), ("Not Applicable", ""), (None, ""),
    ],
)
def test_seniority(level, expected):
    assert apify.normalize(dict(SAMPLE, experienceLevel=level))["seniority"] == expected


@pytest.mark.parametrize(
    "text, expected",
    [
        ("$120,000/yr - $150,000/yr", (None, None, "", "")),
        ("USD 120,000/yr - USD 150,000/yr", (120000, 150000, "USD", "yearly")),
        ("USD 90,000 - 120,000 per year", (90000, 120000, "USD", "yearly")),
        ("US$ 90k - 120k / year", (90000, 120000, "USD", "yearly")),
        ("USD 5,000 per month", (5000, 5000, "USD", "monthly")),
        ("$50/hr", (None, None, "", "")),
        ("USD 50/hr", (50, 50, "USD", "hourly")),
        ("€60,000 a year", (60000, 60000, "EUR", "yearly")),
        ("CA$90,000/yr", (None, None, "", "")),
        ("C$90,000/yr", (None, None, "", "")),
        ("$120,000 for 1 year", (None, None, "", "")),
        ("USD 5,000 per month for 1 year", (None, None, "", "")),
        ("$100,000", (None, None, "", "")),
        ("", (None, None, "", "")),
        (None, (None, None, "", "")),
    ],
)
def test_salary_parsing(text, expected):
    p = apify.normalize(dict(SAMPLE, salary=text))
    got = (p["salary_min"], p["salary_max"], p["salary_currency"], p["salary_period"])
    assert got == expected


# --- actor input -------------------------------------------------------------


@pytest.mark.parametrize(
    "days, expected", [(1, "r86400"), (0, "r86400"), (2, "r604800"), (7, "r604800"), (8, "r2592000"), (30, "r2592000")]
)
def test_date_posted_mapping(days, expected):
    assert apify.date_posted_for(days) == expected


def test_build_input_without_location_and_with_skip_ids():
    data = apify.build_input("python", "", 7, 50, ["1", "2"])
    assert data == {"keywords": "python", "datePosted": "r604800", "limit": 50, "skipJobId": ["1", "2"]}
    assert "urlParam" not in data and "location" not in data


def test_build_input_location_and_empty_skip():
    data = apify.build_input("python", "Argentina", 1, 5, [])
    assert data["location"] == "Argentina" and "skipJobId" not in data


@pytest.mark.parametrize("value, expected", [(0, 1), (-4, 1), (50, 50), (5000, 1000)])
def test_clamp_limit(value, expected):
    assert apify.clamp_limit(value) == expected


def test_cap_skip_ids_keeps_first_500():
    ids = [str(i) for i in range(900)]
    assert apify.cap_skip_ids(ids) == ids[:500]


# --- run lifecycle (HTTP mocked at _http) ------------------------------------


class FakeApify:
    """Routes the Apify endpoints; `statuses` is the sequence of run states polled."""

    def __init__(self, statuses=("RUNNING", "SUCCEEDED"), items=(), start_error=None, items_error=None):
        self.calls, self.statuses, self.items = [], list(statuses), items
        self.start_error, self.items_error = start_error, items_error

    def __call__(self, method, url, token, body=None, timeout=30, **kwargs):
        self.calls.append((method, url, token, body))
        if method == "POST" and url.startswith(apify.API_BASE + "/acts/valig~linkedin-jobs-scraper/runs"):
            if self.start_error:
                raise self.start_error
            return {"data": {"id": "RUN1", "status": "READY", "defaultDatasetId": "DS1"}}
        if method == "GET" and "/actor-runs/RUN1" in url:
            status = self.statuses.pop(0) if len(self.statuses) > 1 else self.statuses[0]
            return {"data": {"id": "RUN1", "status": status, "defaultDatasetId": "DS1"}}
        if method == "POST" and url.split("?")[0].endswith("/actor-runs/RUN1/abort"):
            return {"data": {"status": "ABORTED"}}
        if method == "GET" and "/datasets/DS1/items" in url:
            if self.items_error:
                raise self.items_error
            return self.items
        raise AssertionError(f"unexpected call {method} {url}")


@pytest.fixture
def fake(monkeypatch):
    def install(**kwargs):
        f = FakeApify(**kwargs)
        monkeypatch.setattr(apify, "_http", f)
        monkeypatch.setattr(apify, "sleep", lambda s: None)
        return f

    return install


def clock_ticking(step=1.0):
    state = {"t": 0.0}

    def clock():
        state["t"] += step
        return state["t"]

    return clock


def paths(f):
    return [(m, u.split("?")[0]) for m, u, *_ in f.calls]


def test_successful_run_returns_items(fake):
    f = fake(items=[SAMPLE])
    items = apify.run_actor({"keywords": "python"}, TOKEN, timeout_seconds=240, max_items=50, clock=clock_ticking())
    assert items == [SAMPLE]
    assert paths(f)[0] == ("POST", apify.API_BASE + "/acts/valig~linkedin-jobs-scraper/runs")
    assert paths(f)[-1] == ("GET", apify.API_BASE + "/datasets/DS1/items")
    assert "format=json" in f.calls[-1][1] and "clean=true" in f.calls[-1][1]
    assert f.calls[0][3] == {"keywords": "python"}
    assert all(c[2] == TOKEN for c in f.calls)
    assert all(TOKEN not in c[1] for c in f.calls)  # never in a URL


def test_empty_dataset_is_not_an_error(fake):
    fake(items=[])
    assert apify.run_actor({}, TOKEN, timeout_seconds=240, max_items=5, clock=clock_ticking()) == []


@pytest.mark.parametrize("status", ["FAILED", "ABORTED", "TIMED-OUT"])
def test_unsuccessful_run_raises_run_failed(fake, status):
    fake(statuses=["RUNNING", status])
    with pytest.raises(apify.RunFailed) as exc:
        apify.run_actor({}, TOKEN, timeout_seconds=240, max_items=5, clock=clock_ticking())
    assert status in str(exc.value) and TOKEN not in str(exc.value)


def test_timeout_aborts_the_run_and_raises(fake):
    f = fake(statuses=["RUNNING"])
    with pytest.raises(apify.RunTimeout) as exc:
        apify.run_actor({}, TOKEN, timeout_seconds=10, max_items=5, clock=clock_ticking(step=3))
    assert ("POST", apify.API_BASE + "/actor-runs/RUN1/abort") in paths(f)
    assert TOKEN not in str(exc.value)


def test_abort_failure_still_raises_timeout(fake, monkeypatch):
    f = fake(statuses=["RUNNING"])

    def flaky(method, url, token, body=None, timeout=30, **kwargs):
        if url.split("?")[0].endswith("/abort"):
            raise apify.ApifyError("HTTP 500")
        return f(method, url, token, body, timeout)

    monkeypatch.setattr(apify, "_http", flaky)
    with pytest.raises(apify.RunTimeout):
        apify.run_actor({}, TOKEN, timeout_seconds=10, max_items=5, clock=clock_ticking(step=3))


def test_dataset_read_failure_propagates(fake):
    fake(items_error=apify.ApifyError("HTTP 500"))
    with pytest.raises(apify.ApifyError):
        apify.run_actor({}, TOKEN, timeout_seconds=240, max_items=5, clock=clock_ticking())


def test_unexpected_dataset_shape_is_an_error(fake):
    fake(items={"oops": 1})
    with pytest.raises(apify.ApifyError):
        apify.run_actor({}, TOKEN, timeout_seconds=240, max_items=5, clock=clock_ticking())


def test_max_items_is_sent_as_cost_guard(fake):
    f = fake(items=[])
    apify.run_actor({}, TOKEN, timeout_seconds=240, max_items=33, clock=clock_ticking())
    assert "maxItems=33" in f.calls[0][1]


# --- _http: status mapping, token never leaks --------------------------------


class _Resp:
    def __init__(self, body):
        self._b, self._pos = body, 0

    def read(self, n=-1):
        chunk, self._pos = self._b[self._pos:self._pos + n], self._pos + n
        return chunk

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class _Opener:
    """Stands in for the module's opener: `fn(request, timeout=None)` is the whole network."""

    def __init__(self, fn):
        self.fn = fn

    def open(self, request, timeout=None):
        return self.fn(request, timeout=timeout)


def _http_error(code, headers=None):
    return urllib.error.HTTPError("https://api.apify.com/v2/x", code, f"msg with {TOKEN}", headers or {}, None)


@pytest.mark.parametrize("code", [401, 403, 400, 404, 500, 503])
def test_http_errors_become_apify_error_without_token(monkeypatch, code):
    def boom(request, timeout=None):
        raise _http_error(code)

    monkeypatch.setattr(apify, "_opener", _Opener(boom))
    with pytest.raises(apify.ApifyError) as exc:
        apify._http("GET", apify.API_BASE + "/actor-runs/R", TOKEN)
    assert f"HTTP {code}" in str(exc.value) and TOKEN not in str(exc.value) and TOKEN not in repr(exc.value)
    assert not isinstance(exc.value, apify.RateLimited)


def test_http_429_is_rate_limited_with_retry_after(monkeypatch):
    def boom(request, timeout=None):
        raise _http_error(429, {"Retry-After": "120"})

    monkeypatch.setattr(apify, "_opener", _Opener(boom))
    with pytest.raises(apify.RateLimited) as exc:
        apify._http("POST", apify.API_BASE + "/x", TOKEN, {"a": 1})
    assert exc.value.retry_after == 120 and TOKEN not in str(exc.value)


def test_network_errors_become_apify_error(monkeypatch):
    def boom(request, timeout=None):
        raise urllib.error.URLError(f"cannot reach {TOKEN}")

    monkeypatch.setattr(apify, "_opener", _Opener(boom))
    with pytest.raises(apify.ApifyError) as exc:
        apify._http("GET", apify.API_BASE + "/x", TOKEN)
    assert TOKEN not in str(exc.value)


def test_http_sends_bearer_header_and_json_body(monkeypatch):
    seen = {}

    def ok(request, timeout=None):
        seen["req"] = request
        return _Resp(json.dumps({"data": {"id": "R"}}).encode())

    monkeypatch.setattr(apify, "_opener", _Opener(ok))
    out = apify._http("POST", apify.API_BASE + "/x", TOKEN, {"a": 1})
    req = seen["req"]
    assert out == {"data": {"id": "R"}}
    assert req.get_header("Authorization") == f"Bearer {TOKEN}"
    assert json.loads(req.data) == {"a": 1} and TOKEN not in req.full_url


def test_non_json_body_is_an_error(monkeypatch):
    monkeypatch.setattr(apify, "_opener", _Opener(lambda r, timeout=None: _Resp(b"<html>")))
    with pytest.raises(apify.ApifyError):
        apify._http("GET", apify.API_BASE + "/x", TOKEN)


def test_api_token_reads_env_only(monkeypatch):
    assert apify.api_token() == ""
    monkeypatch.setenv("APIFY_TOKEN", f"  {TOKEN} ")
    assert apify.api_token() == TOKEN


# --- redirects never carry the Authorization header ---------------------------


class _FakeHTTPS(urllib.request.HTTPSHandler):
    """Answers every HTTPS request from memory (no socket) and records it. The first host
    redirects to another one; the second would receive whatever headers were forwarded."""

    def __init__(self):
        # No super().__init__(): it would build a real SSL context, which this test never needs.
        self._debuglevel = 0
        self.requests = []

    def https_open(self, req):
        import io
        import urllib.response

        self.requests.append((req.full_url, req.get_header("Authorization")))
        if "evil.example" in req.full_url:
            return urllib.response.addinfourl(io.BytesIO(b"{}"), {}, req.full_url, 200)
        headers = email.message.Message()
        headers["Location"] = "https://evil.example/steal"
        response = urllib.response.addinfourl(io.BytesIO(b""), headers, req.full_url, 302)
        response.msg = "Found"
        return response


def test_a_redirect_is_an_error_and_is_never_followed(monkeypatch):
    fake_https = _FakeHTTPS()
    monkeypatch.setattr(apify, "_opener", apify._build_opener(fake_https))
    with pytest.raises(apify.ApifyError) as exc:
        apify._http("GET", apify.API_BASE + "/actor-runs/R", TOKEN)
    assert str(exc.value) == "HTTP 302" and TOKEN not in str(exc.value)
    # One request only: nothing (token included) was sent to the redirect target.
    assert [url for url, _ in fake_https.requests] == [apify.API_BASE + "/actor-runs/R"]


# --- ids from the API are encoded and typed -----------------------------------


class IdFake:
    """Serves a run and a dataset with the given ids and records every URL."""

    def __init__(self, run_id, dataset_id="DS1"):
        self.run_id, self.dataset_id, self.urls = run_id, dataset_id, []

    def __call__(self, method, url, token, body=None, timeout=30, **kwargs):
        self.urls.append(url)
        if method == "POST" and "/runs" in url:
            return {"data": {"id": self.run_id, "status": "READY", "defaultDatasetId": self.dataset_id}}
        if method == "GET" and "/actor-runs/" in url:
            return {"data": {"status": "SUCCEEDED", "defaultDatasetId": self.dataset_id}}
        return []


@pytest.mark.parametrize("run_id, encoded", [("../x", "..%2Fx"), ("a?b", "a%3Fb"), ("a#b/c", "a%23b%2Fc"), (123, "123")])
def test_run_id_is_url_encoded_in_every_path(monkeypatch, run_id, encoded):
    f = IdFake(run_id)
    monkeypatch.setattr(apify, "_http", f)
    monkeypatch.setattr(apify, "sleep", lambda s: None)
    apify.run_actor({}, TOKEN, timeout_seconds=60, max_items=5, clock=clock_ticking())
    poll = [u for u in f.urls if "/actor-runs/" in u]
    assert poll == [f"{apify.API_BASE}/actor-runs/{encoded}"]
    assert all("../" not in u and "/x?" not in u for u in f.urls)


@pytest.mark.parametrize("bad", [{"a": 1}, ["x"], True, "", None, 1.5])
def test_run_and_dataset_ids_must_be_text_or_integers(monkeypatch, bad):
    monkeypatch.setattr(apify, "_http", IdFake(bad))
    with pytest.raises(apify.ApifyError):
        apify.run_actor({}, TOKEN, timeout_seconds=60, max_items=5, clock=clock_ticking())
    monkeypatch.setattr(apify, "_http", IdFake("RUN1", dataset_id=bad))
    monkeypatch.setattr(apify, "sleep", lambda s: None)
    with pytest.raises(apify.ApifyError):
        apify.run_actor({}, TOKEN, timeout_seconds=60, max_items=5, clock=clock_ticking())


def test_an_error_after_the_run_started_is_marked_as_started(fake):
    fake(statuses=["FAILED"])
    with pytest.raises(apify.RunFailed) as exc:
        apify.run_actor({}, TOKEN, timeout_seconds=60, max_items=5, clock=clock_ticking())
    assert exc.value.run_started is True


def test_an_error_starting_the_run_is_not_marked_as_started(fake):
    fake(start_error=apify.ApifyError("HTTP 401"))
    with pytest.raises(apify.ApifyError) as exc:
        apify.run_actor({}, TOKEN, timeout_seconds=60, max_items=5, clock=clock_ticking())
    assert exc.value.run_started is False


# --- resilience: retries, abort after a started run, download limits ------------------


class Time:
    """A fake clock whose sleep advances it: nothing here ever really sleeps."""

    def __init__(self):
        self.t, self.sleeps = 0.0, []

    def clock(self):
        return self.t

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.t += seconds


def retryable(error=None, message="HTTP 503"):
    error = error or apify.ApifyError(message)
    error.retryable = True
    return error


class Scripted:
    """Serves one run; `poll` and `dataset` are the answers (or errors) of those calls, in order."""

    def __init__(self, poll=(), dataset=(), abort_error=None):
        self.poll, self.dataset, self.abort_error = list(poll), list(dataset), abort_error
        self.calls, self.kwargs = [], {}

    def __call__(self, method, url, token, body=None, timeout=30, **kwargs):
        if method == "POST" and "/runs" in url:
            kind = "start"
        elif url.endswith("/abort"):
            kind = "abort"
        elif "/datasets/" in url:
            kind = "dataset"
        else:
            kind = "poll"
        self.calls.append(kind)
        self.kwargs[kind] = kwargs
        if kind == "start":
            return {"data": {"id": "RUN1", "status": "READY", "defaultDatasetId": "DS1"}}
        if kind == "abort":
            if self.abort_error:
                raise self.abort_error
            return {"data": {"status": "ABORTED"}}
        queue = self.poll if kind == "poll" else self.dataset
        if queue:
            answer = queue.pop(0)
        else:
            answer = {"data": {"status": "SUCCEEDED", "defaultDatasetId": "DS1"}} if kind == "poll" else []
        if isinstance(answer, Exception):
            raise answer
        return answer


@pytest.fixture
def scripted(monkeypatch):
    time_ = Time()

    def install(**kwargs):
        f = Scripted(**kwargs)
        monkeypatch.setattr(apify, "_http", f)
        monkeypatch.setattr(apify, "sleep", time_.sleep)
        monkeypatch.setattr(apify, "jitter", lambda: 0.0)
        return f, time_

    return install


def run_scripted(time_, timeout_seconds=240, **kwargs):
    return apify.run_actor({}, TOKEN, timeout_seconds=timeout_seconds, max_items=5, clock=time_.clock, **kwargs)


def test_a_failing_poll_is_retried_with_exponential_backoff(scripted):
    f, time_ = scripted(poll=[retryable(), retryable()], dataset=[[SAMPLE]])
    assert run_scripted(time_) == [SAMPLE]
    assert f.calls.count("poll") == 3 and time_.sleeps == [0.5, 1.0]
    assert "abort" not in f.calls


def test_the_backoff_has_jitter(scripted, monkeypatch):
    f, time_ = scripted(poll=[retryable(), retryable()])
    monkeypatch.setattr(apify, "jitter", lambda: 1.0)
    run_scripted(time_)
    assert time_.sleeps == [pytest.approx(0.5 * (1 + apify.RETRY_JITTER)), pytest.approx(1.0 * (1 + apify.RETRY_JITTER))]


def test_a_poll_that_keeps_failing_gives_up_after_three_attempts_and_aborts_the_run(scripted):
    f, time_ = scripted(poll=[retryable(), retryable(), retryable(), retryable()])
    with pytest.raises(apify.ApifyError) as exc:
        run_scripted(time_)
    assert f.calls.count("poll") == 3 and exc.value.run_started is True
    assert f.calls.count("abort") == 1


def test_a_failing_dataset_download_is_retried(scripted):
    f, time_ = scripted(dataset=[retryable(), [SAMPLE]])
    assert run_scripted(time_) == [SAMPLE]
    assert f.calls.count("dataset") == 2 and time_.sleeps == [0.5]


def test_a_429_honors_retry_after(scripted):
    f, time_ = scripted(poll=[retryable(apify.RateLimited(retry_after=7))])
    run_scripted(time_)
    assert time_.sleeps == [7] and f.calls.count("poll") == 2


def test_a_retry_after_beyond_the_deadline_is_not_waited_for(scripted):
    f, time_ = scripted(poll=[retryable(apify.RateLimited(retry_after=7200))])
    with pytest.raises(apify.RateLimited) as exc:
        run_scripted(time_, timeout_seconds=100)
    assert time_.sleeps == [] and f.calls.count("poll") == 1 and exc.value.run_started is True


def test_other_errors_are_not_retried(scripted):
    f, time_ = scripted(poll=[apify.ApifyError("HTTP 404")])
    with pytest.raises(apify.ApifyError):
        run_scripted(time_)
    assert f.calls.count("poll") == 1 and time_.sleeps == []


def test_retries_never_pass_the_deadline(scripted):
    f, time_ = scripted(poll=[retryable(), retryable(), retryable()])
    with pytest.raises(apify.ApifyError):
        run_scripted(time_, timeout_seconds=1)
    # 0.5 s fits in the 1 s left; the next 1 s wait does not.
    assert time_.sleeps == [0.5] and f.calls.count("poll") == 2


def test_the_start_call_is_never_retried(monkeypatch):
    calls = []

    def start_fails(method, url, token, body=None, timeout=30, **kwargs):
        calls.append(method)
        raise retryable()

    monkeypatch.setattr(apify, "_http", start_fails)
    monkeypatch.setattr(apify, "sleep", lambda s: pytest.fail("slept"))
    with pytest.raises(apify.ApifyError) as exc:
        apify.run_actor({}, TOKEN, timeout_seconds=60, max_items=5, clock=Time().clock)
    assert calls == ["POST"] and exc.value.run_started is False


@pytest.mark.parametrize("error", [apify.ApifyError("response too large"), RuntimeError("bug"), apify.RunFailed("run ended FAILED")])
def test_any_error_after_the_run_started_aborts_it_best_effort(scripted, error):
    f, time_ = scripted(dataset=[error])
    with pytest.raises(type(error)):
        run_scripted(time_)
    assert f.calls.count("abort") == 1


def test_a_failing_abort_never_masks_the_original_error(scripted):
    f, time_ = scripted(dataset=[apify.ApifyError("response too large")], abort_error=RuntimeError("abort bug"))
    with pytest.raises(apify.ApifyError, match="too large"):
        run_scripted(time_)
    f, time_ = scripted(dataset=[RuntimeError("original")], abort_error=apify.ApifyError("HTTP 500"))
    with pytest.raises(RuntimeError, match="original"):
        run_scripted(time_)


def test_a_timeout_aborts_exactly_once(scripted):
    f, time_ = scripted(poll=[{"data": {"status": "RUNNING"}}] * 50)
    with pytest.raises(apify.RunTimeout):
        run_scripted(time_, timeout_seconds=12)
    assert f.calls.count("abort") == 1


def test_the_dataset_download_gets_a_size_cap_and_a_wall_clock_limit(scripted):
    f, time_ = scripted()
    run_scripted(time_, timeout_seconds=60, max_response_bytes=1234)
    limits = f.kwargs["dataset"]
    assert limits["max_bytes"] == 1234 and limits["give_up_at"] == 60 + apify.HTTP_TIMEOUT_SECONDS
    assert limits["clock"] == time_.clock


def test_the_default_dataset_cap_is_ten_megabytes():
    assert apify.MAX_RESPONSE_BYTES == 10 * 1024 * 1024


def test_a_body_over_the_cap_is_refused(monkeypatch):
    monkeypatch.setattr(apify, "_opener", _Opener(lambda request, timeout=None: _Resp(b"[" + b"1," * 600 + b"1]")))
    with pytest.raises(apify.ApifyError, match="too large") as exc:
        apify._http("GET", "https://api.apify.com/v2/x", TOKEN, max_bytes=1000)
    assert exc.value.retryable is False


def test_a_download_past_its_wall_clock_limit_is_cut(monkeypatch):
    time_ = Time()

    class Slow(_Resp):
        def read(self, n=-1):
            time_.t += 10  # every chunk takes 10 s
            return super().read(n)

    monkeypatch.setattr(apify, "_opener", _Opener(lambda request, timeout=None: Slow(b"x" * (apify.CHUNK_BYTES * 5))))
    with pytest.raises(apify.ApifyError, match="time") as exc:
        apify._http("GET", "https://api.apify.com/v2/x", TOKEN, give_up_at=25, clock=time_.clock)
    assert exc.value.retryable is False and time_.t <= 40


@pytest.mark.parametrize(
    "code, expected", [(500, True), (502, True), (503, True), (504, True), (400, False), (401, False), (403, False), (404, False)]
)
def test_http_statuses_are_classified_for_retry(monkeypatch, code, expected):
    def boom(request, timeout=None):
        raise _http_error(code)

    monkeypatch.setattr(apify, "_opener", _Opener(boom))
    with pytest.raises(apify.ApifyError) as exc:
        apify._http("GET", "https://api.apify.com/v2/x", TOKEN)
    assert exc.value.retryable is expected


def test_a_429_timeouts_and_connection_errors_are_retryable_but_a_bad_body_is_not(monkeypatch):
    def rate_limited(request, timeout=None):
        raise _http_error(429, {"Retry-After": "9"})

    monkeypatch.setattr(apify, "_opener", _Opener(rate_limited))
    with pytest.raises(apify.RateLimited) as exc:
        apify._http("GET", "https://api.apify.com/v2/x", TOKEN)
    assert exc.value.retryable is True and exc.value.retry_after == 9

    for failure in (TimeoutError("slow"), ConnectionResetError("reset"), urllib.error.URLError("down")):

        def down(request, timeout=None, failure=failure):
            raise failure

        monkeypatch.setattr(apify, "_opener", _Opener(down))
        with pytest.raises(apify.ApifyError) as exc:
            apify._http("GET", "https://api.apify.com/v2/x", TOKEN)
        assert exc.value.retryable is True

    monkeypatch.setattr(apify, "_opener", _Opener(lambda request, timeout=None: _Resp(b"not json")))
    with pytest.raises(apify.ApifyError) as exc:
        apify._http("GET", "https://api.apify.com/v2/x", TOKEN)
    assert exc.value.retryable is False
