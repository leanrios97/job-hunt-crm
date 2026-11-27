"""The exclusion rules and the runtime overrides inside the fetch pipelines. Apify, Get on Board and
Claude are mocked; the token is a dummy and no test makes a network call."""

import json
import logging
import time
from types import SimpleNamespace

import pytest
from django.utils import timezone

from opportunities import analysis, english, getonboard, post_analysis, service
from opportunities import apify_linkedin as apify
from opportunities import apify_posts
from opportunities.models import FetchRun, Opportunity, SearchPreferences
from opportunities.tests.fixtures import job, page

pytestmark = pytest.mark.django_db

TOKEN = "apify_api_DUMMYSECRET123"
HIRING = "Estamos buscando un Backend Developer Python para Acme, remoto LATAM. Escribime a ana@acme.com para postularte."
GOOD = {
    "is_hiring": True, "role": "Backend Developer Python", "company": "Acme", "seniority": "senior",
    "work_mode": "remote", "location": "LATAM", "contact_channel": "email", "contact_value": "ana@acme.com",
    "summary": "Acme busca un backend Python remoto.", "english_level": "none",
}


def linkedin_item(job_id="1", **overrides):
    data = {
        "id": job_id, "url": f"https://www.linkedin.com/jobs/view/{job_id}", "title": "Senior Python Developer",
        "companyName": "Acme", "location": "Remote", "postedDate": timezone.now().date().isoformat(),
        "description": "Python and Django.", "workType": "Remote",
    }
    data.update(overrides)
    return data


def post_item(post_id="1", content=HIRING, **overrides):
    data = {
        "type": "post", "id": post_id, "linkedinUrl": f"https://www.linkedin.com/posts/x-{post_id}", "content": content,
        "author": {"name": "Ana", "info": "Talent at Acme", "linkedinUrl": "https://www.linkedin.com/in/ana"},
        "postedAt": {"date": timezone.now().isoformat()},
    }
    data.update(overrides)
    return data


def llm_message(data=None):
    usage = SimpleNamespace(
        input_tokens=1000, output_tokens=100, cache_creation_input_tokens=0, cache_read_input_tokens=0,
        cache_creation=None, iterations=None,
    )
    return SimpleNamespace(
        content=[SimpleNamespace(type="text", text=json.dumps(dict(GOOD, **(data or {}))))],
        stop_reason="end_turn", model="claude-haiku-5-5", usage=usage,
    )


class FakeClient:
    def __init__(self):
        self.response, self.requests, self.messages = llm_message(), [], self

    def create(self, **kwargs):
        self.requests.append(kwargs)
        return self.response


@pytest.fixture
def prefs():
    p = SearchPreferences.load()
    p.keywords = ["python"]
    p.save()
    return p


def set_rules(prefs, **fields):
    for name, value in fields.items():
        setattr(prefs, name, value)
    prefs.save()


@pytest.fixture
def world(prefs, settings, monkeypatch):
    """Token set, every source mocked: Get on Board pages, the jobs actor, the posts actor and Claude."""
    settings.APIFY_POSTS_ENABLED = True
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    state = {"gob": [], "jobs": [], "posts": [], "jobs_calls": [], "posts_calls": [], "llm": FakeClient()}

    def posts_run(actor_input, token, timeout_seconds, max_items, max_charge_usd=None, clock=None):
        state["posts_calls"].append({"input": actor_input, "max_items": max_items})
        return state["posts"]

    def jobs_run(actor_input, token, timeout_seconds, max_items, clock=None):
        state["jobs_calls"].append({"input": actor_input, "max_items": max_items})
        return state["jobs"]

    monkeypatch.setattr(apify_posts, "run", posts_run)
    monkeypatch.setattr(apify, "run_actor", jobs_run)
    monkeypatch.setattr(getonboard, "fetch_page", lambda q, n, remote=None, **kw: page(state["gob"], number=n, total_pages=1))
    monkeypatch.setattr(analysis, "make_client", lambda **kwargs: state["llm"])
    return state


def only(source):
    return service.search(FetchRun.Trigger.MANUAL, sources=[source])


def run_of(source):
    return FetchRun.objects.filter(source=source).order_by("-id").first()


# --- Get on Board ------------------------------------------------------------------------


def test_getonboard_jobs_that_break_a_rule_are_stored_dismissed_and_counted_as_filtered(prefs, world):
    set_rules(prefs, max_english_level="A2", blocked_phrases=["bootcamp"], blocked_companies=["Northwind Labs"])
    world["gob"] = [
        job("fine"),
        job("english", description="<p>Inglés B2+</p>"),
        job("phrase", description="<p>Mentor de Bootcamp</p>"),
        job("company", company="Northwind Labs"),
    ]
    only("getonboard")
    run = run_of("getonboard")
    assert (run.fetched_count, run.new_count, run.filtered_count) == (4, 1, 3)
    # Stored hidden (dismissed) so that they are deduplicated, restorable and explained.
    assert list(Opportunity.objects.filter(status="new").values_list("external_id", flat=True)) == ["fine"]
    assert Opportunity.objects.filter(status="dismissed").count() == 3


def test_one_info_line_counts_the_rejections_per_reason_without_any_content(prefs, world, caplog):
    set_rules(prefs, max_english_level="A2", blocked_phrases=["bootcamp"])
    world["gob"] = [
        job("e1", title="SECRETTITLE one", description="<p>Inglés avanzado</p>"),
        job("e2", description="<p>Inglés C1</p>"),
        job("p1", description="<p>Bootcamp</p>"),
    ]
    with caplog.at_level(logging.INFO):
        only("getonboard")
    lines = [r for r in caplog.records if "rejected by the exclusion rules" in r.getMessage()]
    assert len(lines) == 1 and lines[0].levelno == logging.INFO
    assert "english_required=2" in lines[0].getMessage() and "blocked_phrase=1" in lines[0].getMessage()
    assert "SECRETTITLE" not in caplog.text and "Bootcamp" not in lines[0].getMessage()


def test_every_stored_posting_gets_its_english_level(prefs, world):
    world["gob"] = [job("a", description="<p>Inglés B2</p>"), job("b"), job("c", description="<p>Inglés es un plus</p>")]
    only("getonboard")
    levels = dict(Opportunity.objects.values_list("external_id", "english_level"))
    assert levels == {"a": "B2", "b": "none", "c": "none"}


def test_with_default_rules_nothing_is_rejected(prefs, world):
    world["gob"] = [job("a", description="<p>Inglés C2 obligatorio</p>")]
    only("getonboard")
    assert run_of("getonboard").filtered_count == 0 and Opportunity.objects.count() == 1


# --- LinkedIn jobs -----------------------------------------------------------------------


def test_linkedin_jobs_are_rejected_before_storing_and_counted(prefs, world):
    set_rules(prefs, max_english_level="none", blocked_companies=["Northwind Labs"])
    world["jobs"] = [
        linkedin_item("1"),
        linkedin_item("2", description="Fluent English required"),
        linkedin_item("3", companyName="Northwind Labs S.A."),
    ]
    only("linkedin")
    run = run_of("linkedin")
    assert (run.fetched_count, run.new_count, run.filtered_count) == (3, 1, 2)
    assert Opportunity.objects.get(source="linkedin", external_id="1").english_level == "none"
    assert run.rejected_by_rule == {"english_required": 1, "blocked_company": 1}
    # Rejected jobs are stored dismissed (and hidden): Apify would bill them again on every run otherwise.
    rejected = Opportunity.objects.filter(source="linkedin", status="dismissed")
    assert {o.external_id: o.dismiss_reason for o in rejected} == {"2": "english_required", "3": "blocked_company"}
    assert {o.external_id: o.dismiss_category for o in rejected} == {"2": "english", "3": "other"}
    assert all(o.dismissed_at is not None for o in rejected)
    assert Opportunity.objects.get(external_id="2").english_level == "C1"


def test_a_rejected_linkedin_job_is_skipped_next_run_and_a_restore_sticks(prefs, world):
    set_rules(prefs, max_english_level="none")
    world["jobs"] = [linkedin_item("2", description="Fluent English required")]
    only("linkedin")
    only("linkedin")
    assert "2" in json.dumps(world["jobs_calls"][1]["input"])
    row = Opportunity.objects.get(external_id="2")
    service.transition(row, "restore")
    assert Opportunity.objects.get(external_id="2").rules_exempt is True
    only("linkedin")
    assert Opportunity.objects.get(external_id="2").status == "new"
    assert Opportunity.objects.filter(source="linkedin").count() == 1


# --- LinkedIn posts: before the model ------------------------------------------------------


ENGLISH_POST = HIRING + " Requisito: Inglés B2+ conversacional."


def test_a_post_that_breaks_a_rule_is_dismissed_without_calling_the_model(prefs, world):
    set_rules(prefs, max_english_level="A2")
    world["posts"] = [post_item("1", ENGLISH_POST)]
    only("linkedin_post")
    row = Opportunity.objects.get(external_id="1")
    assert (row.status, row.dismiss_reason, row.english_level) == ("dismissed", "english_required", "B2")
    assert row.dismiss_category == "english" and row.dismissed_at is not None
    assert row.extracted_at is None and row.ai_summary == ""
    assert world["llm"].requests == []
    run = run_of("linkedin_post")
    assert run.new_count == 0 and run.filtered_count == 1


def test_only_the_clean_posts_reach_the_model(prefs, world):
    set_rules(prefs, max_english_level="A2")
    world["posts"] = [post_item("1", ENGLISH_POST), post_item("2")]
    only("linkedin_post")
    assert len(world["llm"].requests) == 1
    assert Opportunity.objects.get(external_id="2").status == "new"
    assert run_of("linkedin_post").new_count == 1


def test_blocked_company_uses_the_author_name_of_a_company_page_before_extraction(prefs, world):
    set_rules(prefs, blocked_companies=["acme"])
    page_author = {"name": "Acme Careers", "info": "", "linkedinUrl": "https://www.linkedin.com/company/acme"}
    world["posts"] = [post_item("1", author=page_author)]
    only("linkedin_post")
    row = Opportunity.objects.get(external_id="1")
    assert (row.status, row.dismiss_reason) == ("dismissed", "blocked_company")
    assert world["llm"].requests == []
    assert run_of("linkedin_post").rejected_by_rule == {"blocked_company": 1}


def test_an_author_headline_never_blocks_a_post(prefs, world):
    set_rules(prefs, blocked_companies=["acme"])
    person = {"name": "Ana", "info": "ex-Acme, now hiring", "linkedinUrl": "https://www.linkedin.com/in/ana"}
    world["llm"].response = llm_message({"company": "Initech"})
    world["posts"] = [post_item("1", author=person)]
    only("linkedin_post")
    assert Opportunity.objects.get(external_id="1").status == "new"


def test_blocked_phrase_runs_before_the_hiring_prefilter(prefs, world):
    set_rules(prefs, blocked_phrases=["bootcamp"])
    world["posts"] = [post_item("1", "Proud to share that I finished my bootcamp with honors and learned a lot")]
    only("linkedin_post")
    row = Opportunity.objects.get(external_id="1")
    assert row.dismiss_reason == "blocked_phrase"
    assert world["llm"].requests == []


def test_rule_dismissed_posts_are_not_counted_as_analyzed(prefs, world, caplog):
    set_rules(prefs, blocked_phrases=["python"])
    world["posts"] = [post_item("1")]
    with caplog.at_level(logging.INFO):
        only("linkedin_post")
    assert "0 analyzed" in caplog.text and "1 rejected by the rules" in caplog.text


def test_a_stored_backlog_post_is_also_checked_before_the_model(prefs, world):
    set_rules(prefs, max_english_level="A2")
    row = Opportunity.objects.create(
        source="linkedin_post", external_id="old", url="https://www.linkedin.com/posts/old", title="t", kind="post",
        description=ENGLISH_POST, published_at=timezone.now(),
    )
    only("linkedin_post")
    row.refresh_from_db()
    assert (row.status, row.dismiss_reason, row.english_level) == ("dismissed", "english_required", "B2")
    assert world["llm"].requests == []


def test_a_saved_post_is_never_dismissed_by_the_rules(prefs, world):
    set_rules(prefs, max_english_level="A2", blocked_phrases=["python"])
    saved = Opportunity.objects.create(
        source="linkedin_post", external_id="s", url="https://www.linkedin.com/posts/s", title="t", kind="post",
        description=ENGLISH_POST, status="saved",
    )
    result = post_analysis.process([saved], prefs, [], 10, time.monotonic() + 1000, time.monotonic)
    saved.refresh_from_db()
    assert saved.status == "saved" and saved.dismiss_reason == ""
    assert result.rejected == 0


# --- LinkedIn posts: after the model -------------------------------------------------------


def test_the_model_english_level_dismisses_a_post_after_extraction(prefs, world):
    set_rules(prefs, max_english_level="A2")
    world["llm"].response = llm_message({"english_level": "C1"})
    world["posts"] = [post_item("1")]
    only("linkedin_post")
    row = Opportunity.objects.get(external_id="1")
    assert (row.status, row.dismiss_reason, row.english_level) == ("dismissed", "english_required", "C1")
    assert row.dismiss_category == "english" and row.dismissed_at is not None
    assert row.extracted_at is not None
    run = run_of("linkedin_post")
    assert run.new_count == 0 and run.filtered_count == 1


def test_the_extracted_company_can_be_blocked_after_extraction(prefs, world):
    set_rules(prefs, blocked_companies=["Northwind Labs"])
    world["llm"].response = llm_message({"company": "Northwind Labs"})
    world["posts"] = [post_item("1")]
    only("linkedin_post")
    row = Opportunity.objects.get(external_id="1")
    assert (row.status, row.dismiss_reason, row.company_name) == ("dismissed", "blocked_company", "Northwind Labs")


def test_a_blocked_phrase_in_the_post_text_is_caught_before_the_model(prefs, world):
    set_rules(prefs, blocked_phrases=["backend developer"])
    world["posts"] = [post_item("1")]
    only("linkedin_post")
    assert Opportunity.objects.get(external_id="1").dismiss_reason == "blocked_phrase"


def test_the_stricter_of_detector_and_model_is_stored(prefs, world):
    # B2 detected in the text (allowed: the ceiling is C1), the model says A2: B2 stays.
    set_rules(prefs, max_english_level="C1")
    world["llm"].response = llm_message({"english_level": "A2"})
    world["posts"] = [post_item("1", ENGLISH_POST)]
    only("linkedin_post")
    assert Opportunity.objects.get(external_id="1").english_level == "B2"
    # Nothing in the text, the model says B1: B1 is stored.
    world["llm"].response = llm_message({"english_level": "B1"})
    world["posts"] = [post_item("2")]
    only("linkedin_post")
    assert Opportunity.objects.get(external_id="2").english_level == "B1"


def test_an_invalid_model_level_is_ignored(prefs, world):
    world["llm"].response = llm_message({"english_level": "fluent!!"})
    world["posts"] = [post_item("1")]
    only("linkedin_post")
    assert Opportunity.objects.get(external_id="1").english_level == "none"


def test_a_model_answer_without_the_english_field_still_works(prefs, world):
    payload = dict(GOOD)
    del payload["english_level"]
    world["llm"].response.content = [SimpleNamespace(type="text", text=json.dumps(payload))]
    world["posts"] = [post_item("1")]
    only("linkedin_post")
    assert Opportunity.objects.get(external_id="1").status == "new"


def test_the_schema_asks_for_the_english_level():
    prop = post_analysis.SCHEMA["properties"]["english_level"]
    assert prop["enum"] == ["none", "unspecified", "A1", "A2", "B1", "B2", "C1", "C2"]
    assert "english_level" in post_analysis.SCHEMA["required"]


def test_an_applied_post_keeps_its_status_after_extraction_even_if_it_breaks_a_rule(prefs, world):
    set_rules(prefs, max_english_level="A2")
    row = Opportunity.objects.create(
        source="linkedin_post", external_id="s", url="https://www.linkedin.com/posts/s", title="t", kind="post",
        description=HIRING, status="applied",
    )
    result = dict(GOOD, english_level="C2")
    post_analysis._apply(row, result, 0, "m", prefs, [], timezone.now())
    row.refresh_from_db()
    assert row.status == "applied" and row.dismiss_reason == "" and row.english_level == "C2"


# --- runtime overrides reach the actors ----------------------------------------------------


def test_the_jobs_limit_override_is_what_the_actor_gets(prefs, world, settings):
    settings.APIFY_LINKEDIN_LIMIT = 50
    set_rules(prefs, jobs_limit_per_keyword=7)
    only("linkedin")
    assert world["jobs_calls"][0]["input"]["limit"] == 7


def test_the_keyword_cap_override_limits_the_linkedin_searches(prefs, world, settings):
    settings.APIFY_MAX_KEYWORDS_PER_RUN = 5
    set_rules(prefs, keywords=["python", "django", "flask"], max_keywords_per_run=2)
    only("linkedin")
    assert [c["input"]["keywords"] for c in world["jobs_calls"]] == ["python", "django"]


def test_without_overrides_the_env_defaults_still_apply(prefs, world, settings):
    settings.APIFY_LINKEDIN_LIMIT = 25
    only("linkedin")
    assert world["jobs_calls"][0]["input"]["limit"] == 25


def test_the_posts_overrides_change_what_the_actor_gets(prefs, world, settings):
    settings.APIFY_POSTS_PER_QUERY = 10
    settings.APIFY_POSTS_MAX_QUERIES = 4
    set_rules(prefs, posts_per_query=3, posts_max_queries=1)
    only("linkedin_post")
    call = world["posts_calls"][0]
    assert len(call["input"]["searchQueries"]) == 1 and call["input"]["maxPosts"] == 3 and call["max_items"] == 3


def test_the_age_override_reaches_both_actors(prefs, world, settings):
    settings.OPPORTUNITY_MAX_AGE_DAYS = 7
    set_rules(prefs, max_age_days=1)
    only("linkedin")
    only("linkedin_post")
    assert world["jobs_calls"][0]["input"]["datePosted"] == apify.date_posted_for(1)
    assert world["posts_calls"][0]["input"]["postedLimit"] == "24h"


def test_the_age_override_is_the_recency_window_of_a_run(prefs, world):
    old = int(time.time()) - 3 * 24 * 3600
    world["gob"] = [job("old", published_at=old), job("new", published_at=int(time.time()) - 24 * 3600)]
    set_rules(prefs, max_age_days=2)
    only("getonboard")
    assert list(Opportunity.objects.values_list("external_id", flat=True)) == ["new"]


# --- poison items, restore stickiness ------------------------------------------------------


def picky_detector(monkeypatch):
    real = english.detect

    def picky(title, description=""):
        if "POISON" in (description or ""):
            raise RuntimeError("SECRETPAYLOAD")
        return real(title, description)

    monkeypatch.setattr(english, "detect", picky)


def test_a_posting_that_makes_the_detector_raise_is_kept_and_counted(prefs, world, monkeypatch, caplog):
    set_rules(prefs, max_english_level="A2")
    picky_detector(monkeypatch)
    world["gob"] = [job("poison", description="<p>POISON</p>"), job("fine"), job("english", description="<p>Inglés C1</p>")]
    with caplog.at_level(logging.WARNING):
        only("getonboard")
    run = run_of("getonboard")
    assert run.ok and "rule_errors=1" in caplog.text
    stored = dict(Opportunity.objects.values_list("external_id", "english_level"))
    # The rejected job is stored too (dismissed); the poison one is kept, unevaluated.
    assert stored == {"poison": "", "fine": "none", "english": "C1"}
    assert Opportunity.objects.get(external_id="english").status == "dismissed"
    assert run.rejected_by_rule == {"english_required": 1}
    assert "SECRETPAYLOAD" not in caplog.text and "RuntimeError" in caplog.text


def test_a_post_that_breaks_the_rules_engine_does_not_abort_the_batch(prefs, world, monkeypatch):
    set_rules(prefs, max_english_level="A2")
    picky_detector(monkeypatch)
    poison = Opportunity.objects.create(
        source="linkedin_post", external_id="p", url="https://www.linkedin.com/posts/p", title="t", kind="post",
        description=HIRING + " POISON", published_at=timezone.now(),
    )
    good = Opportunity.objects.create(
        source="linkedin_post", external_id="g", url="https://www.linkedin.com/posts/g", title="t", kind="post",
        description=HIRING, published_at=timezone.now(),
    )
    world["llm"] = FakeClient()
    result = post_analysis.process([poison, good], prefs, [], 10, time.monotonic() + 1000, time.monotonic)
    assert result.rule_errors >= 1
    poison.refresh_from_db()
    assert poison.status != "dismissed" or poison.dismiss_reason != "english_required"


def test_a_restored_rejected_post_stays_new_through_process_and_analysis(prefs, world):
    set_rules(prefs, max_english_level="A2")
    world["posts"] = [post_item("1", ENGLISH_POST)]
    only("linkedin_post")
    row = Opportunity.objects.get(external_id="1")
    assert row.status == "dismissed"
    service.transition(row, "restore")
    row.refresh_from_db()
    assert row.status == "new" and row.rules_exempt is True
    world["posts"] = []
    only("linkedin_post")
    row.refresh_from_db()
    assert row.status == "new" and row.extracted_at is not None
    world["llm"].response = llm_message({"english_level": "C1"})
    row.extracted_at = None
    row.save(update_fields=["extracted_at"])
    post_analysis.enrich(row)
    row.refresh_from_db()
    assert row.status == "new" and row.english_level == "C1"


def test_the_model_cannot_raise_a_level_the_detector_saw_negated(prefs, world):
    set_rules(prefs, max_english_level="A2")
    world["llm"].response = llm_message({"english_level": "C1"})
    world["posts"] = [post_item("1", HIRING + " Inglés avanzado no excluyente.")]
    only("linkedin_post")
    row = Opportunity.objects.get(external_id="1")
    assert (row.status, row.english_level) == ("new", "none")


# --- Get on Board rejections are stored dismissed, with their evidence ---------------------------------


def test_getonboard_rejected_jobs_are_stored_dismissed_counted_and_explained(prefs, world):
    set_rules(prefs, max_english_level="A2", blocked_phrases=["Bootcamp"], blocked_companies=["Northwind Labs"])
    world["gob"] = [
        job("fine"),
        job("english", description="<p>Python.</p><p>Inglés B2+ conversacional</p>"),
        job("phrase", description="<p>Mentor de Bootcamp</p>"),
        job("company", company="Northwind Labs S.A."),
    ]
    only("getonboard")
    run = run_of("getonboard")
    # Only the clean job is "new": the rejected ones are stored hidden and counted as filtered.
    assert (run.fetched_count, run.new_count, run.filtered_count) == (4, 1, 3)
    assert run.rejected_by_rule == {"english_required": 1, "blocked_phrase": 1, "blocked_company": 1}
    rows = {o.external_id: o for o in Opportunity.objects.all()}
    assert rows["fine"].status == "new" and rows["fine"].rule_evidence == ""
    assert {k: (v.status, v.dismiss_reason, v.rule_evidence) for k, v in rows.items() if k != "fine"} == {
        "english": ("dismissed", "english_required", "Inglés B2+ conversacional"),
        "phrase": ("dismissed", "blocked_phrase", "Bootcamp"),
        "company": ("dismissed", "blocked_company", "Northwind Labs S.A."),
    }
    assert {k: v.dismiss_category for k, v in rows.items()} == {
        "fine": "", "english": "english", "phrase": "other", "company": "other",
    }
    assert rows["english"].english_level == "B2"


def test_a_rejected_getonboard_job_is_not_duplicated_and_a_restore_sticks(prefs, world):
    set_rules(prefs, max_english_level="none")
    world["gob"] = [job("english", description="<p>Fluent English required</p>")]
    only("getonboard")
    only("getonboard")
    assert Opportunity.objects.count() == 1 and run_of("getonboard").filtered_count == 0
    row = Opportunity.objects.get(external_id="english")
    assert row.status == "dismissed" and row.rule_evidence
    restored = service.transition(row, "restore")
    assert (restored.status, restored.rule_evidence, restored.rules_exempt) == ("new", "", True)
    only("getonboard")
    assert Opportunity.objects.get(external_id="english").status == "new"


def test_a_rejected_job_keeps_only_a_trimmed_description_and_a_bounded_evidence(prefs, world):
    set_rules(prefs, max_english_level="none")
    world["gob"] = [job("long", description="<p>Inglés avanzado " + "palabra " * 400 + "</p>")]
    only("getonboard")
    row = Opportunity.objects.get(external_id="long")
    assert len(row.description) <= service.REJECTED_DESCRIPTION_CHARS and 0 < len(row.rule_evidence) <= 240


def test_a_rejected_linkedin_job_and_post_carry_their_evidence(prefs, world):
    set_rules(prefs, max_english_level="none", blocked_companies=["Northwind Labs"])
    world["jobs"] = [linkedin_item("2", description="Fluent English required"), linkedin_item("3", companyName="Northwind Labs S.A.")]
    only("linkedin")
    assert Opportunity.objects.get(external_id="2").rule_evidence == "Fluent English required"
    assert Opportunity.objects.get(external_id="3").rule_evidence == "Northwind Labs S.A."
    world["posts"] = [post_item("9", content=ENGLISH_POST)]
    only("linkedin_post")
    post = Opportunity.objects.get(source="linkedin_post")
    assert (post.status, post.dismiss_reason) == ("dismissed", "english_required")
    assert post.rule_evidence.endswith("Requisito: Inglés B2+ conversacional.") or "Inglés B2+" in post.rule_evidence


def test_the_evidence_is_set_when_the_extracted_company_dismisses_a_post_after_extraction(prefs, world):
    set_rules(prefs, max_english_level="A2", blocked_companies=["Acme"])
    world["posts"] = [post_item("5")]
    only("linkedin_post")
    post = Opportunity.objects.get(source="linkedin_post")
    assert (post.status, post.dismiss_reason, post.rule_evidence) == ("dismissed", "blocked_company", "Acme")
