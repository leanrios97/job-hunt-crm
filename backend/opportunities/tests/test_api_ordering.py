"""`?ordering=` on the inbox list: a whitelist, nulls last, case-insensitive text, a stable tie-breaker."""

import datetime as dt

import pytest
from django.utils import timezone

from opportunities.models import Opportunity

pytestmark = pytest.mark.django_db

BASE = "/api/opportunities/"
NOW = timezone.now()


def _make(n, **kwargs):
    defaults = {
        "source": "getonboard", "external_id": f"job-{n}", "url": f"https://www.getonbrd.com/jobs/job-{n}",
        "title": f"Developer {n}", "company_name": "Acme", "score": 50, "published_at": NOW - dt.timedelta(hours=n),
        "fetched_at": NOW - dt.timedelta(hours=n),
    }
    return Opportunity.objects.create(**{**defaults, **kwargs})


def _ids(api, ordering, **params):
    response = api.get(BASE, {"ordering": ordering, **params})
    assert response.status_code == 200
    return [row["id"] for row in response.json()["results"]]


# Each sortable field: three rows whose values sort a < b < c.
CASES = {
    "score": [{"score": 10}, {"score": 50}, {"score": 90}],
    "ai_score": [{"ai_score": 20}, {"ai_score": 60}, {"ai_score": 80}],
    "title": [{"title": "alpha"}, {"title": "Beta"}, {"title": "gamma"}],
    "company_name": [{"company_name": "acme"}, {"company_name": "Globex"}, {"company_name": "initech"}],
    "source": [{"source": "getonboard"}, {"source": "linkedin"}, {"source": "linkedin_post"}],
    "work_mode": [{"work_mode": "hybrid"}, {"work_mode": "onsite"}, {"work_mode": "remote"}],
    "location": [{"location": "argentina"}, {"location": "Chile"}, {"location": "uruguay"}],
    "published_at": [{"published_at": NOW - dt.timedelta(days=3)}, {"published_at": NOW - dt.timedelta(days=2)}, {"published_at": NOW - dt.timedelta(days=1)}],
    "fetched_at": [{"fetched_at": NOW - dt.timedelta(days=3)}, {"fetched_at": NOW - dt.timedelta(days=2)}, {"fetched_at": NOW - dt.timedelta(days=1)}],
}


@pytest.mark.parametrize("field", sorted(CASES))
def test_each_allowed_field_sorts_ascending_and_descending(api, field):
    # Created out of order so neither id nor insertion order can pass for the requested order.
    b, c, a = (_make(n, **CASES[field][i]) for n, i in ((1, 1), (2, 2), (3, 0)))
    assert _ids(api, field) == [a.id, b.id, c.id]
    assert _ids(api, f"-{field}") == [c.id, b.id, a.id]


def test_ordering_covers_the_whole_result_set_not_only_the_page(api):
    rows = [_make(n, title=f"T{n:02d}") for n in range(1, 31)]
    first_page = _ids(api, "-title")
    assert len(first_page) == 25
    assert first_page[0] == rows[-1].id
    assert api.get(BASE, {"ordering": "-title", "page": 2}).json()["results"][-1]["id"] == rows[0].id


def test_an_unknown_field_is_ignored_and_the_default_order_applies(api):
    low = _make(1, score=10)
    high = _make(2, score=90)
    assert _ids(api, "description") == [high.id, low.id]
    assert _ids(api, "-ai_cost_usd") == [high.id, low.id]


def test_a_known_field_is_kept_when_mixed_with_an_unknown_one(api):
    b = _make(1, title="b")
    a = _make(2, title="a")
    assert _ids(api, "bogus,title") == [a.id, b.id]


def test_ties_break_by_newest_publication_then_by_id(api):
    same = NOW - dt.timedelta(hours=1)
    first = _make(1, score=50, published_at=same)
    second = _make(2, score=50, published_at=same)
    newer = _make(3, score=50, published_at=NOW)
    assert _ids(api, "score") == [newer.id, second.id, first.id]
    assert _ids(api, "-score") == [newer.id, second.id, first.id]


def test_empty_values_sort_last_in_both_directions(api):
    unscored = _make(1, ai_score=None, published_at=None)
    scored = _make(2, ai_score=40, published_at=NOW)
    assert _ids(api, "ai_score") == [scored.id, unscored.id]
    assert _ids(api, "-ai_score") == [scored.id, unscored.id]
    assert _ids(api, "published_at") == [scored.id, unscored.id]


def test_ordering_works_together_with_the_filters(api):
    keep_b = _make(1, title="b", source="linkedin")
    keep_a = _make(2, title="a", source="linkedin")
    _make(3, title="0", source="getonboard")
    _make(4, title="00", source="linkedin", status=Opportunity.Status.SAVED)
    assert _ids(api, "title", source="linkedin", status="new") == [keep_a.id, keep_b.id]


def test_the_default_order_is_unchanged(api):
    older = _make(1, score=80, published_at=NOW - dt.timedelta(days=2))
    newer = _make(2, score=80, published_at=NOW)
    top = _make(3, score=95)
    response = api.get(BASE)
    assert [row["id"] for row in response.json()["results"]] == [top.id, newer.id, older.id]


BLANKABLE = {
    "title": ("alpha", "Beta"),
    "company_name": ("acme", "Globex"),
    "work_mode": ("hybrid", "remote"),
    "location": ("argentina", "Chile"),
}


@pytest.mark.parametrize("field", sorted(BLANKABLE))
def test_blank_strings_sort_last_in_both_directions(api, field):
    low_value, high_value = BLANKABLE[field]
    blank = _make(1, **{field: ""})
    high = _make(2, **{field: high_value})
    low = _make(3, **{field: low_value})
    assert _ids(api, field) == [low.id, high.id, blank.id]
    assert _ids(api, f"-{field}") == [high.id, low.id, blank.id]


def test_blank_strings_tie_by_newest_publication_then_id(api):
    older_blank = _make(1, location="", published_at=NOW - dt.timedelta(days=2))
    newer_blank = _make(2, location="", published_at=NOW)
    placed = _make(3, location="Chile")
    assert _ids(api, "location") == [placed.id, newer_blank.id, older_blank.id]
    assert _ids(api, "-location") == [placed.id, newer_blank.id, older_blank.id]


def test_accented_text_sorts_with_its_base_letter_in_both_directions(api):
    zarate = _make(1, location="Zárate")
    avila = _make(2, location="Ávila")
    azul = _make(3, location="Azul")
    aguas = _make(4, location="Águas Claras")
    avellaneda = _make(5, location="Avellaneda")
    expected = [aguas.id, avellaneda.id, avila.id, azul.id, zarate.id]
    assert _ids(api, "location") == expected
    assert _ids(api, "-location") == expected[::-1]


def test_accented_company_and_title_sort_with_their_base_letter(api):
    oscar = _make(1, company_name="Óscar SA", title="Ómnibus")
    nube = _make(2, company_name="nube", title="norte")
    pampa = _make(3, company_name="Pampa", title="Pato")
    assert _ids(api, "company_name") == [nube.id, oscar.id, pampa.id]
    assert _ids(api, "title") == [nube.id, oscar.id, pampa.id]


def test_case_and_accent_variants_tie_and_fall_to_the_tie_breakers(api):
    older = _make(1, location="álvaro", published_at=NOW - dt.timedelta(days=2))
    newer = _make(2, location="Álvaro", published_at=NOW - dt.timedelta(days=1))
    plain = _make(3, location="ALVARO", published_at=NOW)
    assert _ids(api, "location") == [plain.id, newer.id, older.id]
    assert _ids(api, "-location") == [plain.id, newer.id, older.id]


def test_enye_is_its_own_letter_between_n_and_o(api):
    oca = _make(1, location="Oca")
    nandu = _make(2, location="Ñandú")
    nuble = _make(3, location="Nuble")
    nz = _make(4, location="nz")
    assert _ids(api, "location") == [nuble.id, nz.id, nandu.id, oca.id]
    assert _ids(api, "-location") == [oca.id, nandu.id, nz.id, nuble.id]


def test_blanks_stay_last_next_to_accented_values(api):
    blank = _make(1, location="")
    zurich = _make(2, location="Zúrich")
    avila = _make(3, location="Ávila")
    assert _ids(api, "location") == [avila.id, zurich.id, blank.id]
    assert _ids(api, "-location") == [zurich.id, avila.id, blank.id]
