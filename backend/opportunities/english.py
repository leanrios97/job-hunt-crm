"""Deterministic detector of the English level a posting REQUIRES (Spanish and English text).

Pure: no database, no network, no model. `detect` returns one of LEVELS:

    none         no English requirement found (including "no requiere inglés" and "inglés es un plus")
    unspecified  English is required but no level is stated
    A1..C2       the CEFR level the posting asks for (the highest one attached to English)

The heuristic is conservative on purpose: the user accepts up to A2, a detected level of B1 or more
rejects the posting and a rejected job is LOST, so a false reject is the worst failure and a false
accept only costs a click. WHEN TWO READINGS ARE POSSIBLE THE ONE THAT DOES NOT REJECT WINS.

DESIGN (each step is a function below; the regression corpus is tests/test_english_corpus.py)

1. Normalization (_prepare): lowercase without accents; markdown emphasis (* _ ~ `), arrows (➜ →
   ▶), "=" and ">" become plain separators; "[B2]" is "(B2)"; typographic quotes and en/em dashes
   are ASCII. So "**Inglés:** B2", "Inglés [B2]", "Inglés ~ B2" and "INGLÉS B2" read the same.
2. Blocks (_clauses): the text is cut at line breaks, ";", "|", bullets and a full stop followed by
   a space (commas, brackets and dashes never cut). Blocks are grouped in paragraphs (blank-line
   separated); a block longer than _MAX_CLAUSE_CHARS is cut, which keeps the work linear.
3. Mentions of English ("inglés", "English") and of other languages are located; levels (a CEFR
   code or a word: básico, intermedio, avanzado...) are located too.
4. SOFTNESS IS BLOCK LEVEL. A mention of English is NOT a requirement (nor are the levels attached
   to it) when
     a. a cue of _SOFT_GROUPS (see the table) appears ANYWHERE in its block, before or after it,
        with any adjectives between ("Advanced English would be a big plus", "Inglés avanzado es
        altamente valorado", "Inglés B2, deseable"), unless a STRONG cue (_STRONG: excluyente,
        obligatorio, imprescindible, indispensable, mandatory, required, must, "se requiere"...,
        never one that is itself negated: "no excluyente") is NEARER to that mention than the
        nearest soft cue ("Inglés B2 excluyente, Docker deseable" stays a requirement);
     b. the block that FOLLOWS is a short modifier (_is_modifier): a parenthetical that begins with a
        cue ("(no excluyente)", "[deseable]") or at most _MODIFIER_WORDS words made only of cues
        and filler ("; no excluyente", ". No excluyente.", "\\nDeseable", "| no excluyente",
        "- preferred"); it applies to the LAST English mention of the block before;
     c. the block sits under a cue HEADER of its paragraph ("Deseable:", "Nice to have:") and no
        other header came in between;
     d. one of the narrow patterns (_SOFT_BEFORE, _NEG_BEFORE...) matches: they predate the block
        rule and are kept as they are.
5. Incidental mentions are never requirements: _INCIDENTAL covers "English Premier League",
   "available in English", the company's own benefits ("Capacitación en inglés avanzado", "Convenio
   con academias de inglés", "Bono por inglés", "clases ... con profesor nativo") and descriptions
   ("Our customers are native English speakers"). Reading-only English ("documentación en inglés")
   counts as A2 at most.
6. LEVEL OWNERSHIP: a level attaches to the closest language only when nothing but filler words
   (_FILLER) sits between them. A level word that follows another skill is that skill's
   ("Excel avanzado y inglés"); when "nivel" comes first the word BEFORE it decides ("Excel nivel
   avanzado e inglés básico" -> A2). A CEFR code after licencia/categoría/carnet is a licence, and
   "medio" in "medio ambiente / medio tiempo / a medio plazo" is not a level.
7. COORDINATED LEVELS take the LOWEST ("básico o intermedio", "básico/intermedio", "básico y
   conversacional"). Exception, kept because tests/test_english.py demands it: CEFR codes joined
   only by "/" or "-" ("B1/B2", "B2-C1", "A2/B1") take the highest.
8. The highest level found wins; English mentioned with no level is "unspecified". "Bilingual" with
   no language named is "unspecified" only when a requirement cue is near; otherwise none.

SOFT / NEGATION LEXICON (_SOFT_GROUPS, ES + EN; matched with word boundaries on plain text)

    group        examples
    desirable    deseable(s), se desea, desirable, desired
    plus         plus, gran plus, big plus, a plus (adjectives in between do not matter)
    valued       se valora, valoramos, valorado, altamente valorado, se tendrá en cuenta, appreciated
    ideal        idealmente, lo ideal, sería ideal, ideally (not "candidato ideal")
    preferred    preferible, preferimos, preferred, preferably, mejor si, "..., mejor"
    nice         nice to have, opcional, optional, ventaja, advantage, an asset, helpful, would be
                 great, valor agregado, diferencial, suma, bienvenido
    negation     not required / no excluyente / no es requisito / no hace falta / sin necesidad de /
                 no es necesario / not mandatory / won't be needed / no pedimos ...

WHERE TO ADD A PHRASE (and add it to the matching list of tests/test_english_corpus.py first, run it
RED, then implement)

    a soft cue ("se valora", "nice to have")         -> _SOFT_GROUPS (soft_lexicon / trailing_cue)
    a negation ("no hace falta")                      -> _SOFT_GROUPS["negation"] / _REQ_ANY
    a strong word that restores a requirement         -> _STRONG
    a cue header ("Deseable:")                        -> _HEADER_FILLER if it needs a filler word
    a benefit or description ("Bono por inglés")      -> _BENEFIT_NOUNS / _INCIDENTAL (benefits / incidental)
    reading-only English                              -> _READ_WORDS (reading_only)
    a new level word ("elemental")                    -> _LEVEL (core / coordinated_levels)
    a word allowed between English and its level      -> _FILLER (core / markup)
    a punctuation or emphasis character               -> _TYPOGRAPHY (markup)
    a level that belongs to something else            -> _LICENCE / _follows_another_skill (licence / skill_ownership)
"""

import re
import unicodedata
from bisect import bisect_left, bisect_right

LEVELS = ["none", "unspecified", "A1", "A2", "B1", "B2", "C1", "C2"]
CEFR = LEVELS[2:]
# What the preferences accept as the maximum accepted level.
MAX_LEVELS = ["any", "none", *CEFR]
UNSPECIFIED_POLICIES = ["allow", "reject"]
# Longest text read per input: a post is at most 20000 characters, a job description is shorter.
MAX_CHARS = 30000
# A clause longer than this is cut at a space, so the level x mention work never grows quadratically.
_MAX_CLAUSE_CHARS = 1000
# Between a language and its level at most this many characters and words (filler only).
_MAX_GAP_CHARS = 60
_MAX_GAP_WORDS = 4
# How many words a negation or a soft cue may be away from English, before and after it.
_NEG_WINDOW_WORDS = 8
_SOFT_BEFORE_WORDS = 6
_SOFT_AFTER_WORDS = 2
_NEG_AFTER_WORDS = 4
_READ_WINDOW_WORDS = 3
# A "bilingual" clause counts when a requirement cue is in it or in one of the previous clauses.
_CUE_CONTEXT_CLAUSES = 3
# A line that only holds a level ("B2") belongs to the English line above it when it is this short.
_LEVEL_LINE_CHARS = 20
# The evidence of a decision (the original clause) is at most this long: it is stored on the row.
EVIDENCE_CHARS = 240
# A block that follows English is a softening modifier when it has at most this many words.
_MODIFIER_WORDS = 4
# A cue header ("Deseable:") softens at most this many following blocks of its paragraph.
_HEADER_CLAUSES = 12
# A last English mention is softened by a following modifier when at most this many words follow it.
_TAIL_WORDS = 6

_SEGMENT = re.compile(r"[\n\r;|•·●▪►✔✅]+|[.!?](?=\s|$)")
_PARAGRAPH = re.compile(r"(?:\r?\n|\r)[ \t]*(?:\r?\n|\r)\s*")
_EN = re.compile(r"\b(?:ingles|english)\b")
_OTHER = re.compile(
    r"\b(?:espanol|spanish|castellano|portugues|portuguese|frances|french|aleman|german|italiano|italian|"
    r"chino|chinese|mandarin|japones|japanese|catalan|ruso|russian|arabe|arabic|holandes|dutch|euskera|"
    r"hindi|coreano|korean|polaco|polish)\b"
)
_LEVEL = re.compile(
    r"(?P<B2>intermedio[\s-]+(?:alto|avanzado)|upper[\s-]*intermediate|(?:intermediate|intermedio)[\s-]+(?:high|plus)"
    r"|high[\s-]+intermediate|medio[\s-]+(?:alto|avanzado))"
    r"|(?P<cefr>(?<![\w])[abc][12](?![\w]))"
    r"|(?P<C1>\b(?:avanzad[oa]s?|advanced|fluid[oa]s?|fluidamente|fluent|fluently|bilingues?|bilingual|nativ[oa]s?|"
    r"native|excelentes?|excellent|proficient)\b)"
    # "medio" is a level, but not in "medio ambiente", "medio tiempo", "a medio plazo", "medios de ...".
    r"|(?P<B1>\b(?:intermedi[oa]s?|intermediate|conversacional(?:es)?|conversational"
    r"|medio(?!\s+(?:ambiente|tiempo|plazo|dia|oriente|turno|jornada|ambient)))\b)"
    r"|(?P<A2>\b(?:basic[oa]s?|basic|elemental(?:es)?|elementary)\b)"
    r"|(?P<A1>\b(?:principiantes?|beginner)\b)"
)
_CEFR_TOKEN = re.compile(r"[abc][12]")
# A CEFR-looking code that follows one of these is a licence category, not a language level.
_LICENCE = re.compile(r"(?:licen[cs]\w*|categori\w*|category|carnet|permiso|conduc\w+|driving|driver\w*)(?:\s+[a-z]+){0,3}\s*$")
_BILINGUAL = re.compile(r"\b(?:bilingue|bilingual)\b")
# What makes a clause a statement of requirements (for a "bilingual" with no language named).
_REQUIREMENT_CUE = re.compile(
    r"\b(?:se\s+requiere|requerimos|requisitos?|buscamos|perfil|profile|must|required|requirements?|requerid[oa]|"
    r"necesit\w+|indispensable|obligatori\w+|excluyente|we\s+need|looking\s+for|imprescindible)\b"
)

# Words that may sit between a language and its level ("nivel de inglés", "fluent in English").
_FILLER = frozenset(
    "de del en in of nivel level un una a an el la y and e o or u to es is are ser with con muy very bien good buen "
    "buena higher superior mayor above minimum minimo min skills skill proficiency tecnico technical hablado escrito "
    "oral written spoken speaking communication comunicacion conocimiento conocimientos knowledge fluency fluidez "
    "habla speak speaker al menos least at partir verbal writing conversacion conversation "
    "required requerido requerida obligatorio obligatoria excluyente mandatory necesario necesaria needed".split()
)
# Words that may stand right before a level that still describes English ("se requiere avanzado").
_LEAD = frozenset(
    "requiere requerido requerida necesario necesaria need needed required requires must minimo minimum tener have "
    "contar dominio manejo excelente nivel level".split()
) | _FILLER
# Words skipped when looking for the skill a level belongs to: "Excel NIVEL avanzado" -> look at "excel".
_NIVEL_WORDS = frozenset("nivel level de del en in of a".split())
_GAP_CHARS = re.compile(r"[\sa-z0-9:()\-+/&]*")

# --- Normalization -------------------------------------------------------------------------------
_TYPOGRAPHY = str.maketrans(
    {
        "’": "'", "‘": "'", "–": "-", "—": "-", "―": "-",
        "[": "(", "]": ")", "{": "(", "}": ")",
        "*": " ", "_": " ", "~": " ", "`": " ",
        "➜": ":", "➔": ":", "➝": ":", "➞": ":", "➡": ":", "→": ":", "⇒": ":", "▶": ":", "▸": ":", "❯": ":",
        "»": ":", "›": ":", "=": ":", ">": ":",
        "️": " ", "‍": " ", "​": " ",
    }
)

# --- Narrow cue patterns (the original window rules; the block rules below complete them) --------
_HARD = r"(?!requier|requerid|necesari|necesit|obligator|excluy|indispens|imprescind|must|mandatory|need)"
_SEP = r"[\s:,()\-]+"
# A word that ends the reach of a negation ("no X pero inglés B2 sí").
_NOT_STOP = r"(?!pero\b|but\b|aunque\b|sino\b|however\b|although\b|mientras\b|while\b|ademas\b)"
_CUES = (
    r"se\s+valor(?:a|an|ara|aran)|valoramos|valorad[oa]s?|valorables?|deseables?|deseamos|se\s+desea|deseado|plus|"
    r"nice\s+to\s+have|opcional|optional|preferred|preferably|preferible|preferiblemente|preferentemente|idealmente|"
    r"appreciated|desired|desirable|beneficial|ventaja|diferencial|bienvenid[oa]s?|a\s+plus"
)
_EN_WORD = r"\b(?:ingles|english)\b"
# A cue, then up to six words (never one that says "required"), then English: "se valora experiencia en AWS e inglés".
_SOFT_BEFORE = re.compile(
    rf"\b(?:{_CUES})\b(?:{_SEP}{_HARD}[a-z0-9+&]+){{0,{_SOFT_BEFORE_WORDS}}}{_SEP}{_EN_WORD}"
)
# "Bonus: English" (a bonus as a noun, "bonus anual, inglés", is not a cue): no comma may come between.
_BONUS_BEFORE = re.compile(rf"\bbonus\b[\s:()\-]+(?:[a-z]+[\s:()\-]+)?{_EN_WORD}")
# English, up to two words, then a cue: "inglés avanzado deseable", "English is a plus", "English bonus".
_SOFT_AFTER = re.compile(
    rf"{_EN_WORD}(?:[\s:()\-]+{_HARD}[a-z0-9+]+){{0,{_SOFT_AFTER_WORDS}}}[\s:()\-]*"
    rf"(?:(?:is|es|sera|seria|would\s+be|will\s+be|are|being)\s+)?"
    rf"(?:(?:un|una|a|an|muy|very|bien|considered|considerado|also|tambien)\s+)*"
    rf"(?:{_CUES}|bonus|valued|se\s+valora)\b"
)
# The thing that is "not required": "no excluyente", "not mandatory", "no es un requisito", "won't be required".
_REQ_WORD = (
    r"(?:required|requerid[oa]|necessary|necesari[oa]|needed|mandatory|obligatori[oa]|excluyente|indispensable|"
    r"requisito|requirement|requerimiento|essential|esencial|imprescindible|must)"
)
_NEG_PHRASE = (
    r"(?:(?:is|are|will|would|es|sera|seria)\s+)?(?:not|no|isn't|won't|aren't|wouldn't)\s+"
    rf"(?:(?:be|is|es|a|an|un|una|se)\s+)*{_REQ_WORD}"
)
# A negation, up to eight words, then English: "no se requiere un nivel avanzado de inglés",
# "You don't need English", "No excluyente: inglés B2", "Not required: English".
_NEG_BEFORE = re.compile(
    rf"\b(?:(?:no|sin|ni|not|without|don't|doesn't|won't|never)\s+(?:{_NOT_STOP}[a-z']+\s+){{0,{_NEG_WINDOW_WORDS}}}"
    rf"|{_NEG_PHRASE}[\s:,()\-/]*(?:{_NOT_STOP}[a-z0-9]+[\s:()\-/]+){{0,3}}){_EN_WORD}"
)
# English, then (a level, parentheses, dashes...) then a negation: "Inglés B2 (not required)",
# "Inglés – no excluyente", "Inglés avanzado no es requisito". No comma: a comma starts another item.
_NEG_AFTER = re.compile(
    rf"{_EN_WORD}(?:[\s:()\-/]+{_HARD}[a-z0-9+']+){{0,{_NEG_AFTER_WORDS}}}[\s:()\-/]*{_NEG_PHRASE}\b"
)

# --- Block level softness: the cue lexicon -------------------------------------------------------
# What a negation negates: the requirement words ("no se REQUIERE", "no es EXCLUYENTE", "sin NECESIDAD de").
_REQ_ANY = (
    r"requier\w*|requerim\w*|requerid\w*|requisit\w*|requirement\w*|required|requires?|necesari\w*|necesit\w*|"
    r"necesidad|hace\s+falta|exig\w*|pide\w*|pedimos|piden|solicit\w*|excluyente\w*|obligatori\w*|"
    r"indispensable\w*|imprescindible\w*|esencial\w*|essential|mandatory|necessary|needed|need|must|limitante\w*"
)
_NEGATORS = r"(?:no|not|sin|without|ni|never|nunca|\w+n't)"
# Documented group by group in the module header. Order does not matter: the alternatives are
# joined and matched with word boundaries.
_SOFT_GROUPS = {
    "desirable": r"deseables?|deseado|deseada|deseamos|se\s+desea|desirable|desired",
    "plus": r"plus",
    "valued": (
        r"se\s+valor\w*|valoramos|valorad[oa]s?|valorables?|appreciated|valued|"
        r"(?:se|les?)\s+tendr\w+\s+en\s+cuenta|tendremos\s+en\s+cuenta"
    ),
    "ideal": r"idealmente|ideally|lo\s+ideal|seria\s+ideal|(?<!candidato )(?<!candidata )(?<!perfil )(?<!candidate )ideal",
    "preferred": (
        r"preferibles?|preferiblemente|preferentemente|preferimos|preferido|prefer|preferred|preferably|"
        r"mejor\s+si|better\s+if|(?<=, )mejor$"
    ),
    "nice": (
        r"nice[\s-]+to[\s-]+haves?|opcional(?:es)?|optional|ventaja\w*|advantage|an?\s+asset|helpful|beneficial|"
        r"(?:is|would\s+be|will\s+be|be)\s+great|valor\s+(?:agregado|anadido)|diferencial|suma|bienvenid[oa]s?"
    ),
    "negation": rf"{_NEGATORS}\s+(?:[a-z']+\s+){{0,3}}?(?:{_REQ_ANY})",
}
_SOFT = re.compile(r"\b(?:" + "|".join(_SOFT_GROUPS.values()) + r")\b")
# A cue that RESTORES the requirement when it is nearer to English than any soft cue.
_STRONG = re.compile(
    r"\b(?:excluyentes?|obligatori[oa]s?|imprescindibles?|indispensables?|mandatory|required|requerid[oa]s?|must|"
    r"se\s+requiere|requerimos|es\s+requisito|requisito\s+excluyente|essential|esencial)\b"
)
# A strong word is void when a negator sits in the few words before it ("no es excluyente").
_NEGATED_BEFORE = re.compile(rf"\b{_NEGATORS}\b(?:\s+[a-z']+){{0,4}}\s*$")
_WORD = re.compile(r"\w+")
# A cue header: "Deseable:", "Nice to have skills:" (cues plus these filler words, then a colon).
_HEADER_FILLER = frozenset(
    "es is are un una a an muy very ser sera seria will would be also tambien gran big de el la lo que y and "
    "requisitos requisito requirements qualifications skills conocimientos habilidades experiencia experience "
    "extras bonus puntos points items aspectos tecnologias technologies knowledge idiomas languages "
    "para for the".split()
)
# A modifier that follows English ("; no excluyente", "\nDeseable"): cues plus these words only.
_MODIFIER_FILLER = frozenset(
    "es is are un una a an muy very ser sera seria will would be also tambien gran big definite real really "
    "altamente highly de el la lo que y and but pero siempre quite significant great huge".split()
)

# --- Incidental mentions -------------------------------------------------------------------------
# Things the company OFFERS or pays: "Capacitación en inglés", "Convenio con academias de inglés".
_BENEFIT_NOUNS = (
    r"capacitacion(?:es)?|formacion(?:es)?|convenios?|bonos?|bonificacion(?:es)?|programas?|charlas?|talleres|taller|"
    r"clases?|cursos?|academias?|reintegros?|descuentos?|becas?|subsidios?|training|courses?|classes|lessons|"
    r"workshops?|programs?|programmes?|stipend|reimbursement|discounts?|allowance|tuition|sessions?|coaching"
)
_INCIDENTAL = [
    re.compile(
        r"\benglish[\s-]*speaking\s+(?:market|markets|countr\w+|clients?|customers?|world|compan\w+|environment|"
        r"teams?|users?|audience|regions?|communit\w+)"
    ),
    re.compile(
        r"\benglish\s+(?:language\s+)?(?:school|institute|academy|teacher|teaching|premier|breakfast|literature|"
        r"channel|version|translation|lessons?|classes|class|courses?|training|tutor\w*)"
    ),
    re.compile(
        r"\b(?:academias?|escuelas?|institutos?|profesor|profesora|clases|curso|cursos|docente|teacher|tutor|lessons?|"
        r"aprende|aprender|aprendas|mejora|mejorar|learn|improve|study|estudia|estudiar)\s+(?:tu\s+|your\s+)?"
        r"(?:de\s+)?(?:ingles|english)\b"
    ),
    re.compile(
        r"\b(?:disponible|available|translated|traducid[oa]|traduccion|version|versiones)\s+(?:\w+\s+)?"
        r"(?:en|in|to|al|into)\s+(?:ingles|english)\b"
    ),
    # A benefit the company pays for: "inglés pagado por la empresa", "paid English classes".
    re.compile(
        r"\bingles\s+(?:pagado|pagada|financiado|financiada|subsidiado|subsidiada|gratis|gratuito|sin\s+costo)\b"
        r"|\b(?:paid|sponsored|subsidized|free|pagados?|pagadas?)\s+(?:english|ingles)\b"
        r"|\b(?:english|ingles)\s+(?:is\s+)?(?:paid|sponsored|covered|subsidized)\b"
    ),
    # A statement about the language of the posting itself.
    re.compile(
        r"\b(?:is|esta|estan|are|written|escrit[oa]s?|redactad[oa]s?)\s+(?:written\s+|escrit[oa]s?\s+)?"
        r"(?:in|en)\s+(?:ingles|english)\b"
    ),
    # Benefits and training the company offers: "Capacitación en inglés avanzado", "Bono por inglés".
    re.compile(
        rf"\b(?:{_BENEFIT_NOUNS})\b(?:\s+[a-z]+){{0,3}}?\s+(?:de|del|en|por|para|of|in|for|con|with|to)\s+"
        r"(?:ingles|english)\b"
    ),
    # "Inglés avanzado con profesor nativo (sin costo)": lessons the company gives.
    re.compile(r"\bingles(?:\s+[a-z]+){0,3}?\s+con\s+(?:profesor\w*|docente\w*|teacher\w*|tutor\w*|clases)\b"),
    # Who the company serves or employs, not what it asks: "Our customers are native English speakers".
    re.compile(
        r"\b(?:are|is|es|son|of|by|including|made\s+up\s+of|composed\s+of|comprised\s+of|consists\s+of|"
        r"integrado\s+por|formado\s+por|compuesto\s+por)\s+(?:mostly\s+|mainly\s+|all\s+|todos\s+)?"
        r"native\s+english\s+speakers?\b"
    ),
]
# English that is only read (documentation, papers): A2 at most.
_READ_WORDS = (
    r"(?:documentaci\w+|documentation|docs?|manual\w*|lectura|leer|reading|read|papers?|articulos?|articles?|"
    r"bibliograf\w+|literatura|literature|lectora|lecto\w*)"
)
_READING = re.compile(
    rf"\b{_READ_WORDS}\b(?:[\s:()\-/]+[a-z']+){{0,{_READ_WINDOW_WORDS}}}[\s:()\-/]+{_EN_WORD}"
    rf"|{_EN_WORD}(?:[\s:()\-/]+[a-z']+){{0,{_READ_WINDOW_WORDS}}}[\s:()\-/]+\b{_READ_WORDS}\b"
)
_CUE_ANY = re.compile(rf"\b(?:{_CUES})\b|\b(?:no|sin|not|without)\b")
_LEVEL_AT_START = re.compile(r"[abc][12](?![\w])")
# What may join two levels of the same language: "básico o intermedio", "básico/intermedio".
_CONNECTOR = re.compile(r"[\s/,\-]*(?:(?:o|or|y|and|e|u|a|to)\s+)?[\s/,\-]*")


def _level_of(match):
    return match.group().upper() if match.lastgroup == "cefr" else match.lastgroup


def _gap_ok(segment, start, end, level_spans):
    """Whether only filler (and other level tokens) sit between two tokens."""
    if end - start > _MAX_GAP_CHARS:
        return False
    pieces, cursor = [], start
    lo = bisect_left(level_spans, (start, -1))
    for s, e in level_spans[lo:]:
        if s >= end:
            break
        if e <= end:
            pieces.append(segment[cursor:s])
            cursor = e
    pieces.append(segment[cursor:end])
    text = " ".join(pieces)
    if not _GAP_CHARS.fullmatch(text):
        return False
    words = re.sub(r"[:()\-+/&]", " ", text).split()
    return len(words) <= _MAX_GAP_WORDS and all(w in _FILLER for w in words)


def _after_comma_ok(segment, start, end):
    """"Inglés, B2": only a comma between a language and the CEFR code that follows it."""
    return segment[start:end].strip() == ","


def _follows_another_skill(segment, start):
    """Whether the skill word before the level at `start` is a content word ("Excel avanzado"): then
    the level describes that skill, not the English that comes after it. "nivel", "de", "en"... are
    skipped: in "Excel nivel avanzado e inglés" the word that counts is "Excel"."""
    prefix = segment[max(0, start - 80):start]
    while True:
        before = re.search(r"([a-z0-9+#.']+)[\s:()\-+/&]*$", prefix)
        if before is None:
            return False
        word = before.group(1)
        if word in _NIVEL_WORDS:
            prefix = prefix[:before.start()]
            continue
        return word not in _LEAD


def _spans(patterns, segment):
    spans = []
    for pattern in patterns:
        spans.extend(m.span() for m in pattern.finditer(segment))
    return spans


def _covered(english, spans):
    """The indexes of the `english` spans (sorted, disjoint) that lie inside any of `spans`."""
    starts = [s for s, _ in english]
    hit = set()
    for a, b in spans:
        for index in range(bisect_left(starts, a), len(english)):
            if english[index][0] >= b:
                break
            if english[index][1] <= b:
                hit.add(index)
    return hit


def _distance(sorted_positions, low, high):
    """Words between the interval [low, high] and the nearest of `sorted_positions` (inf if none)."""
    if not sorted_positions:
        return float("inf")
    i = bisect_left(sorted_positions, low)
    best = float("inf")
    if i > 0:
        best = low - sorted_positions[i - 1]
    if i < len(sorted_positions):
        after = sorted_positions[i]
        best = min(best, 0 if after <= high else after - high)
    return best


def _block_soft(segment, english, soft_all, soft_last):
    """Indexes of the `english` mentions of a block softened by the block rules (4a-4c of the header)."""
    strong = [m for m in _STRONG.finditer(segment) if not _NEGATED_BEFORE.search(_clause_prefix(segment, m.start()))]
    hit = set()
    if soft_all and not strong:
        hit.update(range(len(english)))
    soft = list(_SOFT.finditer(segment))
    if soft:
        starts = [m.start() for m in _WORD.finditer(segment)]

        def at(offset):
            return bisect_right(starts, offset) - 1

        soft_at = sorted({p for m in soft for p in (at(m.start()), at(m.end() - 1))})
        strong_at = sorted({p for m in strong for p in (at(m.start()), at(m.end() - 1))})
        for index, (a, b) in enumerate(english):
            low, high = at(a), at(b - 1)
            if _distance(soft_at, low, high) <= _distance(strong_at, low, high):
                hit.add(index)
    if soft_last and english:
        last = len(english) - 1
        tail = segment[english[last][1]:]
        if len(tail.split()) <= _TAIL_WORDS and not _STRONG.search(tail):
            hit.add(last)
    return hit


def _clause_prefix(segment, end):
    """The text before `end` back to the last comma, colon or parenthesis."""
    prefix = segment[max(0, end - 60):end]
    return re.split(r"[,:()]", prefix)[-1]


def _is_modifier(clause):
    """Whether a block is a short softening modifier ("(no excluyente)", "Deseable", "- preferred")."""
    text = clause.strip(" -:,.")
    if not text or (clause.endswith(":") and not clause.startswith("(")):
        return False
    if clause.startswith("("):
        return len(text.split()) <= 2 * _MODIFIER_WORDS and _SOFT.match(text.strip("() ")) is not None
    if len(text.split()) > _MODIFIER_WORDS or ":" in text:
        return False
    rest = _SOFT.sub(" ", text)
    return rest != text and all(word in _MODIFIER_FILLER for word in rest.split())


def _is_cue_header(clause):
    """Whether a block is a header that makes the list below it soft ("Deseable:", "Nice to have:")."""
    text = clause[:-1].strip()
    if not clause.endswith(":") or not text or len(text.split()) > _MODIFIER_WORDS + 1:
        return False
    rest = _SOFT.sub(" ", text)
    return rest != text and all(word in _HEADER_FILLER for word in rest.split())


def _floor(segment, group):
    """One level for levels of the same language that are joined: the LOWEST, except CEFR codes joined
    only by "/" or "-" ("B1/B2", "B2-C1"), which keep the highest."""
    levels = [level for _, level in group]
    if len(group) == 1:
        return levels[0]
    codes = all(_CEFR_TOKEN.fullmatch(segment[s:e]) for (s, e), _ in group)
    gaps = [segment[group[i][0][1]:group[i + 1][0][0]] for i in range(len(group) - 1)]
    pick = max if codes and not any(re.search(r"[a-z]", gap) for gap in gaps) else min
    return pick(levels, key=LEVELS.index)


def _coordinated(segment, items):
    """The levels left once the joined ones ("básico o intermedio") are reduced to one."""
    items = sorted(items)
    groups = [[items[0]]]
    for before, current in zip(items, items[1:]):
        if _CONNECTOR.fullmatch(segment[before[0][1]:current[0][0]]):
            groups[-1].append(current)
        else:
            groups.append([current])
    return [_floor(segment, group) for group in groups]


def _segment_detail(segment, context_cue=False, soft_all=False, next_clause=""):
    """(English level one clause asks for, whether a negation or soft cue dropped a mention)."""
    english = [m.span() for m in _EN.finditer(segment)]
    others = [m.span() for m in _OTHER.finditer(segment)]
    levels = [(m.span(), _level_of(m)) for m in _LEVEL.finditer(segment)]
    if not english:
        # "bilingual" alone: English is implied, but only a statement of requirements makes it one.
        if (
            levels and not others and _BILINGUAL.search(segment)
            and not _CUE_ANY.search(segment) and not _SOFT.search(segment)
        ):
            return ("unspecified" if context_cue or _REQUIREMENT_CUE.search(segment) else "none"), False
        return "none", False
    negated = _covered(english, _spans((_SOFT_BEFORE, _BONUS_BEFORE, _SOFT_AFTER, _NEG_BEFORE, _NEG_AFTER), segment))
    negated |= _block_soft(segment, english, soft_all, bool(next_clause) and _is_modifier(next_clause))
    incidental = _covered(english, _spans(_INCIDENTAL, segment))
    live = [i for i in range(len(english)) if i not in negated and i not in incidental]
    if not live:
        return "none", bool(negated)
    levels = [
        (span, level) for span, level in levels
        if not (_CEFR_TOKEN.fullmatch(segment[span[0]:span[1]]) and _LICENCE.search(segment[max(0, span[0] - 40):span[0]]))
    ]
    reading = _covered(english, _spans([_READING], segment))
    level_spans = sorted(span for span, _ in levels)
    mentions = sorted([*((s, i) for i, s in enumerate(english)), *((s, -1) for s in others)])
    starts = [m[0][0] for m in mentions]
    ends = [m[0][1] for m in mentions]
    owned = {}
    for span, level in levels:
        owner = None
        previous = bisect_right(ends, span[0]) - 1
        following = bisect_left(starts, span[1])
        if previous >= 0 and (
            _gap_ok(segment, ends[previous], span[0], level_spans)
            or (level in CEFR and level != "none" and re.fullmatch(r"[abc][12]", segment[span[0]:span[1]])
                and _after_comma_ok(segment, ends[previous], span[0]))
        ):
            owner = mentions[previous]
        elif following < len(mentions) and _gap_ok(segment, span[1], starts[following], level_spans):
            # A level word that follows another skill ("Excel avanzado y inglés") is not English's.
            if segment[span[0]:span[1]].isalpha() is False or not _follows_another_skill(segment, span[0]) or \
                    _LEVEL_AT_START.fullmatch(segment[span[0]:span[1]]):
                owner = mentions[following]
        if owner and owner[1] in live and owner[1] >= 0:
            owned.setdefault(owner[1], []).append((span, level))
    found = []
    for index, items in owned.items():
        for level in _coordinated(segment, items):
            found.append("A2" if index in reading and LEVELS.index(level) > LEVELS.index("A2") else level)
    baseline = ["A2" if i in reading else "unspecified" for i in live]
    return max([*found, *baseline], key=LEVELS.index), bool(negated)


def _cut(segment):
    """`segment` in pieces of at most _MAX_CLAUSE_CHARS, cut at a space."""
    while len(segment) > _MAX_CLAUSE_CHARS:
        cut = segment.rfind(" ", 0, _MAX_CLAUSE_CHARS)
        cut = cut if cut > 0 else _MAX_CLAUSE_CHARS
        yield segment[:cut]
        segment = segment[cut:].lstrip()
    yield segment


def _spans_between(pattern, text, offset=0):
    """(start, end) of the pieces of `text` between the matches of `pattern`."""
    cursor = 0
    for match in pattern.finditer(text):
        yield offset + cursor, offset + match.start()
        cursor = match.end()
    yield offset + cursor, offset + len(text)


def _clauses(text):
    """The blocks of `text` (plain, same length as the original) as (block, paragraph index, start,
    end). The block is whitespace collapsed; start and end are its place in `text`. A line that
    holds only a level ("B2") is joined to the English-only line above it."""
    clauses = []
    for paragraph, (p_start, p_end) in enumerate(_spans_between(_PARAGRAPH, text)):
        for start, end in _spans_between(_SEGMENT, text[p_start:p_end], p_start):
            segment = " ".join(text[start:end].split())
            if not segment:
                continue
            if (
                clauses and len(segment) <= _LEVEL_LINE_CHARS
                and (_LEVEL_AT_START.match(segment) or _LEVEL.match(segment))
                and _EN.search(clauses[-1][0]) and not _LEVEL.search(clauses[-1][0])
            ):
                before = clauses[-1]
                clauses[-1] = (f"{before[0]} {segment}", before[1], before[2], end)
                continue
            clauses.extend((piece, paragraph, start, end) for piece in _cut(segment))
    return clauses


def _fold(char):
    """`char` lowercase and without accents, ALWAYS one character (so offsets in the plain text are
    offsets in the original): what would change the length becomes a space."""
    if char.isascii():
        return char.lower()
    base = "".join(c for c in unicodedata.normalize("NFKD", char) if not unicodedata.combining(c)).casefold()
    return base if len(base) == 1 else (char.lower() if len(char.lower()) == 1 else " ")


def _prepare(text):
    text = text[:MAX_CHARS]
    plain = text.lower() if text.isascii() else "".join(_fold(c) for c in text)
    return plain.translate(_TYPOGRAPHY)


def _excerpt(original, start, end):
    """The original text of a clause on one line, without the bullet or dash that opens it, cut to
    EVIDENCE_CHARS."""
    text = " ".join(original[start:end].split()).strip(" -–—*•·")
    return text if len(text) <= EVIDENCE_CHARS else text[: EVIDENCE_CHARS - 1].rstrip() + "…"


def explain(*texts):
    """(level, negated, evidence): what `detect_detail` returns plus the original text of the clause
    that made the level ("" when there is none). The evidence is at most EVIDENCE_CHARS long."""
    best, negated, evidence = "none", False, ""
    for text in texts:
        if not isinstance(text, str) or not text.strip():
            continue
        recent_cue = []
        header_left, header_paragraph = 0, -1
        clauses = _clauses(_prepare(text))
        for position, (clause, paragraph, start, end) in enumerate(clauses):
            if paragraph != header_paragraph:
                header_left = 0
            soft_all = header_left > 0
            if clause.endswith(":") and not _EN.search(clause):
                header_left, header_paragraph = (_HEADER_CLAUSES if _is_cue_header(clause) else 0), paragraph
            elif soft_all:
                header_left -= 1
            following = clauses[position + 1][0] if position + 1 < len(clauses) else ""
            cue = bool(_REQUIREMENT_CUE.search(clause))
            level, dropped = _segment_detail(clause, any(recent_cue), soft_all, following)
            recent_cue = [*recent_cue, cue][-_CUE_CONTEXT_CLAUSES:]
            negated = negated or dropped
            if LEVELS.index(level) > LEVELS.index(best):
                best, evidence = level, _excerpt(text, start, end)
    return best, negated, evidence


def detect_detail(*texts):
    """(level, negated): the English level the postings texts require, and whether an explicit
    negation or soft cue ("no excluyente", "se valora") dropped a mention of English."""
    return explain(*texts)[:2]


def detect(*texts):
    """The English level the postings texts (title, description...) require: a LEVELS value."""
    return detect_detail(*texts)[0]


def strictest(*levels):
    """The most demanding of several LEVELS values (invalid and empty ones are ignored); "" when
    none is valid."""
    valid = [level for level in levels if level in LEVELS]
    return max(valid, key=LEVELS.index) if valid else ""


def exceeds(required, max_level, unspecified_policy):
    """Whether a posting that requires `required` asks for more than the user accepts.

    `max_level` is "any" (no filter), "none" (no English at all) or a CEFR level; the ordering is
    none < A1 < A2 < B1 < B2 < C1 < C2. An "unspecified" requirement (English, no level) is
    rejected when the maximum is "none" or the policy is "reject". An empty `required` (not
    analyzed) and unknown values never exceed anything."""
    if max_level not in MAX_LEVELS or max_level == "any":
        return False
    if required == "unspecified":
        return max_level == "none" or unspecified_policy == "reject"
    if required not in CEFR:
        return False
    limit = 0 if max_level == "none" else CEFR.index(max_level) + 1
    return CEFR.index(required) + 1 > limit
