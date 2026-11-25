"""The Get on Board client: requests, paging, failures and normalization."""

import datetime as dt
import io
import json
import urllib.error
from decimal import Decimal

import pytest

from opportunities import getonboard
from opportunities.tests.fixtures import PUBLISHED_AT, job, page


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def test_a_page_request_is_polite_and_bounded(monkeypatch):
    seen = {}

    def urlopen(request, timeout):
        seen["url"] = request.full_url
        seen["headers"] = dict(request.header_items())
        seen["timeout"] = timeout
        return FakeResponse(json.dumps(page([job()])).encode())

    monkeypatch.setattr(getonboard.urllib.request, "urlopen", urlopen)
    body = getonboard.fetch_page("python", 2, remote=True)
    assert body["data"][0]["id"] == "senior-python-developer-acme-remote"
    assert seen["url"].startswith("https://www.getonbrd.com/api/v0/search/jobs?")
    assert "query=python" in seen["url"] and "page=2" in seen["url"] and "remote=true" in seen["url"]
    assert "expand=" in seen["url"]
    assert seen["timeout"] == getonboard.TIMEOUT_SECONDS == 10
    assert seen["headers"]["User-agent"] == "job-hunt-crm"
    assert all("@" not in value for value in seen["headers"].values())


@pytest.fixture
def sleeps(monkeypatch):
    """No real waiting: records the backoff sleeps instead."""
    seen = []
    monkeypatch.setattr(getonboard, "sleep", seen.append)
    return seen


def http_error(status, headers=None):
    def urlopen(request, timeout):
        raise urllib.error.HTTPError(request.full_url, status, "nope", headers or {}, None)

    return urlopen


@pytest.mark.parametrize(("status", "text"), [(404, "HTTP 404"), (503, "HTTP 503")])
def test_http_errors_become_source_errors(monkeypatch, sleeps, status, text):
    monkeypatch.setattr(getonboard.urllib.request, "urlopen", http_error(status))
    with pytest.raises(getonboard.SourceError, match=text):
        getonboard.fetch_page("python", 1)


@pytest.mark.parametrize(("header", "seconds"), [("120", 120), (None, None), ("soon", None)])
def test_a_429_is_rate_limited_with_its_retry_after(monkeypatch, sleeps, header, seconds):
    calls = []

    def urlopen(request, timeout):
        calls.append(request)
        return http_error(429, {"Retry-After": header} if header else {})(request, timeout)

    monkeypatch.setattr(getonboard.urllib.request, "urlopen", urlopen)
    with pytest.raises(getonboard.RateLimited, match="HTTP 429") as caught:
        getonboard.fetch_page("python", 1)
    assert caught.value.retry_after == seconds
    # Never retried: the source asked to slow down.
    assert len(calls) == 1 and sleeps == []


def test_a_5xx_is_retried_once_after_a_short_backoff(monkeypatch, sleeps):
    ok = json.dumps(page([job()])).encode()
    responses = iter([http_error(502), lambda request, timeout: FakeResponse(ok)])
    monkeypatch.setattr(getonboard.urllib.request, "urlopen", lambda request, timeout: next(responses)(request, timeout))
    assert getonboard.fetch_page("python", 1)["data"][0]["id"] == "senior-python-developer-acme-remote"
    assert sleeps == [getonboard.RETRY_BACKOFF_SECONDS]


def test_a_second_5xx_gives_up(monkeypatch, sleeps):
    calls = []

    def urlopen(request, timeout):
        calls.append(request)
        return http_error(503)(request, timeout)

    monkeypatch.setattr(getonboard.urllib.request, "urlopen", urlopen)
    with pytest.raises(getonboard.SourceError, match="HTTP 503"):
        getonboard.fetch_page("python", 1)
    assert len(calls) == 2


def test_no_retry_when_the_backoff_would_pass_the_deadline(monkeypatch, sleeps):
    monkeypatch.setattr(getonboard.urllib.request, "urlopen", http_error(503))
    with pytest.raises(getonboard.SourceError, match="HTTP 503"):
        getonboard.fetch_page("python", 1, deadline=0.5, clock=lambda: 0)
    assert sleeps == []


def test_the_body_is_read_in_chunks_against_the_run_deadline(monkeypatch):
    body = json.dumps(page([job()])).encode() + b" " * (3 * getonboard.CHUNK_BYTES)
    monkeypatch.setattr(getonboard.urllib.request, "urlopen", lambda request, timeout: FakeResponse(body))
    ticks = iter([0, 0, 100, 100, 100, 100])
    with pytest.raises(getonboard.DeadlineReached):
        getonboard.fetch_page("python", 1, deadline=50, clock=lambda: next(ticks))


def test_the_socket_timeout_never_outlives_the_run_deadline(monkeypatch):
    seen = {}

    def urlopen(request, timeout):
        seen["timeout"] = timeout
        return FakeResponse(json.dumps(page([])).encode())

    monkeypatch.setattr(getonboard.urllib.request, "urlopen", urlopen)
    getonboard.fetch_page("python", 1, deadline=3, clock=lambda: 0)
    assert seen["timeout"] == 3


def test_a_body_over_the_cap_is_refused(monkeypatch):
    monkeypatch.setattr(getonboard, "MAX_RESPONSE_BYTES", 100)
    monkeypatch.setattr(getonboard.urllib.request, "urlopen", lambda request, timeout: FakeResponse(b"[" + b" " * 200))
    with pytest.raises(getonboard.SourceError, match="too large"):
        getonboard.fetch_page("python", 1)


def test_timeouts_and_bad_json_become_source_errors(monkeypatch):
    monkeypatch.setattr(getonboard.urllib.request, "urlopen", lambda request, timeout: (_ for _ in ()).throw(TimeoutError()))
    with pytest.raises(getonboard.SourceError):
        getonboard.fetch_page("python", 1)
    monkeypatch.setattr(getonboard.urllib.request, "urlopen", lambda request, timeout: FakeResponse(b"<html>"))
    with pytest.raises(getonboard.SourceError, match="JSON"):
        getonboard.fetch_page("python", 1)


def test_search_follows_pages_up_to_the_cap(monkeypatch):
    calls = []

    def fetch(query, number, remote=None, **kwargs):
        calls.append(number)
        return page([job(f"job-{number}")], number=number, total_pages=10)

    monkeypatch.setattr(getonboard, "fetch_page", fetch)
    jobs = getonboard.search("python")
    assert calls == [1, 2, 3] == list(range(1, getonboard.MAX_PAGES + 1))
    assert [j["id"] for j in jobs] == ["job-1", "job-2", "job-3"]


def test_search_stops_at_the_last_page_and_at_the_deadline(monkeypatch):
    monkeypatch.setattr(getonboard, "fetch_page", lambda q, n, remote=None, **kw: page([job(f"j{n}")], n, total_pages=1))
    assert len(getonboard.search("python")) == 1
    clock = iter([0, 100])
    monkeypatch.setattr(getonboard, "fetch_page", lambda q, n, remote=None, **kw: page([job(f"j{n}")], n, total_pages=5))
    with pytest.raises(getonboard.DeadlineReached) as caught:
        getonboard.search("python", deadline=50, clock=lambda: next(clock))
    assert [j["id"] for j in caught.value.partial] == ["j1"]


def test_normalize_maps_a_remote_posting():
    posting = getonboard.normalize(job())
    assert posting["external_id"] == "senior-python-developer-acme-remote"
    assert posting["url"] == "https://www.getonbrd.com/jobs/senior-python-developer-acme-remote"
    assert posting["title"] == "Senior Python Developer"
    assert posting["company_name"] == "Acme"
    assert (posting["salary_min"], posting["salary_max"]) == (Decimal("3000"), Decimal("4000"))
    # Get on Board shows every salary as gross USD per month.
    assert (posting["salary_currency"], posting["salary_period"]) == ("USD", "monthly")
    assert posting["work_mode"] == "remote" and posting["remote_modality"] == "fully_remote"
    assert posting["location"] == "" and posting["countries"] == []
    assert posting["seniority"] == "senior"
    assert posting["tags"] == ["Python", "Django"]
    assert posting["applications_count"] == 12
    assert posting["published_at"] == dt.datetime.fromtimestamp(PUBLISHED_AT, tz=dt.timezone.utc)
    assert "<" not in posting["description"]
    assert posting["description"].startswith("Requerimientos del cargo\n- 5+ años con Python y Django.")
    assert "PostgreSQL & Docker" in posting["description"]
    assert "Funciones del cargo\nDiseñar APIs." in posting["description"]
    assert "Somos Acme, una fintech regional." in posting["description"]


def test_normalize_keeps_where_a_remote_local_posting_is_open():
    posting = getonboard.normalize(
        job(remote_modality="remote_local", tenants=["argentina", "costa_rica"], regions=["south_america"])
    )
    assert posting["work_mode"] == "remote"
    assert posting["countries"] == ["argentina", "costa_rica", "south_america"]
    assert posting["location"] == "Argentina, Costa Rica, South America"


def test_normalize_an_office_posting():
    posting = getonboard.normalize(
        job(remote=False, remote_modality="no_remote", countries=["Chile"], cities=[("Santiago", "Chile")],
            min_salary=None, max_salary=None, seniority="no_experience", company=None)
    )
    assert posting["work_mode"] == "onsite"
    assert posting["location"] == "Santiago, Chile"
    assert posting["countries"] == ["chile"]
    assert posting["salary_min"] is None and posting["salary_currency"] == "" and posting["salary_period"] == ""
    assert posting["seniority"] == "junior"
    assert posting["company_name"] == ""


@pytest.mark.parametrize(
    ("modality", "mode"),
    [("hybrid", "hybrid"), ("temporarily_remote", "remote"), ("remote_local", "remote"), ("weird", "")],
)
def test_work_modes(modality, mode):
    assert getonboard.normalize(job(remote_modality=modality))["work_mode"] == mode


@pytest.mark.parametrize(("key", "seniority"), [("semi_senior", "semi_senior"), ("expert", "lead"), (None, "")])
def test_seniorities(key, seniority):
    assert getonboard.normalize(job(seniority=key))["seniority"] == seniority


def test_a_posting_without_a_public_url_falls_back_to_its_job_page():
    raw = job("abc")
    del raw["links"]
    assert getonboard.normalize(raw)["url"] == "https://www.getonbrd.com/jobs/abc"


def test_a_deadline_inside_a_page_keeps_the_pages_already_read(monkeypatch):
    def fetch(query, number, remote=None, **kwargs):
        if number == 2:
            raise getonboard.DeadlineReached([])
        return page([job(f"j{number}")], number, total_pages=5)

    monkeypatch.setattr(getonboard, "fetch_page", fetch)
    with pytest.raises(getonboard.DeadlineReached) as caught:
        getonboard.search("python", deadline=50, clock=lambda: 0)
    assert [j["id"] for j in caught.value.partial] == ["j1"]


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)",
        "JavaScript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "//evil.example/jobs/abc",
        "/jobs/abc",
        "ftp://www.getonbrd.com/jobs/abc",
        "https://",
        " https://www.getonbrd.com/jobs/abc",
        "https://www.getonbrd.com/jobs/abc\nx",
        "https://www.getonbrd.com/jobs/" + "x" * 500,
        42,
        None,
    ],
)
def test_an_unsafe_public_url_falls_back_to_the_job_page(url):
    raw = job("abc")
    raw["links"]["public_url"] = url
    assert getonboard.normalize(raw)["url"] == "https://www.getonbrd.com/jobs/abc"


def test_the_fallback_job_page_quotes_the_id():
    raw = job("a b/c")
    raw["links"]["public_url"] = "javascript:x"
    assert getonboard.normalize(raw)["url"] == "https://www.getonbrd.com/jobs/a%20b%2Fc"


@pytest.mark.parametrize("url", ["https://www.getonbrd.com/jobs/abc?x=1", "http://www.getonbrd.com/jobs/abc"])
def test_http_and_https_public_urls_are_kept(url):
    raw = job("abc")
    raw["links"]["public_url"] = url
    assert getonboard.normalize(raw)["url"] == url


def test_the_url_cap_matches_the_model_field():
    from opportunities.models import Opportunity

    assert getonboard.MAX_URL_LENGTH == Opportunity._meta.get_field("url").max_length
