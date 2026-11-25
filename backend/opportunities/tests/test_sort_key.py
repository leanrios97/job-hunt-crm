"""The SORT_KEY SQLite function behind accent- and case-insensitive text ordering."""

import pytest
from django.db import connection

from opportunities.collation import sort_key

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize(
    ("value", "same_as"),
    [("Ávila", "avila"), ("ÁLVARO", "álvaro"), ("São Paulo", "sao paulo"), ("Zürich", "zurich")],
)
def test_case_and_accents_fold_to_the_same_key(value, same_as):
    assert sort_key(value) == sort_key(same_as)


def test_enye_sorts_after_every_n_and_before_o():
    assert sort_key("nzzz") < sort_key("ñ") < sort_key("ña") < sort_key("o")
    assert sort_key("Ñandú") == sort_key("ñandu")
    assert sort_key("Ñandú") != sort_key("nandu")


@pytest.mark.parametrize("value", [None, ""])
def test_null_and_empty_have_no_key(value):
    assert sort_key(value) is None


def test_the_function_is_registered_on_the_connection():
    with connection.cursor() as cursor:
        cursor.execute("SELECT SORT_KEY(%s), SORT_KEY(''), SORT_KEY(NULL)", ["Ávila"])
        assert cursor.fetchone() == (sort_key("Ávila"), None, None)
