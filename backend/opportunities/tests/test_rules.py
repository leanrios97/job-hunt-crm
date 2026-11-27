"""The exclusion rules engine: pure functions over a posting dict and the preferences."""

from types import SimpleNamespace

import pytest

from opportunities import rules
from opportunities.models import Opportunity


def prefs(**kwargs):
    base = {"max_english_level": "any", "english_unspecified": "allow", "blocked_phrases": [], "blocked_companies": []}
    return SimpleNamespace(**{**base, **kwargs})


def posting(**kwargs):
    base = {"title": "Backend Developer", "description": "Python y Django.", "company_name": "Acme"}
    return {**base, **kwargs}


def test_default_preferences_reject_nothing():
    assert rules.evaluate(posting(description="Inglés C2 y más"), prefs()) is None


def test_english_above_the_ceiling_is_rejected():
    assert rules.evaluate(posting(description="Inglés B2+"), prefs(max_english_level="A2")) == "english_required"


def test_english_at_or_below_the_ceiling_is_kept():
    assert rules.evaluate(posting(description="Inglés A2"), prefs(max_english_level="A2")) is None
    assert rules.evaluate(posting(description="Inglés básico"), prefs(max_english_level="A2")) is None


def test_none_rejects_any_english_requirement_but_not_a_soft_mention():
    p = prefs(max_english_level="none")
    assert rules.evaluate(posting(description="Se requiere inglés"), p) == "english_required"
    assert rules.evaluate(posting(description="Inglés es un plus"), p) is None
    assert rules.evaluate(posting(description="No requiere inglés"), p) is None


def test_unspecified_english_follows_the_policy():
    text = posting(description="Se requiere inglés")
    assert rules.evaluate(text, prefs(max_english_level="A2", english_unspecified="allow")) is None
    assert rules.evaluate(text, prefs(max_english_level="A2", english_unspecified="reject")) == "english_required"


def test_a_stored_level_is_used_instead_of_detecting_again():
    p = prefs(max_english_level="A2")
    assert rules.evaluate(posting(description="Sin detalle", english_level="C1"), p) == "english_required"
    assert rules.evaluate(posting(description="Inglés C2", english_level="none"), p) is None


def test_an_unanalyzed_level_is_detected_from_the_text():
    p = prefs(max_english_level="A2")
    assert rules.evaluate(posting(description="Inglés C1", english_level=""), p) == "english_required"


def test_blocked_phrase_in_the_description_or_title_ignoring_case_accents_and_spaces():
    p = prefs(blocked_phrases=["Años  de experiencia en SALES", "bootcamp"])
    assert rules.evaluate(posting(description="Pedimos 5 años de\nexperiencia en sales."), p) == "blocked_phrase"
    assert rules.evaluate(posting(title="Bootcamp mentor"), p) == "blocked_phrase"
    assert rules.evaluate(posting(description="Python"), p) is None


def test_blocked_phrase_without_accent_matches_an_accented_text():
    assert rules.evaluate(posting(description="Trabajo en MÉXICO"), prefs(blocked_phrases=["mexico"])) == "blocked_phrase"


def test_blocked_phrases_match_whole_words_only():
    p = prefs(blocked_phrases=["java", "go", "c++"])
    assert rules.evaluate(posting(description="Experiencia con JavaScript y Django"), p) is None
    assert rules.evaluate(posting(description="Stack: Java, Spring"), p) == "blocked_phrase"
    assert rules.evaluate(posting(description="We use Go daily"), p) == "blocked_phrase"
    assert rules.evaluate(posting(description="Sólido C++ y Rust"), p) == "blocked_phrase"
    assert rules.evaluate(posting(description="Cargo y Django"), p) is None


def test_entries_that_are_not_a_list_are_ignored():
    p = prefs(blocked_phrases="bootcamp", blocked_companies={"a": 1})
    assert rules.evaluate(posting(description="x bootcamp"), p) is None


def test_blank_entries_never_match():
    assert rules.evaluate(posting(), prefs(blocked_phrases=["", "  "], blocked_companies=[" ", ""])) is None
    assert rules.evaluate(posting(), prefs(blocked_phrases=[None, 5])) is None


def test_blocked_company_matches_the_company_name_as_whole_words():
    p = prefs(blocked_companies=["acme"])
    assert rules.evaluate(posting(company_name="ACME Corp"), p) == "blocked_company"
    assert rules.evaluate(posting(company_name="Acmé"), p) == "blocked_company"
    assert rules.evaluate(posting(company_name="Acmeology"), p) is None
    assert rules.evaluate(posting(company_name="Other"), p) is None


COMPANY_PAGE = "https://www.linkedin.com/company/northwind-labs"
PERSON = "https://www.linkedin.com/in/ana"


def test_a_post_without_company_matches_only_the_name_of_a_company_page_author():
    p = prefs(blocked_companies=["Northwind Labs"])
    page = posting(company_name="", author_name="Northwind Labs Careers", author_url=COMPANY_PAGE)
    assert rules.evaluate(page, p) == "blocked_company"
    person = posting(company_name="", author_name="Northwind Labs Careers", author_url=PERSON)
    assert rules.evaluate(person, p) is None


def test_the_author_headline_never_blocks():
    p = prefs(blocked_companies=["Acme"])
    headline = posting(company_name="", author_name="Ana", author_headline="ex-Acme | Talent at Acme", author_url=PERSON)
    assert rules.evaluate(headline, p) is None
    assert rules.evaluate({**headline, "author_url": COMPANY_PAGE}, p) is None


def test_the_extracted_company_wins_over_the_author_text():
    p = prefs(blocked_companies=["Northwind Labs"])
    extracted = posting(company_name="Acme", author_name="Northwind Labs", author_url=COMPANY_PAGE)
    assert rules.evaluate(extracted, p) is None


def test_the_company_is_not_searched_in_the_description():
    assert rules.evaluate(posting(description="Ex Northwind Labs welcome"), prefs(blocked_companies=["Northwind Labs"])) is None


def test_reason_order_english_then_phrase_then_company():
    p = prefs(max_english_level="A1", blocked_phrases=["python"], blocked_companies=["acme"])
    assert rules.evaluate(posting(description="Python, inglés C1"), p) == "english_required"
    assert rules.evaluate(posting(description="Python"), p) == "blocked_phrase"
    assert rules.evaluate(posting(description="Java"), p) == "blocked_company"


@pytest.mark.django_db
def test_a_stored_row_is_evaluated_like_a_posting():
    row = Opportunity.objects.create(
        source="linkedin_post", external_id="1", url="https://x.example/1", title="t", kind="post",
        description="Buscamos dev. Inglés avanzado", author_name="Acme Careers",
        author_url="https://www.linkedin.com/company/acme",
    )
    assert rules.evaluate_row(row, prefs(max_english_level="B1")) == "english_required"
    assert rules.evaluate_row(row, prefs(blocked_companies=["acme"])) == "blocked_company"
    assert rules.evaluate_row(row, prefs()) is None


def test_reason_codes():
    assert rules.REASONS == ("english_required", "blocked_phrase", "blocked_company")


# --- ensure_english_level / reject_reason / screen -----------------------------------------


@pytest.mark.django_db
def test_ensure_english_level_detects_on_the_fly_and_never_writes():
    row = Opportunity.objects.create(
        source="getonboard", external_id="1", url="https://x.example/1", title="t", description="Inglés B2", english_level="",
    )
    assert rules.ensure_english_level(row) == "B2"
    row.refresh_from_db()
    assert row.english_level == ""
    row.english_level = "A1"
    assert rules.ensure_english_level(row) == "A1"
    assert rules.ensure_english_level({"title": "t", "description": "Fluent English"}) == "C1"


@pytest.mark.django_db
def test_reject_reason_judges_only_new_rows_that_are_not_exempt():
    p = prefs(max_english_level="A2")
    row = Opportunity.objects.create(
        source="getonboard", external_id="1", url="https://x.example/1", title="t", description="Inglés C1",
    )
    assert rules.reject_reason(row, p) == "english_required"
    row.rules_exempt = True
    assert rules.reject_reason(row, p) is None
    row.rules_exempt, row.status = False, "saved"
    assert rules.reject_reason(row, p) is None
    assert rules.reject_reason({"title": "t", "description": "Inglés C1"}, p) == "english_required"


def test_screen_never_raises(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("SECRET")

    monkeypatch.setattr("opportunities.english.detect", boom)
    result = rules.screen({"title": "t", "description": "x"}, prefs(max_english_level="A2"))
    assert (result.level, result.reason, result.failed) == ("", None, True)
    ok = rules.screen({"title": "t", "description": "x", "english_level": "B2"}, prefs(max_english_level="A2"))
    assert (ok.level, ok.reason, ok.failed) == ("B2", "english_required", False)


def test_a_provisional_title_that_cuts_the_text_mid_sentence_is_not_read_on_its_own():
    description = "Buscamos dev Python para nuestro equipo remoto. Inglés avanzado no excluyente"
    cut = {"title": "Buscamos dev Python para nuestro equipo remoto. Inglés", "description": description}
    assert rules.ensure_english_level(cut) == "none"
    own_title = {"title": "Fluent English required", "description": "Python"}
    assert rules.ensure_english_level(own_title) == "C1"


# --- Evidence: why a posting was rejected, in the posting's own words -----------------------------


def test_explain_gives_the_original_clause_for_an_english_rejection():
    text = posting(description="Python.\n- Inglés B2+ conversacional\n- Docker")
    assert rules.explain(text, prefs(max_english_level="A2")) == ("english_required", "Inglés B2+ conversacional")


def test_explain_gives_the_phrase_the_user_typed_and_the_company_name_shown():
    assert rules.explain(posting(description="Mentor de BOOTCAMP"), prefs(blocked_phrases=["Bootcamp"])) == (
        "blocked_phrase", "Bootcamp",
    )
    assert rules.explain(posting(company_name="Northwind Labs S.A."), prefs(blocked_companies=["northwind labs"])) == (
        "blocked_company", "Northwind Labs S.A.",
    )
    page = posting(company_name="", author_name="Northwind Labs Careers", author_url="https://www.linkedin.com/company/northwind-labs")
    assert rules.explain(page, prefs(blocked_companies=["Northwind Labs"])) == ("blocked_company", "Northwind Labs Careers")


def test_explain_without_a_rejection_is_empty_and_evidence_is_never_longer_than_the_column():
    assert rules.explain(posting(), prefs(max_english_level="A2")) == (None, "")
    long_company = "Acme " + "x" * 500
    assert len(rules.explain(posting(company_name=long_company), prefs(blocked_companies=["acme"]))[1]) <= 240
    assert len(rules.explain(posting(description="Inglés B2 " + "x" * 900), prefs(max_english_level="A2"))[1]) <= 240


def test_a_stored_level_without_a_clause_has_no_evidence():
    assert rules.explain(posting(description="Sin detalle", english_level="C1"), prefs(max_english_level="A2")) == (
        "english_required", "",
    )


def test_screen_carries_the_evidence_and_evaluate_is_unchanged():
    item = {"title": "t", "description": "Requisito: inglés avanzado", "status": "new"}
    screening = rules.screen(item, prefs(max_english_level="A2"))
    assert (screening.level, screening.reason, screening.failed, screening.evidence) == (
        "C1", "english_required", False, "Requisito: inglés avanzado",
    )
    assert rules.evaluate(item, prefs(max_english_level="A2")) == "english_required"
    assert rules.screen({**item, "rules_exempt": True}, prefs(max_english_level="A2")).evidence == ""


# --- Hyphens: "full stack" and "Full-Stack" are the same phrase ------------------------------------


def test_a_hyphen_between_letters_is_a_space_for_phrases():
    assert rules.evaluate(posting(title="Full-Stack Developer"), prefs(blocked_phrases=["full stack"])) == "blocked_phrase"
    assert rules.evaluate(posting(title="Full Stack Developer"), prefs(blocked_phrases=["full-stack"])) == "blocked_phrase"
    assert rules.evaluate(posting(title="Full-Stack Developer"), prefs(blocked_phrases=["Full-Stack"])) == "blocked_phrase"
    assert rules.evaluate(posting(title="Fullstack Developer"), prefs(blocked_phrases=["full stack"])) is None


def test_hyphens_do_not_break_the_symbols_and_boundaries():
    p = prefs(blocked_phrases=["c++", "c#", "node.js", "stack"])
    assert rules.evaluate(posting(description="Sólido C++ y Rust"), p) == "blocked_phrase"
    assert rules.evaluate(posting(description="Backend en C#"), p) == "blocked_phrase"
    assert rules.evaluate(posting(description="Node.js y TypeScript"), p) == "blocked_phrase"
    assert rules.evaluate(posting(title="Full-Stack Developer"), p) == "blocked_phrase"  # "stack" is a word of it
    # A hyphen is still a word boundary: "java" blocks "Java-based" (and, knowingly, "java-script").
    assert rules.evaluate(posting(description="Java-based services"), prefs(blocked_phrases=["java"])) == "blocked_phrase"
    assert rules.evaluate(posting(description="JavaScript"), prefs(blocked_phrases=["java"])) is None
    assert rules.normalize("A-B x-ray - dash 3-4") == "a b x ray - dash 3 4"
