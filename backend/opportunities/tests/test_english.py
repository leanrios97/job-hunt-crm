"""The deterministic English requirement detector: pure, table driven, Spanish and English."""

import pytest

from opportunities import english

REQUIRED_CASES = [
    # Explicit CEFR codes, the highest one attached to English wins.
    ("🌎 Inglés: B2+ conversacional- español", "B2"),
    ("Nivel de inglés intermedio (B1)", "B1"),
    ("Inglés B2", "B2"),
    ("English level: C1", "C1"),
    ("Requisitos: 3 años de Python, inglés B2, conocimientos de SQL", "B2"),
    ("B2 English required", "B2"),
    ("Nivel B2 de inglés", "B2"),
    ("English B1/B2", "B2"),
    ("English: A2", "A2"),
    ("C1 level English", "C1"),
    ("Inglés A1", "A1"),
    ("Alemán B2 e inglés A2", "A2"),
    ("Inglés B2, alemán C1", "B2"),
    ("English C2 and German B1", "C2"),
    # Words.
    ("Inglés avanzado", "C1"),
    ("Advanced English required", "C1"),
    ("Fluent English", "C1"),
    ("Fluent in English", "C1"),
    ("English native speaker", "C1"),
    ("Inglés fluido", "C1"),
    ("Inglés básico", "A2"),
    ("Basic English", "A2"),
    ("Inglés elemental", "A2"),
    ("Inglés intermedio", "B1"),
    ("Intermediate English", "B1"),
    ("Inglés conversacional", "B1"),
    ("Conversational English", "B1"),
    ("Nivel medio de inglés", "B1"),
    ("Inglés intermedio-alto", "B2"),
    ("Upper intermediate English", "B2"),
    ("Español nativo e inglés avanzado", "C1"),
    ("Spanish native, English B2", "B2"),
    ("Excelente nivel de inglés", "C1"),
    # Required without a level.
    ("Se requiere inglés", "unspecified"),
    ("English required", "unspecified"),
    ("Inglés excluyente", "unspecified"),
    ("Must speak English", "unspecified"),
    ("Experiencia con Python, SQL e inglés", "unspecified"),
    ("Inglés y portugués avanzado", "unspecified"),
    # A level that belongs to something else is not English's.
    ("Python avanzado, inglés", "unspecified"),
    ("Experiencia avanzada en SQL. Inglés", "unspecified"),
    ("Alemán avanzado e inglés", "unspecified"),
    # The highest wins across lines.
    ("Inglés\nNivel B2 de inglés\nInglés básico", "B2"),
]

NOT_REQUIRED_CASES = [
    "No requiere inglés",
    "No se requiere inglés",
    "Sin inglés",
    "Sin requisito de inglés",
    "No es necesario inglés",
    "English not required",
    "English is not required",
    "No English required",
    "No English needed",
    "Inglés no excluyente",
    "Inglés no requerido",
    "Inglés deseable",
    "Inglés deseable (B2)",
    "Inglés avanzado deseable",
    "Se valora inglés",
    "Se valora inglés avanzado",
    "Se valora experiencia en AWS e inglés",
    "Conocimientos de inglés valorables",
    "Inglés es un plus",
    "English is a plus",
    "English is a plus (B2)",
    "A plus: English",
    "Nice to have: English",
    "Fluent English is nice to have",
    "English optional",
    "English preferred",
    "Inglés opcional",
    "Inglés será valorado",
    "Deseable inglés",
    "Idealmente inglés B2",
    # Nothing about English.
    "",
    "Buscamos desarrollador Python con 3 años de experiencia",
    "Advanced Python and intermediate SQL required",
    "Nivel avanzado de Django. Alemán B2",
    "Bilingual Spanish and Portuguese",
    "Business to business B2B sales, nivel B2 de excel",
    # Incidental mentions.
    "We are a company in the English Premier League fan market",
    "Academia de inglés busca contador",
    "Our site is available in English and Spanish",
    "English-speaking market, no requirement for candidates",
    "English-speaking market, B2 recommended for visas",
]


@pytest.mark.parametrize("text, expected", REQUIRED_CASES)
def test_detects_the_required_level(text, expected):
    assert english.detect(text) == expected, text


@pytest.mark.parametrize("text", NOT_REQUIRED_CASES)
def test_negations_soft_mentions_and_silence_are_none(text):
    assert english.detect(text) == "none", text


def test_there_are_at_least_forty_phrases():
    assert len(REQUIRED_CASES) + len(NOT_REQUIRED_CASES) >= 40


def test_accents_and_case_do_not_matter():
    assert english.detect("INGLES AVANZADO") == "C1"
    assert english.detect("inglés avanzado") == "C1"


def test_the_highest_level_of_several_texts_wins():
    assert english.detect("Backend Dev", "Inglés B1\nInglés avanzado") == "C1"


def test_none_or_non_text_is_none():
    assert english.detect(None) == "none"
    assert english.detect(None, 5, "") == "none"


def test_a_hard_mention_wins_over_a_soft_one():
    assert english.detect("Inglés B2 requerido. Francés es un plus") == "B2"
    assert english.detect("Inglés es un plus.\nInglés B2 obligatorio") == "B2"


def test_long_input_is_bounded_and_fast():
    text = ("Inglés " * 20000) + "avanzado"
    assert english.detect(text) in english.LEVELS


@pytest.mark.parametrize(
    "required, maximum, policy, expected",
    [
        ("B2", "A2", "allow", True),
        ("B2", "B2", "allow", False),
        ("B1", "B2", "allow", False),
        ("C2", "C1", "allow", True),
        ("A1", "none", "allow", True),
        ("A1", "A1", "allow", False),
        ("none", "none", "reject", False),
        ("none", "A1", "reject", False),
        ("", "none", "reject", False),
        ("unspecified", "any", "reject", False),
        ("unspecified", "A2", "allow", False),
        ("unspecified", "A2", "reject", True),
        ("unspecified", "none", "allow", True),
        ("C2", "any", "allow", False),
        ("B2", "any", "reject", False),
        ("weird", "A2", "reject", False),
        ("B2", "bad", "reject", False),
    ],
)
def test_exceeds(required, maximum, policy, expected):
    assert english.exceeds(required, maximum, policy) is expected


def test_strictest_keeps_the_most_informative_level():
    assert english.strictest("none", "unspecified") == "unspecified"
    assert english.strictest("unspecified", "B1") == "B1"
    assert english.strictest("C1", "B2") == "C1"
    assert english.strictest("", "A2") == "A2"
    assert english.strictest("none", "bogus") == "none"



# --- Detector false-reject guards (the user accepts up to A2: a wrong B1+ loses the job) ---------

# A negation after or around the level cancels the requirement.
NEGATION_CASES = [
    "Inglés intermedio no excluyente",
    "Inglés intermedio (no excluyente)",
    "Nivel de inglés: intermedio (no excluyente)",
    "Inglés B2 no excluyente",
    "Inglés (B2) no excluyente",
    "Inglés: B2 - no excluyente",
    "English B2 (not required)",
    "English B2 not required",
    "Inglés avanzado no es requisito",
    "Inglés avanzado no excluyente",
    "Inglés – no excluyente",
    "Inglés / no excluyente",
    "Inglés no es un requisito excluyente",
    "No excluyente: inglés B2",
    "No es necesario nivel avanzado de inglés",
    "No se requiere un nivel avanzado de inglés",
    "No es necesario tener un nivel avanzado de inglés",
    "No se necesita nivel avanzado de inglés",
    "No se exige nivel avanzado de inglés",
    "No se requiere nivel de inglés",
    "You don't need English",
    "English won't be required",
    "Not required: English",
    "English is nice but not necessary",
    "inglés NO es requisito",
    "no necesitás inglés",
    "no hace falta inglés",
    "sin requerimiento de inglés",
]

SOFT_CUE_CASES = [
    "Inglés preferentemente B2",
    "Se valora inglés",
    "Bilingual is a plus. Inglés es un plus",
]

INCIDENTAL_CASES = [
    "Clases de inglés",
    "English lessons",
    "Aprende inglés con nosotros",
    "Inglés pagado por la empresa",
    "Job posting is in English",
    "English-speaking company",
    "English Teacher Inc",
    "Englishtown",
    "even if you don't speak English",
    "Equipo bilingüe",
    "Somos una empresa bilingüe",
    "bilingual team",
    "bilingual",
    "Profesional bilingüe",
    "nivel B2 de alemán",
]

# phrase -> level
LEVEL_CASES = [
    # A level word of another skill never attaches to English.
    ("Excel avanzado y inglés básico", "A2"),
    ("Excel avanzado e inglés", "unspecified"),
    ("Python avanzado e inglés", "unspecified"),
    ("Linux intermedio y inglés básico", "A2"),
    ("Excel avanzado, inglés intermedio", "B1"),
    # Reading-only English is at most A2.
    ("documentación en inglés", "A2"),
    ("inglés técnico de lectura", "A2"),
    ("English documentation", "A2"),
    # Bilingual needs a requirement cue to count, and then no level is known.
    ("Se requiere bilingüe", "unspecified"),
    ("Perfil: bilingual", "unspecified"),
    ("Requisitos:\nBilingüe", "unspecified"),
    # Cheap false-accept fixes.
    ("Inglés al menos B2", "B2"),
    ("Medio-alto de inglés", "B2"),
    ("Inglés, B2", "B2"),
    ("Inglés\nB2", "B2"),
    ("Bonus anual, inglés avanzado", "C1"),
    # Keep correct.
    ("Inglés y francés B2", "unspecified"),
    ("Inglés B2-C1", "C1"),
    ("Inglés C1 o superior", "C1"),
    ("Inglés: B1/B2", "B2"),
    ("Inglés B2, alemán C1", "B2"),
]


@pytest.mark.parametrize("text", [*NEGATION_CASES, *SOFT_CUE_CASES, *INCIDENTAL_CASES])
def test_negated_soft_and_incidental_mentions_are_none(text):
    assert english.detect(text) == "none", text


@pytest.mark.parametrize("text, expected", LEVEL_CASES)
def test_level_attachment_cases(text, expected):
    assert english.detect(text) == expected, text


def test_there_are_still_at_least_forty_phrases_in_total():
    total = len(REQUIRED_CASES) + len(NOT_REQUIRED_CASES) + len(NEGATION_CASES) + len(LEVEL_CASES)
    assert total >= 40


def test_a_huge_adversarial_text_stays_fast():
    import time

    text = ("Excel avanzado, inglés B2 y alemán C1 no excluyente (inglés) " * 600)[:30000]
    started = time.monotonic()
    assert english.detect(text) in english.LEVELS
    assert english.detect("inglés " * 5000 + "a2 " * 5000) in english.LEVELS
    assert time.monotonic() - started < 8


def test_detect_detail_reports_an_explicit_negation():
    assert english.detect_detail("Inglés B2 no excluyente") == ("none", True)
    assert english.detect_detail("Se valora inglés") == ("none", True)
    assert english.detect_detail("Inglés B2") == ("B2", False)
    assert english.detect_detail("Clases de inglés") == ("none", False)
    assert english.detect_detail("Backend dev") == ("none", False)


# --- Evidence: the original text of the clause that made the level (rules show it to the user) ----


def test_explain_returns_the_original_clause_of_the_winning_mention():
    text = "Buscamos dev.\nRequisitos:\n- Inglés avanzado (C1)\n- Docker"
    assert english.explain(text) == ("C1", False, "Inglés avanzado (C1)")
    assert english.explain("Python. Debes tener Inglés B2; Docker")[2] == "Debes tener Inglés B2"
    assert english.explain("🌎 Inglés: B2+ conversacional ➡️ remoto")[2].endswith("B2+ conversacional ➡️ remoto")


def test_explain_reads_the_text_that_produced_the_level_and_is_empty_without_one():
    assert english.explain("Backend Dev", "Inglés B1\nInglés avanzado") == ("C1", False, "Inglés avanzado")
    assert english.explain("Backend dev") == ("none", False, "")
    assert english.explain("Inglés es un plus") == ("none", True, "")
    assert english.explain(None, 5) == ("none", False, "")


def test_explain_keeps_a_level_on_the_line_below_and_trims_a_long_clause():
    assert english.explain("Inglés:\nB2")[2] == "Inglés:\nB2".replace("\n", " ")
    long_line = "inglés avanzado " + "palabra " * 100
    excerpt = english.explain(long_line)[2]
    assert len(excerpt) <= english.EVIDENCE_CHARS and excerpt.startswith("inglés avanzado")


def test_explain_agrees_with_detect_detail_and_survives_odd_characters():
    for text in ("Straße… ﬁnal Inglés B2 ½", "Inglés\u200bB2\ufe0f", "İnglés ß B2", "ＩＮＧＬÉＳ　Ｂ２"):
        level, negated, excerpt = english.explain(text)
        assert (level, negated) == english.detect_detail(text)
        assert len(excerpt) <= english.EVIDENCE_CHARS
