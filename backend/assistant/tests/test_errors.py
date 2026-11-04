"""Error codes shared by the backend events and the frontend translations."""

import json
from pathlib import Path

import pytest

from assistant import errors

FRONTEND_SRC = Path(__file__).resolve().parents[3] / "frontend" / "src"
LOCALES = FRONTEND_SRC / "shared" / "i18n" / "locales"


def test_codes_are_unique_snake_case():
    assert len(errors.ALL) == len(set(errors.ALL))
    assert all(code.isidentifier() and code.islower() for code in errors.ALL)


@pytest.mark.skipif(not LOCALES.is_dir(), reason="frontend sources not available")
@pytest.mark.parametrize("locale", ["en.json", "es.json"])
def test_every_code_has_a_translation(locale):
    translations = json.loads((LOCALES / locale).read_text(encoding="utf-8"))["assistant"]["errors"]
    assert set(errors.ALL) <= set(translations)
