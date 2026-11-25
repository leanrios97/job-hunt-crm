"""manage.py backfill_english_level: stores the detected English level on rows that still have none."""

from io import StringIO

import pytest
from django.core.management import call_command

from opportunities import english
from opportunities.models import Opportunity

pytestmark = pytest.mark.django_db


def make(external_id, description="", title="t", **extra):
    return Opportunity.objects.create(
        source="getonboard", external_id=external_id, url=f"https://x.example/{external_id}", title=title,
        description=description, **extra,
    )


def run(*args):
    out = StringIO()
    call_command("backfill_english_level", *args, stdout=out)
    return out.getvalue()


def levels():
    return dict(Opportunity.objects.values_list("external_id", "english_level"))


def test_it_stores_the_detected_level_only_on_rows_without_one():
    make("a", "Requisitos: inglés B2")
    make("b", "Solo Python")
    make("c", "Inglés es un plus")
    make("d", "Se requiere inglés")
    make("done", "Inglés avanzado", english_level="A1")
    output = run()
    assert levels() == {"a": "B2", "b": "none", "c": "none", "d": "unspecified", "done": "A1"}
    assert "4 rows updated" in output and "0 failed" in output


def test_it_is_idempotent_and_writes_nothing_the_second_time():
    make("a", "Inglés B2")
    run()
    before = Opportunity.objects.get(external_id="a").updated_at
    assert "0 rows updated" in run()
    assert Opportunity.objects.get(external_id="a").updated_at == before


def test_it_works_in_batches(monkeypatch):
    for n in range(7):
        make(f"x{n}", "Inglés avanzado")
    output = run("--batch-size", "3")
    assert set(levels().values()) == {"C1"} and "7 rows updated" in output


def test_a_row_the_detector_chokes_on_is_skipped_and_counted(monkeypatch):
    make("bad", "POISON")
    make("ok", "Inglés B2")
    real = english.detect

    def picky(title, description=""):
        if "POISON" in description:
            raise RuntimeError("SECRET")
        return real(title, description)

    monkeypatch.setattr(english, "detect", picky)
    output = run()
    assert levels() == {"bad": "", "ok": "B2"} and "1 failed" in output and "SECRET" not in output
