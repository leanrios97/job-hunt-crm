"""Exclusion rules: reasons to reject a posting before it reaches the inbox.

Pure functions (no database writes, no network, no model). `prefs` is anything with
`max_english_level`, `english_unspecified`, `blocked_phrases` and `blocked_companies`
(SearchPreferences, or the candidate rules of the preview); an item is a posting dict (title,
description, company_name, author_name, author_url and optionally the english_level already
detected) or a stored Opportunity.

`evaluate` returns the first reason that applies, in this order, or None; `explain` also returns the
EVIDENCE (what the user needs to check the decision by eye: at most EVIDENCE_CHARS characters of the
posting's own text or of the user's own setting, nothing else):

    english_required  the posting REQUIRES more English than the user accepts (see english.py);
                      evidence: the original clause that states it
    blocked_phrase    a blocked phrase appears in the title or the description / post text;
                      evidence: the phrase as the user typed it
    blocked_company   a blocked company is the posting's company (a post that was not read yet has
                      none: only the author's NAME stands in, and only when the author is a
                      company page; a person's headline never blocks); evidence: that name

Matching ignores case, accents and runs of whitespace, and a hyphen between letters counts as a
space ("full stack" matches "Full-Stack", "full-stack" matches "Full Stack"). Phrases and companies
match as whole words or phrases ("java" does not match "JavaScript", "acme" blocks "ACME Corp" and
not "Acmeology"). A hyphen still separates words: "java" blocks "Java-based" and, knowingly, the
rare spelling "java-script"; "stack" blocks "Full-Stack"; "c++", "c#" and "node.js" are unaffected.

The three call sites (the fetch pipeline, the post reading and the bulk apply) go through
`screen` / `reject_reason`, which judge only NEW rows the user did not restore (`rules_exempt`).
"""

import logging
import re
from collections import namedtuple
from collections.abc import Mapping

from . import english
from .matching import _contains, _plain

logger = logging.getLogger(__name__)

REASONS = ("english_required", "blocked_phrase", "blocked_company")
NEW_STATUS = "new"
# A LinkedIn company page ("/company/acme"): its author name IS a company name.
_COMPANY_PAGE = "/company/"

# The longest evidence kept on a row (Opportunity.rule_evidence).
EVIDENCE_CHARS = english.EVIDENCE_CHARS

Screening = namedtuple("Screening", "level reason failed evidence", defaults=("",))

_INNER_HYPHEN = re.compile(r"(?<=[^\W_])-(?=[^\W_])")


def normalize(text):
    """`text` lowercase, without accents, a hyphen between letters or digits as a space, with
    whitespace collapsed to single spaces."""
    return " ".join(_INNER_HYPHEN.sub(" ", _plain(text if isinstance(text, str) else "")).split())


def _pairs(values):
    """(normalized, as typed) of every usable entry."""
    if not isinstance(values, list):
        return []
    return [(n, v.strip()) for v in values if isinstance(v, str) and (n := normalize(v))]


def _clip(text):
    text = " ".join(str(text or "").split())
    return text if len(text) <= EVIDENCE_CHARS else text[: EVIDENCE_CHARS - 1].rstrip() + "\u2026"


def _get(item, name, default=""):
    value = item.get(name, default) if isinstance(item, Mapping) else getattr(item, name, default)
    return default if value is None else value


def english_texts(item):
    """The texts the English detector reads: the title and the description, except when the title is
    only the cut-off first line of the description (a post's provisional title), which could end in
    the middle of a sentence and read as a requirement that is not there."""
    title, description = str(_get(item, "title")), str(_get(item, "description"))
    collapsed = " ".join(title.split())
    if collapsed and " ".join(description[: len(title) + 50].split()).startswith(collapsed):
        return (description,)
    return (title, description)


def ensure_english_level(item):
    """The English level of a posting dict or stored row: the stored one, else detected on the fly.
    Never writes anything."""
    return _get(item, "english_level") or english.detect(*english_texts(item))


def posting_of(item, level=None):
    """The posting dict the rules judge, for a stored Opportunity or a posting dict."""
    return {
        "title": _get(item, "title"),
        "description": _get(item, "description"),
        "company_name": _get(item, "company_name"),
        "author_name": _get(item, "author_name"),
        "author_url": _get(item, "author_url"),
        "english_level": ensure_english_level(item) if level is None else level,
    }


def company_text(posting):
    """What names the posting's company: the company, else (a post not read yet) the author's name
    when the author is a company page, else nothing."""
    company = normalize(posting.get("company_name"))
    if company:
        return company
    if _COMPANY_PAGE in str(posting.get("author_url") or "").lower():
        return normalize(posting.get("author_name"))
    return ""


def company_label(posting):
    """The company name as the posting shows it (the one `company_text` normalizes)."""
    if normalize(posting.get("company_name")):
        return posting.get("company_name")
    return posting.get("author_name")


def explain(posting, prefs):
    """(reason, evidence): the reason code to reject `posting` with, or None, and the text that shows
    why ("" when nothing rejects it or no clause is known, e.g. a level the model stated)."""
    maximum = getattr(prefs, "max_english_level", "any")
    if maximum != "any":
        detected, _, clause = english.explain(*english_texts(posting))
        required = posting.get("english_level") or detected
        if english.exceeds(required, maximum, getattr(prefs, "english_unspecified", "allow")):
            return "english_required", _clip(clause) if required == detected else ""
    phrases = _pairs(getattr(prefs, "blocked_phrases", None))
    if phrases:
        text = normalize(f"{posting.get('title') or ''} \n {str(posting.get('description') or '')[: english.MAX_CHARS]}")
        for phrase, typed in phrases:
            if _contains(text, phrase):
                return "blocked_phrase", _clip(typed)
    companies = _pairs(getattr(prefs, "blocked_companies", None))
    if companies:
        text = company_text(posting)
        if text and any(_contains(text, company) for company, _ in companies):
            return "blocked_company", _clip(company_label(posting))
    return None, ""


def evaluate(posting, prefs):
    """The reason code to reject `posting` with, or None."""
    return explain(posting, prefs)[0]


def evaluate_row(opportunity, prefs):
    """`evaluate` for a stored Opportunity."""
    return evaluate(posting_of(opportunity), prefs)


def judge(item, prefs, level=None):
    """(reason, evidence) to reject `item` (a posting dict or a stored row), or (None, ""). Only a
    NEW item that the user did not restore (`rules_exempt`) is judged: a saved, applied, dismissed
    or restored one never is."""
    if _get(item, "status", NEW_STATUS) != NEW_STATUS or _get(item, "rules_exempt", False):
        return None, ""
    return explain(posting_of(item, level), prefs)


def reject_reason(item, prefs, level=None):
    """The reason to reject `item`, or None (see `judge`)."""
    return judge(item, prefs, level)[0]


def screen(item, prefs):
    """Screening(level, reason, failed, evidence): the English level to store, the reason to reject
    and its evidence. A posting that makes the rules raise is treated as unevaluated: no level, no
    reason, failed=True (only the exception class is logged: the text is untrusted)."""
    try:
        level = ensure_english_level(item)
        reason, evidence = judge(item, prefs, level)
        return Screening(level, reason, False, evidence)
    except Exception as exc:
        logger.warning("The exclusion rules failed for one posting (%s); it is kept", exc.__class__.__name__)
        return Screening("", None, True, "")
