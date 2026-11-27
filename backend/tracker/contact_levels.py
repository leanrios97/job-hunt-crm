"""Infer a contact's decision-making level from the free-text role.

Used by the data migration that backfills `Contact.level`; pure so it is unit-tested on its
own. It returns the level key ("" when nothing matches), never a model enum, so the
migration does not depend on the current model.
"""

import re

# First match wins. Founder beats C-level ("CTO & Co-founder" is a founder) and recruiting
# beats the generic leadership words ("Head of Talent" and "VP People" are recruiting
# contacts, not engineering leaders).
_RULES = [
    ("founder", r"founder|fundador"),
    ("c_level", r"\b(ceo|cto|coo|cpo|cio|chief)\b"),
    ("recruiter", r"recruit|reclutador|talent|\bhr\b|\brrhh\b|\bpeople\b"),
    ("eng_leader", r"\bvp\b|\bvice[\s-]?president|\bhead\b|\bdirector"),
    (
        "tech_lead",
        r"\btech[\s-]?lead|\bteam[\s-]?lead|\blead\s+(\w+\s+)?engineer|\bl[ií]der\s+t[eé]cnic",
    ),
]
_PATTERNS = [(level, re.compile(pattern, re.IGNORECASE)) for level, pattern in _RULES]


def level_from_role(role):
    """The level key for a role/title, or "" when it names no known level."""
    if not role:
        return ""
    for level, pattern in _PATTERNS:
        if pattern.search(role):
            return level
    return ""
