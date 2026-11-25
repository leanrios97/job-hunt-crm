"""LinkedIn post search through Apify: input, queries, normalize and the shared run lifecycle.
HTTP is always mocked; the token is a dummy."""

import datetime as dt

import pytest

from opportunities import apify_linkedin as apify
from opportunities import apify_posts as posts

TOKEN = "apify_api_DUMMYSECRET123"

SAMPLE = {
    "type": "post",
    "id": "7312345678901234567",
    "linkedinUrl": "https://www.linkedin.com/posts/ana-recruiter_hiring-activity-7312345678901234567-AbCd",
    "content": "Estamos buscando un Backend Developer Python.\nRemoto LATAM.\nEscribime a ana@acme.com",
    "author": {
        "name": "Ana Recruiter",
        "publicIdentifier": "ana-recruiter",
        "type": "profile",
        "linkedinUrl": "https://www.linkedin.com/in/ana-recruiter?miniProfileUrn=urn%3Ali%3Afsd_profile%3AABC",
        "info": "Talent Acquisition at Acme",
        "avatar": {"url": "https://media.licdn.com/dms/image/x?e=1&t=SECRET", "expiresAt": 1900000000000},
    },
    "postedAt": {
        "timestamp": 1750000000000,
        "date": "2025-06-15T15:06:40.000Z",
        "postedAgoShort": "1d",
        "postedAgoText": "1 day ago",
    },
    "engagement": {"likes": 3, "comments": 1, "shares": 0, "reactions": []},
}


# --- normalize -------------------------------------------------------------------


def test_normalize_documented_sample():
    p = posts.normalize(SAMPLE)
    assert p["external_id"] == "7312345678901234567"
    assert p["url"] == SAMPLE["linkedinUrl"]
    assert p["description"] == SAMPLE["content"]
    assert p["kind"] == "post"
    assert p["author_name"] == "Ana Recruiter" and p["author_headline"] == "Talent Acquisition at Acme"
    assert p["author_url"] == "https://www.linkedin.com/in/ana-recruiter"  # tracking query stripped
    assert p["published_at"] == dt.datetime(2025, 6, 15, 15, 6, 40, tzinfo=dt.timezone.utc)
    assert p["title"] == "Estamos buscando un Backend Developer Python."
    assert p["company_name"] == "" and p["work_mode"] == "" and p["tags"] == []


def test_the_avatar_is_never_stored():
    p = posts.normalize(SAMPLE)
    assert "avatar" not in p and "licdn" not in repr(p)


def test_title_is_the_first_non_empty_line_cut_to_120():
    p = posts.normalize(dict(SAMPLE, content="\n\n   " + "x" * 300 + "\nsecond"))
    assert p["title"] == "x" * 120


def test_published_at_falls_back_to_the_timestamp_then_none():
    only_ts = dict(SAMPLE, postedAt={"timestamp": 1750000000000})
    assert posts.normalize(only_ts)["published_at"] == dt.datetime(2025, 6, 15, 15, 6, 40, tzinfo=dt.timezone.utc)
    bad = dict(SAMPLE, postedAt={"date": "garbage", "timestamp": "nope"})
    assert posts.normalize(bad)["published_at"] is None
    assert posts.normalize(dict(SAMPLE, postedAt=None))["published_at"] is None
    assert posts.normalize({k: v for k, v in SAMPLE.items() if k != "postedAt"})["published_at"] is None


@pytest.mark.parametrize("missing", ["id", "linkedinUrl", "content"])
def test_items_without_the_essentials_are_unreadable(missing):
    with pytest.raises(posts.UnreadableItem):
        posts.normalize({k: v for k, v in SAMPLE.items() if k != missing})


@pytest.mark.parametrize(
    "bad", [None, "text", 5, [], {"id": "", "linkedinUrl": "https://x.example/1", "content": "t"}, dict(SAMPLE, content="   "),
            dict(SAMPLE, linkedinUrl="javascript:alert(1)"), dict(SAMPLE, id=True), dict(SAMPLE, content=["a"])]
)
def test_odd_items_raise_only_unreadable(bad):
    with pytest.raises(posts.UnreadableItem):
        posts.normalize(bad)


def test_odd_optional_fields_never_break_normalize():
    item = dict(SAMPLE, author="Ana", postedAt=[1, 2], engagement=7)
    p = posts.normalize(item)
    assert p["author_name"] == "" and p["author_url"] == "" and p["published_at"] is None
    item = dict(SAMPLE, author={"name": 5, "info": None, "linkedinUrl": "javascript:alert(1)"})
    p = posts.normalize(item)
    assert p["author_name"] == "" and p["author_headline"] == "" and p["author_url"] == ""


def test_numeric_id_is_stringified():
    assert posts.normalize(dict(SAMPLE, id=42))["external_id"] == "42"


@pytest.mark.parametrize(
    "extra",
    [
        {"repost": {"id": "1", "content": "original"}},
        {"resharedPost": {"content": "x"}},
        {"originalPost": {"content": "x"}},
        {"repostedBy": {"name": "Bob"}},
        {"isRepost": True},
        {"type": "repost"},
        {"type": "reshare"},
        {"sharedPost": {"id": "9"}},
    ],
)
def test_reposts_are_detected_by_any_plausible_shape(extra):
    with pytest.raises(posts.IsRepost):
        posts.normalize(dict(SAMPLE, **extra))


@pytest.mark.parametrize("extra", [{"repost": None}, {"repost": {}}, {"isRepost": False}, {"repostsCount": 12}, {"type": "post"}])
def test_empty_or_counter_repost_keys_do_not_flag_a_post(extra):
    assert posts.normalize(dict(SAMPLE, **extra))["external_id"]


def test_author_url_strips_query_and_fragment():
    item = dict(SAMPLE, author=dict(SAMPLE["author"], linkedinUrl="https://www.linkedin.com/company/acme/?trk=abc#x"))
    assert posts.normalize(item)["author_url"] == "https://www.linkedin.com/company/acme/"


# --- queries -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "query, count",
    [("python", 0), ("a AND b", 1), ("a AND b OR c NOT d", 3), ("(a OR b) AND (c OR d) AND e", 4), ("android", 0), ("a and b", 1)],
)
def test_operator_count(query, count):
    assert posts.count_operators(query) == count


def test_validation_skips_long_and_operator_heavy_queries_and_reports_the_count():
    long_query = "x" * 501
    heavy = " AND ".join("w%d" % i for i in range(7))  # 6 operators
    ok_edge = " OR ".join("w%d" % i for i in range(6))  # 5 operators
    valid, skipped = posts.validate_queries(["good", long_query, heavy, ok_edge, "x" * 500, "", "  ", 5, None, "good"])
    assert valid == ["good", ok_edge, "x" * 500]
    assert skipped == 2  # too long, too many operators; blank, non-text and repeated entries are dropped silently


def test_default_queries_from_keywords_template_major_and_cut():
    q = posts.default_queries(["python", "ai", "full stack", "react"], max_queries=4)
    # "ai" is too short and skipped; templates go first so every keyword is covered before a repeat.
    assert q == [
        '"estamos buscando" python', '"estamos buscando" "full stack"', '"estamos buscando" react', '"buscamos" python',
    ]


def test_default_queries_use_at_most_three_keywords_and_all_templates():
    q = posts.default_queries(["python", "django", "react", "vue"], max_queries=20)
    assert len(q) == 9
    assert '"estamos buscando" python' in q and '"buscamos" django' in q and '"we\'re hiring" react' in q
    assert not any("vue" in x for x in q)


@pytest.mark.parametrize("bad", ["ai", "x", '"quoted"', "a AND b", "(a)", "not this", ""])
def test_default_queries_skip_short_or_operator_keywords(bad):
    assert posts.default_queries([bad], max_queries=4) == []


def test_default_queries_skip_blank_and_non_text_keywords():
    assert posts.default_queries([None, 5, "  ", "python"], max_queries=1) == ['"estamos buscando" python']


def test_queries_for_prefers_the_saved_post_queries_capped():
    q, skipped = posts.queries_for(["a1", "b2", "c3", "d4", "e5"], ["python"], max_queries=3)
    assert q == ["a1", "b2", "c3"] and skipped == 0


def test_queries_for_falls_back_to_defaults_only_when_nothing_was_saved():
    q, skipped = posts.queries_for([], ["python"], max_queries=1)
    assert q == ['"estamos buscando" python'] and skipped == 0
    q, skipped = posts.queries_for(["  ", None, 5], ["python"], max_queries=1)  # blank or non-text is not "saved"
    assert q == ['"estamos buscando" python'] and skipped == 0


def test_explicit_saved_queries_that_are_all_invalid_do_not_fall_back_to_the_defaults():
    q, skipped = posts.queries_for(["x" * 600], ["python"], max_queries=1)
    assert q == [] and skipped == 1
    q, skipped = posts.queries_for([" AND ".join("w" for _ in range(8)), "ok " + "y" * 600], ["python"], max_queries=3)
    assert q == [] and skipped == 2


def test_no_saved_queries_and_no_usable_keyword_gives_no_queries():
    assert posts.queries_for([], ["ia", "c#", "go"], max_queries=3) == ([], 0)


def test_the_posts_dataset_cap_is_five_megabytes(monkeypatch):
    assert posts.MAX_RESPONSE_BYTES == 5 * 1024 * 1024
    seen = {}

    def run_actor(*args, **kwargs):
        seen.update(kwargs)
        return []

    monkeypatch.setattr(apify, "run_actor", run_actor)
    posts.run({}, "t", 60, 5)
    assert seen["max_response_bytes"] == 5 * 1024 * 1024


# --- input -------------------------------------------------------------------------


def test_input_always_carries_explicit_limits_and_flags():
    data = posts.build_input(["q1", "q2"], max_posts=10, posted_limit="week")
    assert data == {
        "searchQueries": ["q1", "q2"], "maxPosts": 10, "postedLimit": "week", "sortBy": "date",
        "scrapeReactions": False, "scrapeComments": False,
    }


@pytest.mark.parametrize("value, expected", [(0, 1), (-5, 1), (10, 10), (50, 50), (500, 50)])
def test_max_posts_is_clamped(value, expected):
    assert posts.clamp_posts(value) == expected
    assert posts.build_input(["q"], value, "week")["maxPosts"] == expected


@pytest.mark.parametrize(
    "scheduled, recent, max_age, expected",
    [
        (True, True, 7, "24h"),
        (True, False, 7, "week"),
        (False, True, 7, "week"),  # "Search now" always looks back the whole window
        (True, True, 30, "24h"),
        (True, False, 30, "month"),
        (False, False, 1, "24h"),  # a one-day window never needs a week
        (True, False, 1, "24h"),
        # The window maps to the smallest actor limit that covers it.
        (False, False, 7, "week"),
        (False, False, 8, "month"),
        (False, False, 31, "month"),
        (False, False, 32, "3months"),
        (True, False, 365, "3months"),
        (True, True, 8, "24h"),
    ],
)
def test_posted_limit_selection(scheduled, recent, max_age, expected):
    assert posts.posted_limit(scheduled, recent, max_age) == expected


# --- the run lifecycle is the shared one -------------------------------------------


class FakeApify:
    def __init__(self, statuses=("RUNNING", "SUCCEEDED"), items=(), start_error=None):
        self.calls, self.statuses, self.items, self.start_error = [], list(statuses), items, start_error

    def __call__(self, method, url, token, body=None, timeout=30, **kwargs):
        self.calls.append((method, url, token, body))
        if method == "POST" and url.startswith(apify.API_BASE + "/acts/harvestapi~linkedin-post-search/runs"):
            if self.start_error:
                raise self.start_error
            return {"data": {"id": "RUN1", "status": "READY", "defaultDatasetId": "DS1"}}
        if method == "GET" and "/actor-runs/RUN1" in url:
            status = self.statuses.pop(0) if len(self.statuses) > 1 else self.statuses[0]
            return {"data": {"id": "RUN1", "status": status, "defaultDatasetId": "DS1"}}
        if method == "POST" and url.split("?")[0].endswith("/actor-runs/RUN1/abort"):
            return {"data": {"status": "ABORTED"}}
        if method == "GET" and "/datasets/DS1/items" in url:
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


def ticking(step=1.0):
    state = {"t": 0.0}

    def clock():
        state["t"] += step
        return state["t"]

    return clock


def test_actor_ids_are_distinct_and_the_jobs_default_is_unchanged():
    assert posts.ACTOR_ID == "harvestapi~linkedin-post-search" and apify.ACTOR_ID == "valig~linkedin-jobs-scraper"
    assert posts.SOURCE == "linkedin_post"


def test_success_uses_the_posts_actor_with_cost_guards(fake):
    f = fake(items=[SAMPLE])
    items = posts.run(posts.build_input(["q"], 10, "week"), TOKEN, timeout_seconds=100, max_items=10, max_charge_usd=0.05, clock=ticking())
    assert items == [SAMPLE]
    start = f.calls[0]
    assert "maxItems=10" in start[1] and "maxTotalChargeUsd=0.05" in start[1]
    assert start[3]["scrapeReactions"] is False and start[3]["scrapeComments"] is False
    assert all(c[2] == TOKEN and TOKEN not in c[1] for c in f.calls)


def test_empty_dataset_is_not_an_error(fake):
    fake(items=[])
    assert posts.run({}, TOKEN, timeout_seconds=100, max_items=5, clock=ticking()) == []


@pytest.mark.parametrize("status", ["FAILED", "ABORTED", "TIMED-OUT"])
def test_failed_runs_raise_run_failed_after_start(fake, status):
    fake(statuses=["RUNNING", status])
    with pytest.raises(apify.RunFailed) as exc:
        posts.run({}, TOKEN, timeout_seconds=100, max_items=5, clock=ticking())
    assert exc.value.run_started is True and TOKEN not in str(exc.value)


def test_timeout_aborts_the_run(fake):
    f = fake(statuses=["RUNNING"])
    with pytest.raises(apify.RunTimeout):
        posts.run({}, TOKEN, timeout_seconds=10, max_items=5, clock=ticking(step=3))
    assert ("POST", apify.API_BASE + "/actor-runs/RUN1/abort") in [(m, u.split("?")[0]) for m, u, *_ in f.calls]


@pytest.mark.parametrize("error", [apify.ApifyError("HTTP 401"), apify.ApifyError("HTTP 500"), apify.RateLimited(30)])
def test_start_errors_propagate_without_the_token(fake, error):
    fake(start_error=error)
    with pytest.raises(apify.ApifyError) as exc:
        posts.run({}, TOKEN, timeout_seconds=100, max_items=5, clock=ticking())
    assert TOKEN not in str(exc.value) and exc.value.run_started is False


def test_the_jobs_run_is_unchanged_by_the_generalization(monkeypatch):
    seen = []
    monkeypatch.setattr(apify, "_http", lambda m, u, t, body=None, timeout=30, **kw: seen.append(u) or {"data": {"id": "R", "status": "SUCCEEDED", "defaultDatasetId": "D"}} if "/acts/" in u or "actor-runs" in u else [])
    apify.run_actor({}, TOKEN, timeout_seconds=100, max_items=5, clock=ticking())
    assert seen[0].startswith(apify.API_BASE + "/acts/valig~linkedin-jobs-scraper/runs?maxItems=5") and "maxTotalChargeUsd" not in seen[0]
