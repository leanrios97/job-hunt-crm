"""Search settings API: preferences fields, the effective configuration, rule preview and apply."""

import datetime as dt
import json

import pytest
from django.utils import timezone

from opportunities.models import FetchRun, Opportunity, SearchPreferences
from tracker.models import Company, JobApplication

pytestmark = pytest.mark.django_db

BASE = "/api/opportunities/"
PREFS = BASE + "preferences/"
EFFECTIVE = BASE + "preferences/effective/"
PREVIEW = BASE + "rules/preview/"
APPLY = BASE + "rules/apply/"
TOKEN = "apify_api_SUPERSECRETTOKEN999"


def put(api, **body):
    return api.put(PREFS, body, format="json")


@pytest.fixture
def make():
    counter = {"n": 0}

    def _make(**kwargs):
        counter["n"] += 1
        n = counter["n"]
        defaults = {
            "source": "getonboard", "external_id": f"id-{n}", "url": f"https://www.getonbrd.com/jobs/{n}",
            "title": f"Developer {n}", "company_name": "Acme", "description": "Python y Django.", "score": 50,
            "published_at": timezone.now() - dt.timedelta(hours=n),
        }
        return Opportunity.objects.create(**{**defaults, **kwargs})

    return _make


# --- preferences ---------------------------------------------------------------------------------


def test_preferences_include_the_new_fields_with_safe_defaults(api):
    body = api.get(PREFS).json()
    assert body["max_english_level"] == "any" and body["english_unspecified"] == "allow"
    assert body["blocked_phrases"] == [] and body["blocked_companies"] == []
    for name in ("max_age_days", "jobs_limit_per_keyword", "max_keywords_per_run", "posts_per_query", "posts_max_queries"):
        assert body[name] is None
    assert body["english_level_options"] == ["any", "none", "A1", "A2", "B1", "B2", "C1", "C2"]


def test_the_new_fields_are_saved_and_returned(api):
    response = put(
        api, max_english_level="A2", english_unspecified="reject", blocked_phrases=["Bootcamp"], blocked_companies=["Acme"],
        max_age_days=14, jobs_limit_per_keyword=30, max_keywords_per_run=3, posts_per_query=5, posts_max_queries=2,
    )
    assert response.status_code == 200
    prefs = SearchPreferences.load()
    assert (prefs.max_english_level, prefs.english_unspecified) == ("A2", "reject")
    assert prefs.blocked_phrases == ["Bootcamp"] and prefs.max_age_days == 14 and prefs.posts_max_queries == 2
    assert api.get(PREFS).json()["posts_per_query"] == 5


def test_an_override_can_be_cleared_with_null(api):
    put(api, max_age_days=10)
    assert put(api, max_age_days=None).status_code == 200
    assert SearchPreferences.load().max_age_days is None


def test_a_partial_update_keeps_the_other_fields(api):
    put(api, max_english_level="B1", blocked_phrases=["xyz1"])
    put(api, keywords=["python"])
    prefs = SearchPreferences.load()
    assert prefs.max_english_level == "B1" and prefs.blocked_phrases == ["xyz1"]


@pytest.mark.parametrize(
    "field, value",
    [
        ("max_english_level", "B3"), ("max_english_level", ""), ("english_unspecified", "maybe"),
        ("max_age_days", 0), ("max_age_days", 32), ("jobs_limit_per_keyword", 101), ("jobs_limit_per_keyword", 0),
        ("max_keywords_per_run", 9), ("posts_per_query", 31), ("posts_max_queries", 7), ("posts_max_queries", -1),
        ("blocked_phrases", "bootcamp"), ("blocked_phrases", ["a"]), ("blocked_phrases", ["ab"]), ("blocked_phrases", ["x" * 81]),
        ("blocked_phrases", [5]), ("blocked_phrases", [f"phrase {n}" for n in range(51)]),
        ("blocked_companies", ["a"]), ("blocked_companies", ["x" * 81]), ("blocked_companies", [f"co {n}" for n in range(51)]),
        ("max_age_days", "abc"),
    ],
)
def test_bad_values_are_a_400_and_nothing_is_saved(api, field, value):
    response = put(api, **{field: value})
    assert response.status_code == 400 and field in response.json()
    assert SearchPreferences.load().max_english_level == "any"


def test_blocked_lists_are_trimmed_and_deduplicated_ignoring_case(api):
    response = put(api, blocked_phrases=["  Bootcamp ", "bootcamp", "BOOTCAMP", "", "Sin experiencia"], blocked_companies=["Acme", " acme"])
    assert response.status_code == 200
    assert response.json()["blocked_phrases"] == ["Bootcamp", "Sin experiencia"]
    assert response.json()["blocked_companies"] == ["Acme"]


def test_exactly_fifty_entries_are_accepted(api):
    assert put(api, blocked_phrases=[f"phrase {n}" for n in range(50)]).status_code == 200


def test_the_budget_and_other_env_only_settings_cannot_be_written(api, settings):
    before = settings.APIFY_MONTHLY_BUDGET_USD
    response = put(api, monthly_budget_usd=999, apify_monthly_budget_usd=999, ai_daily_cap_usd=99, apify_token="x")
    assert response.status_code == 200
    assert settings.APIFY_MONTHLY_BUDGET_USD == before
    assert "monthly_budget_usd" not in response.json() and "apify_token" not in response.json()


def test_list_and_detail_expose_the_english_level(api, make):
    row = make(english_level="B2")
    assert api.get(BASE).json()["results"][0]["english_level"] == "B2"
    assert api.get(f"{BASE}{row.pk}/").json()["english_level"] == "B2"


# --- effective configuration -----------------------------------------------------------------------


def test_effective_is_read_only(api):
    assert api.post(EFFECTIVE, {}, format="json").status_code == 405
    assert api.put(EFFECTIVE, {}, format="json").status_code == 405


def test_effective_groups_every_parameter(api, settings):
    settings.OPPORTUNITY_MAX_AGE_DAYS = 7
    put(api, keywords=["python", "django"], work_modes=["remote"], countries=["argentina"], seniorities=["senior"],
        min_salary_usd=2000, max_english_level="A2", blocked_phrases=["bootcamp"], posts_per_query=5)
    body = api.get(EFFECTIVE).json()
    assert set(body) >= {"search", "rules", "tunables", "sources", "limits", "credentials"}
    search = body["search"]
    assert search["keywords"] == ["python", "django"] and search["work_modes"] == ["remote"]
    assert search["countries"] == ["argentina"] and search["seniorities"] == ["senior"] and search["min_salary_usd"] == 2000
    assert search["post_queries"]["saved"] == [] and search["post_queries"]["derived"] is True
    assert search["post_queries"]["effective"][0] == '"estamos buscando" python'
    assert search["linkedin_keywords"] == ["python", "django"]
    assert body["rules"] == {
        "max_english_level": "A2", "english_unspecified": "allow", "blocked_phrases": ["bootcamp"], "blocked_companies": [],
        "rule_dismissed_count": 0,
    }


def test_saved_post_queries_are_reported_as_such(api):
    put(api, keywords=["python"], post_queries=['"vacante" python'])
    queries = api.get(EFFECTIVE).json()["search"]["post_queries"]
    assert queries["saved"] == ['"vacante" python'] and queries["effective"] == ['"vacante" python'] and queries["derived"] is False


def test_the_effective_queries_follow_the_override(api, settings):
    settings.APIFY_POSTS_MAX_QUERIES = 4
    put(api, keywords=["python", "django"], posts_max_queries=2)
    assert len(api.get(EFFECTIVE).json()["search"]["post_queries"]["effective"]) == 2


def test_tunables_carry_value_source_default_and_range(api, settings):
    settings.APIFY_LINKEDIN_LIMIT = 50
    settings.OPPORTUNITY_MAX_AGE_DAYS = 7
    put(api, jobs_limit_per_keyword=20)
    tunables = api.get(EFFECTIVE).json()["tunables"]
    assert tunables["jobs_limit_per_keyword"] == {"value": 20, "source": "custom", "default": 50, "min": 1, "max": 100}
    assert tunables["max_age_days"] == {"value": 7, "source": "default", "default": 7, "min": 1, "max": 31}
    assert set(tunables) == {"max_age_days", "jobs_limit_per_keyword", "max_keywords_per_run", "posts_per_query", "posts_max_queries"}


def test_sources_report_enabled_last_run_and_due(api, settings, monkeypatch):
    settings.APIFY_POSTS_ENABLED = True
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    FetchRun.objects.create(source="linkedin", ok=True, finished_at=timezone.now(), fetched_count=3, new_count=2)
    sources = api.get(EFFECTIVE).json()["sources"]
    assert set(sources) == {"getonboard", "linkedin", "linkedin_post"}
    assert sources["getonboard"]["enabled"] is True and sources["getonboard"]["last_run"] is None
    assert sources["linkedin"]["enabled"] is True and sources["linkedin"]["last_run"]["fetched_count"] == 3
    assert sources["linkedin"]["due"] is False and sources["linkedin"]["next_due_at"] is not None
    assert sources["linkedin_post"]["enabled"] is True and sources["linkedin_post"]["due"] is True
    assert sources["linkedin_post"]["next_due_at"] is None


def test_apify_sources_are_disabled_without_a_token_or_the_switch(api, settings):
    sources = api.get(EFFECTIVE).json()["sources"]
    assert sources["linkedin"]["enabled"] is False and sources["linkedin_post"]["enabled"] is False
    settings.APIFY_POSTS_ENABLED = False
    assert api.get(EFFECTIVE).json()["sources"]["linkedin_post"]["enabled"] is False


def test_limits_are_read_only_figures(api, settings):
    settings.APIFY_MONTHLY_BUDGET_USD = 4.5
    settings.APIFY_MAX_ITEMS_PER_MONTH = 8000
    settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH = 1500
    settings.OPPORTUNITY_AI_DAILY_USD_CAP = "0.50"
    FetchRun.objects.create(source="linkedin", ok=True, finished_at=timezone.now(), fetched_count=100, billed_items=100)
    limits = api.get(EFFECTIVE).json()["limits"]
    assert limits["apify"]["monthly_budget_usd"] == 4.5 and limits["apify"]["month_spend_usd"] > 0
    assert limits["apify"]["items"]["linkedin"] == {"used": 100, "cap": 8000}
    assert limits["apify"]["items"]["linkedin_post"] == {"used": 0, "cap": 1500}
    assert limits["ai"]["daily_cap_usd"] == 0.5 and limits["ai"]["spent_today_usd"] == 0
    assert limits["fetch_interval_hours"] == 24 and "manual_cooldown_minutes" in limits
    assert {"run_timeout_seconds", "scheduled_timeout_seconds", "keyword_timeout_seconds"} <= set(limits["timeouts"])
    assert limits["editable"] is False


def test_credentials_are_booleans_and_no_secret_ever_appears(api, monkeypatch):
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-SECRETKEY123")
    response = api.get(EFFECTIVE)
    assert response.json()["credentials"] == {"apify_token_configured": True, "anthropic_key_configured": True}
    assert TOKEN not in response.content.decode() and "SECRETKEY123" not in response.content.decode()


def test_credentials_are_false_when_unset(api, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    assert api.get(EFFECTIVE).json()["credentials"] == {"apify_token_configured": False, "anthropic_key_configured": False}


def test_a_token_in_a_run_error_is_not_echoed_in_the_effective_config(api, monkeypatch):
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    FetchRun.objects.create(source="linkedin", ok=False, finished_at=timezone.now(), error="boom")
    assert TOKEN not in api.get(EFFECTIVE).content.decode()


# --- preview and apply ----------------------------------------------------------------------------


@pytest.fixture
def inbox(make):
    """A mix of rows: some break the candidate rules, some do not, some must never be touched."""
    rows = {
        "english": make(description="Requisitos: inglés B2+"),
        "english_post": make(source="linkedin_post", kind="post", description="Buscamos dev. Inglés avanzado"),
        "fine": make(description="Solo Python"),
        "phrase": make(description="Trabajo en un Bootcamp"),
        "company": make(company_name="Northwind Labs SA"),
        "saved": make(description="Inglés C1", status="saved"),
        "dismissed": make(description="Inglés C1", status="dismissed"),
        "old": make(description="Inglés C1", published_at=timezone.now() - dt.timedelta(days=60)),
    }
    return rows


CANDIDATE = {"max_english_level": "A2", "blocked_phrases": ["bootcamp"], "blocked_companies": ["northwind labs"]}


def apply_rules(api, candidate=CANDIDATE, confirm=None):
    """Applies like the UI does: with the `affected` number the preview announced."""
    if confirm is None:
        confirm = api.post(PREVIEW, candidate, format="json").json()["affected"]
    return api.post(APPLY, {**candidate, "confirm_count": confirm}, format="json")


def test_preview_counts_per_rule_source_and_kind(api, inbox):
    body = api.post(PREVIEW, CANDIDATE, format="json").json()
    assert body["affected"] == 4
    assert body["by_rule"] == {"english_required": 2, "blocked_phrase": 1, "blocked_company": 1}
    assert body["by_source"] == {"getonboard": 3, "linkedin_post": 1}
    assert body["by_kind"] == {"job": 3, "post": 1}
    assert body["scanned"] == 5  # the new, visible rows: not saved, dismissed or hidden ones
    assert body["truncated"] is False


def test_preview_samples_are_bounded_and_shaped(api, make):
    for _ in range(30):
        make(description="Inglés C2")
    body = api.post(PREVIEW, CANDIDATE, format="json").json()
    assert body["affected"] == 30 and len(body["samples"]) == 20
    assert set(body["samples"][0]) == {"id", "title", "source", "kind", "rule", "evidence"}
    assert body["samples"][0]["rule"] == "english_required"


def test_preview_writes_nothing(api, inbox):
    before = list(Opportunity.objects.order_by("pk").values_list("pk", "status", "dismiss_reason", "updated_at"))
    prefs_before = SearchPreferences.load().max_english_level
    api.post(PREVIEW, CANDIDATE, format="json")
    after = list(Opportunity.objects.order_by("pk").values_list("pk", "status", "dismiss_reason", "updated_at"))
    assert before == after and SearchPreferences.load().max_english_level == prefs_before


def test_preview_uses_the_saved_rules_for_omitted_fields(api, inbox):
    put(api, blocked_companies=["northwind labs"])
    body = api.post(PREVIEW, {"max_english_level": "none"}, format="json").json()
    assert body["by_rule"] == {"english_required": 2, "blocked_company": 1}


def test_preview_validates_the_candidate(api):
    assert api.post(PREVIEW, {"max_english_level": "Z9"}, format="json").status_code == 400
    assert api.post(PREVIEW, {"blocked_phrases": ["x"]}, format="json").status_code == 400
    assert api.post(PREVIEW, [1, 2], format="json").status_code == 400


def test_preview_with_no_rules_affects_nothing(api, inbox):
    body = api.post(PREVIEW, {}, format="json").json()
    assert body["affected"] == 0 and body["samples"] == [] and body["by_rule"] == {}


def test_preview_is_bounded(api, make, monkeypatch):
    from opportunities import exclusion as api_module

    monkeypatch.setattr(api_module, "RULES_MAX_ROWS", 3)
    for _ in range(5):
        make(description="Inglés C2")
    body = api.post(PREVIEW, CANDIDATE, format="json").json()
    assert body["scanned"] == 3 and body["truncated"] is True


def test_apply_dismisses_exactly_what_the_preview_announced(api, inbox):
    preview = api.post(PREVIEW, CANDIDATE, format="json").json()
    result = apply_rules(api).json()
    assert result["dismissed"] == preview["affected"] == 4
    assert result["by_rule"] == preview["by_rule"] and result["by_source"] == preview["by_source"]
    reasons = dict(Opportunity.objects.filter(status="dismissed").values_list("external_id", "dismiss_reason"))
    assert sorted(reasons.values()).count("english_required") == 2  # the already dismissed row keeps its reason
    for key, reason in (("english", "english_required"), ("english_post", "english_required"),
                        ("phrase", "blocked_phrase"), ("company", "blocked_company")):
        row = Opportunity.objects.get(pk=inbox[key].pk)
        assert (row.status, row.dismiss_reason) == ("dismissed", reason)
        assert row.dismiss_category == ("english" if reason == "english_required" else "other")
        assert row.dismissed_at is not None
    assert api.post(PREVIEW, CANDIDATE, format="json").json()["affected"] == 0


def test_apply_never_touches_saved_applied_linked_dismissed_or_hidden_rows(api, inbox, make):
    applied = make(description="Inglés C1", status="applied")
    application = JobApplication.objects.create(
        company=Company.objects.create(name="Linked Co"), position_title="Dev", job_url="https://x.example/linked"
    )
    linked = make(description="Inglés C1", application=application)
    apply_rules(api)
    for row, status, reason in (
        (inbox["saved"], "saved", ""), (inbox["dismissed"], "dismissed", ""), (applied, "applied", ""),
        (linked, "new", ""), (inbox["old"], "new", ""), (inbox["fine"], "new", ""),
    ):
        row.refresh_from_db()
        assert (row.status, row.dismiss_reason) == (status, reason), row.external_id


def test_apply_is_idempotent(api, inbox):
    first = apply_rules(api).json()
    second = apply_rules(api).json()
    assert first["dismissed"] == 4 and second["dismissed"] == 0 and second["by_rule"] == {}


def test_an_applied_row_can_be_restored_with_the_existing_action(api, inbox):
    apply_rules(api)
    row = inbox["english"]
    restored = api.post(f"{BASE}{row.pk}/restore/")
    assert restored.status_code == 200
    row.refresh_from_db()
    assert row.status == "new" and row.dismiss_reason == ""


def test_apply_does_not_save_the_preferences(api, inbox):
    apply_rules(api)
    prefs = SearchPreferences.load()
    assert prefs.max_english_level == "any" and prefs.blocked_phrases == []


def test_apply_is_one_transaction(api, inbox, monkeypatch):
    from opportunities import exclusion as api_module

    original = api_module._dismiss_ids
    calls = {"n": 0}

    def flaky(ids, reason, now):
        calls["n"] += 1
        if calls["n"] == 2:
            raise RuntimeError("boom")
        return original(ids, reason, now)

    monkeypatch.setattr(api_module, "_dismiss_ids", flaky)
    api.raise_request_exception = False
    response = apply_rules(api)
    assert response.status_code == 500
    # The failure rolled back the first dismissals too: only the row that was already dismissed is.
    assert list(Opportunity.objects.filter(status="dismissed").values_list("pk", flat=True)) == [inbox["dismissed"].pk]


def test_apply_validates_like_preview(api):
    assert api.post(APPLY, {"max_english_level": "B7", "confirm_count": 0}, format="json").status_code == 400


def test_the_new_dismiss_reasons_flow_through_the_existing_endpoints(api, inbox):
    apply_rules(api)
    rows = api.get(BASE, {"status": "dismissed"}).json()["results"]
    reasons = {r["dismiss_reason"] for r in rows}
    assert {"english_required", "blocked_phrase", "blocked_company"} <= reasons
    assert json.dumps(rows)  # serializable


# --- apply: confirm_count, busy, throttles, undo ----------------------------------------------------


def test_apply_requires_the_confirm_count_of_the_preview(api, inbox):
    assert api.post(APPLY, CANDIDATE, format="json").status_code == 400
    assert api.post(APPLY, {**CANDIDATE, "confirm_count": "four"}, format="json").status_code == 400
    assert api.post(APPLY, {**CANDIDATE, "confirm_count": -1}, format="json").status_code == 400
    assert Opportunity.objects.filter(status="dismissed").count() == 1  # only the fixture's own row


def test_apply_with_a_stale_count_changes_nothing(api, inbox):
    response = apply_rules(api, confirm=2)
    assert response.status_code == 409
    assert response.json()["code"] == "preview_changed" and response.json()["affected"] == 4
    assert Opportunity.objects.filter(status="dismissed").count() == 1


def test_apply_answers_busy_when_the_database_is_locked(api, inbox, monkeypatch):
    from django.db import OperationalError

    from opportunities import exclusion

    def locked(ids, reason, now):
        raise OperationalError("database is locked")

    monkeypatch.setattr(exclusion, "_dismiss_ids", locked)
    response = apply_rules(api)
    assert response.status_code == 409 and response.json()["code"] == "busy"
    assert Opportunity.objects.filter(status="dismissed").count() == 1


def test_the_rules_are_evaluated_outside_the_transaction(api, inbox, monkeypatch):
    from django.db import connection

    from opportunities import exclusion, rules

    # Savepoints only exist inside the view's own transaction (the test's outer one has none).
    depth = {"rules": [], "dismiss": []}
    real_rules, real_dismiss = rules.judge, exclusion._dismiss_ids

    def spy_rules(*args, **kwargs):
        depth["rules"].append(len(connection.savepoint_ids))
        return real_rules(*args, **kwargs)

    def spy_dismiss(ids, reason, now):
        depth["dismiss"].append(len(connection.savepoint_ids))
        return real_dismiss(ids, reason, now)

    monkeypatch.setattr(rules, "judge", spy_rules)
    monkeypatch.setattr(exclusion, "_dismiss_ids", spy_dismiss)
    apply_rules(api)
    assert depth["rules"] and set(depth["rules"]) == {0}
    assert depth["dismiss"] and all(d > 0 for d in depth["dismiss"])


def test_a_row_the_user_restored_is_never_matched(api, inbox):
    row = inbox["english"]
    api.post(f"{BASE}{row.pk}/dismiss/", {"category": "english"}, format="json")
    api.post(f"{BASE}{row.pk}/restore/")
    body = api.post(PREVIEW, CANDIDATE, format="json").json()
    assert body["affected"] == 3 and body["by_rule"]["english_required"] == 1


def test_only_the_description_head_is_read(api, make):
    make(description=("x " * 20000) + " Inglés C2")  # past the detector's MAX_CHARS
    assert api.post(PREVIEW, CANDIDATE, format="json").json()["affected"] == 0


def test_rules_endpoints_are_throttled(api, inbox, monkeypatch):
    from opportunities import api_settings

    monkeypatch.setattr(api_settings.RulesThrottle, "rate", "2/min", raising=False)
    codes = [api.post(PREVIEW, CANDIDATE, format="json").status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    assert api.post(api_settings_url("undo"), {}, format="json").status_code == 429


def api_settings_url(name):
    return f"{BASE}rules/{name}/"


def test_preference_writes_are_throttled_but_reads_are_not(api, monkeypatch):
    from opportunities import api as api_module

    monkeypatch.setattr(api_module.PreferencesWriteThrottle, "rate", "2/min", raising=False)
    assert [put(api, enabled=True).status_code for _ in range(3)] == [200, 200, 429]
    assert [api.get(PREFS).status_code for _ in range(5)] == [200] * 5


def test_the_default_rates_follow_the_other_throttles(settings):
    rates = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
    assert rates["rules"] == "20/min" and rates["preferences_write"] == "30/min"


def test_undo_restores_every_visible_rule_dismissed_row(api, inbox, make):
    apply_rules(api)
    manual = make(description="x", status="dismissed", dismiss_reason="not my thing")
    hidden = make(description="Inglés C1", status="dismissed", dismiss_reason="english_required",
                  published_at=timezone.now() - dt.timedelta(days=60))
    assert api.get(EFFECTIVE).json()["rules"]["rule_dismissed_count"] == 4
    body = api.post(api_settings_url("undo"), {}, format="json").json()
    assert body["restored"] == 4
    assert body["by_rule"] == {"english_required": 2, "blocked_phrase": 1, "blocked_company": 1}
    for key in ("english", "english_post", "phrase", "company"):
        row = Opportunity.objects.get(pk=inbox[key].pk)
        assert (row.status, row.dismiss_reason, row.rules_exempt) == ("new", "", True)
        assert (row.dismiss_category, row.dismissed_at) == ("", None)
    for row, status in ((manual, "dismissed"), (hidden, "dismissed"), (inbox["dismissed"], "dismissed")):
        row.refresh_from_db()
        assert row.status == status and row.rules_exempt is False
    assert api.get(EFFECTIVE).json()["rules"]["rule_dismissed_count"] == 0
    # Restored rows are exempt: the same rules do not catch them again.
    assert api.post(PREVIEW, CANDIDATE, format="json").json()["affected"] == 0


def test_undo_with_nothing_to_restore(api):
    assert api.post(api_settings_url("undo"), {}, format="json").json() == {"restored": 0, "by_rule": {}}


# --- effective: robustness, limits, costs ----------------------------------------------------------


def test_effective_reports_the_limits_the_form_validates_with(api):
    limits = api.get(EFFECTIVE).json()["rules_limits"]
    assert limits == {
        "blocked_max_entries": 50, "blocked_min_phrase_chars": 3, "blocked_min_company_chars": 2, "blocked_max_chars": 80,
        "post_queries_max": 10, "post_query_max_chars": 500,
    }


@pytest.mark.parametrize("block", ["search", "tunables", "sources", "limits", "rules"])
def test_a_failing_block_is_unavailable_and_the_others_survive(api, monkeypatch, block):
    from opportunities import effective

    def broken(*args, **kwargs):
        raise RuntimeError("SECRET")

    monkeypatch.setattr(effective, f"{block}_block", broken)
    response = api.get(EFFECTIVE)
    assert response.status_code == 200
    body = response.json()
    assert body[block] == {"error": "unavailable"}
    assert all(body[other] != {"error": "unavailable"} for other in ("search", "tunables", "sources", "limits", "rules") if other != block)
    assert "SECRET" not in response.content.decode()


def test_reading_the_effective_configuration_creates_no_preferences_row(api):
    assert not SearchPreferences.objects.exists()
    api.get(EFFECTIVE)
    api.get(PREFS)
    assert api.get(BASE).status_code == 200
    assert api.get(BASE + "summary/").status_code == 200
    assert not SearchPreferences.objects.exists()


def test_stored_overrides_above_the_new_ceilings_are_clamped_when_read(api, settings):
    SearchPreferences.objects.create(pk=1, jobs_limit_per_keyword=200, max_keywords_per_run=10, posts_per_query=50, posts_max_queries=10)
    tunables = api.get(EFFECTIVE).json()["tunables"]
    assert [tunables[n]["value"] for n in ("jobs_limit_per_keyword", "max_keywords_per_run", "posts_per_query", "posts_max_queries")] == [100, 8, 30, 6]


def test_the_estimated_cost_per_run_and_per_month(api, settings, monkeypatch):
    settings.APIFY_POSTS_ENABLED = True
    settings.APIFY_PRICE_LINKEDIN_JOB_USD = 0.0004
    settings.APIFY_PRICE_LINKEDIN_POST_USD = 0.002
    put(api, keywords=["python", "django"], post_queries=["a python", "b django"], jobs_limit_per_keyword=10, posts_per_query=5)
    sources = api.get(EFFECTIVE).json()["sources"]
    assert sources["getonboard"]["estimated_cost_per_run_usd"] == 0
    assert sources["linkedin"]["estimated_cost_per_run_usd"] == pytest.approx(2 * 10 * 0.0004)
    assert sources["linkedin"]["estimated_cost_per_month_usd"] == pytest.approx(2 * 10 * 0.0004 * 30)
    assert sources["linkedin_post"]["estimated_cost_per_run_usd"] == pytest.approx(2 * 5 * 0.002)
    assert sources["linkedin_post"]["estimated_cost_per_month_usd"] == pytest.approx(2 * 5 * 0.002 * 30)
    apify = api.get(EFFECTIVE).json()["limits"]["apify"]
    assert apify["estimated_cost_per_month_usd"] == pytest.approx((0.008 + 0.02) * 30)


def test_the_fetch_run_exposes_what_each_rule_rejected(api):
    FetchRun.objects.create(source="getonboard", ok=True, finished_at=timezone.now(), rejected_by_rule={"english_required": 2})
    last = api.get(EFFECTIVE).json()["sources"]["getonboard"]["last_run"]
    assert last["rejected_by_rule"] == {"english_required": 2}


# --- Evidence in the API --------------------------------------------------------------------------


def test_preview_samples_carry_the_evidence(api, inbox):
    samples = {s["id"]: s for s in api.post(PREVIEW, CANDIDATE, format="json").json()["samples"]}
    assert set(samples[inbox["english"].pk]) == {"id", "title", "source", "kind", "rule", "evidence"}
    assert samples[inbox["english"].pk]["evidence"] == "Requisitos: inglés B2+"
    assert samples[inbox["phrase"].pk]["evidence"] == "bootcamp"
    assert samples[inbox["company"].pk]["evidence"] == "Northwind Labs SA"


def test_apply_stores_the_evidence_and_undo_and_restore_clear_it(api, inbox):
    apply_rules(api)
    rows = {key: Opportunity.objects.get(pk=inbox[key].pk) for key in ("english", "phrase", "company", "fine", "saved")}
    assert rows["english"].rule_evidence == "Requisitos: inglés B2+"
    assert rows["phrase"].rule_evidence == "bootcamp" and rows["company"].rule_evidence == "Northwind Labs SA"
    assert rows["fine"].rule_evidence == "" and rows["saved"].rule_evidence == ""
    body = api.get(BASE + f"{inbox['english'].pk}/").json()
    assert body["status"] == "dismissed" and body["rule_evidence"] == "Requisitos: inglés B2+"
    listed = {o["id"]: o for o in api.get(BASE + "?status=dismissed").json()["results"]}
    assert listed[inbox["phrase"].pk]["rule_evidence"] == "bootcamp"
    api.post(BASE + f"{inbox['english'].pk}/restore/", {}, format="json")
    assert Opportunity.objects.get(pk=inbox["english"].pk).rule_evidence == ""
    assert api.post(api_settings_url("undo"), {}, format="json").json()["restored"] == 3
    assert not Opportunity.objects.exclude(rule_evidence="").exists()


def test_apply_with_a_stale_preview_writes_no_evidence(api, inbox):
    confirm = api.post(PREVIEW, CANDIDATE, format="json").json()["affected"]
    Opportunity.objects.filter(pk=inbox["phrase"].pk).update(status="saved")
    response = api.post(APPLY, {**CANDIDATE, "confirm_count": confirm}, format="json")
    assert response.status_code == 409
    assert not Opportunity.objects.exclude(rule_evidence="").exists()
