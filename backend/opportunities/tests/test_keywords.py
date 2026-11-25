"""TF-IDF keywords per dismissal category (keywords.py): pure, deterministic, no database."""

import random

from opportunities import keywords

ENGLISH = [
    "Buscamos desarrollador con inglés avanzado para reuniones diarias con clientes. https://acme.example/jobs",
    "Inglés avanzado excluyente, trabajarás con un equipo en Estados Unidos. Escribir a rrhh@acme.example",
    "Requisito: inglés avanzado conversacional y Python 3.12",
    "Fluent English required, inglés avanzado para el día a día con el cliente",
    "El equipo habla inglés avanzado; el cliente está en Estados Unidos",
    "Inglés avanzado oral y escrito, cliente internacional, 2024",
]
LOCATION = [
    "Solo residentes en Ciudad de México, oficina en Polanco",
    "Posición para Ciudad de México únicamente",
    "Candidatos de Ciudad de México con permiso de trabajo",
    "Ubicación: Ciudad de México, contrato local",
    "Debes vivir en Ciudad de México",
]
OTHER = [
    "Empresa de seguros busca analista",
    "Analista de datos para seguros",
    "Puesto de analista",
]


def corpus():
    return [("english", t) for t in ENGLISH] + [("location", t) for t in LOCATION] + [("other", t) for t in OTHER]


def terms(result, category):
    return [entry["term"] for entry in result[category]["terms"]]


def test_normalize_lowercases_strips_accents_urls_emails_and_numbers():
    text = "Inglés AVANZADO https://x.example/a?b=1 www.acme.example hola@acme.example 2024 C1"
    assert keywords.normalize(text).split() == ["ingles", "avanzado", "c1"]


def test_the_distinctive_terms_of_each_category_come_first():
    result = keywords.extract(corpus())
    assert terms(result, "english")[0] in {"ingles avanzado", "ingles", "avanzado"}
    assert "ingles avanzado" in terms(result, "english")
    assert "ciudad mexico" in terms(result, "location") or "mexico" in terms(result, "location")
    assert "ingles" not in terms(result, "location")


def test_each_keyword_has_a_score_and_how_many_documents_of_the_category_contain_it():
    result = keywords.extract(corpus())
    entry = next(e for e in result["english"]["terms"] if e["term"] == "ingles avanzado")
    assert entry["docs"] == 6 and 0 < entry["score"] <= 1
    scores = [e["score"] for e in result["english"]["terms"]]
    assert scores == sorted(scores, reverse=True) and len(scores) <= keywords.TOP_TERMS
    assert result["english"]["docs"] == 6 and result["location"]["docs"] == 5


def test_stopwords_urls_emails_numbers_and_short_tokens_never_become_keywords():
    result = keywords.extract(corpus())
    found = {word for category in ("english", "location") for term in terms(result, category) for word in term.split()}
    assert not found & {"con", "para", "el", "en", "de", "la", "the", "and", "a"}
    assert not any(word.isdigit() or len(word) < 3 for word in found)
    assert not found & {"https", "acme", "example", "rrhh", "www"}


def test_a_term_in_a_single_document_is_ignored():
    result = keywords.extract(corpus())
    assert "polanco" not in terms(result, "location")


def test_a_category_with_too_few_documents_gets_no_keywords():
    result = keywords.extract(corpus())
    assert result["other"] == {"docs": 3, "enough_data": False, "terms": []}
    assert result["english"]["enough_data"] is True


def test_the_result_is_deterministic_whatever_the_input_order():
    first = keywords.extract(corpus())
    shuffled = corpus()
    random.Random(7).shuffle(shuffled)
    assert keywords.extract(shuffled) == first


def test_empty_or_tiny_corpora_return_no_keywords_without_failing():
    assert keywords.extract([]) == {}
    assert keywords.extract([("english", "hola"), ("english", "")]) == {
        "english": {"docs": 2, "enough_data": False, "terms": []}
    }
    # Enough documents but only stopwords: nothing to learn, still no error.
    assert keywords.extract([("english", "de la para con")] * 6)["english"]["terms"] == []


def test_the_spanish_stopword_list_ships_with_the_code_normalized():
    words = keywords.spanish_stopwords()
    assert {"para", "como", "tambien", "esta"} <= words
    assert all(word == keywords.normalize(word) for word in words)
