"""The exclusion rules applied to the inbox: find what a candidate rule set would dismiss, dismiss
it, and undo it. Bounded: at most RULES_MAX_ROWS rows are read (in chunks, a description cut to
what the detector reads), the rules are evaluated outside any transaction and only chunked
UPDATEs run inside one. Queries live in repositories.py."""

from collections import namedtuple

from django.db import transaction
from django.utils import timezone

from . import dismissals, english, repositories, rules
from .models import Opportunity

RULES_MAX_ROWS = 5000
# Rows fetched per database round trip, and ids per UPDATE (SQLite's variable limit).
CHUNK = 500

Match = namedtuple("Match", "id source kind title reason evidence")


def find_matches(candidate):
    """(matches, scanned, truncated): the Match of every new, visible, unlinked row the candidate
    rules would dismiss, except the ones the user restored. One bounded pass; nothing is written."""
    rows = repositories.new_rows_for_rules(english.MAX_CHARS)
    found, scanned = [], 0
    for row in rows.iterator(chunk_size=CHUNK):
        scanned += 1
        # The loop is bounded: one row past the limit proves the list was cut, and is not evaluated.
        if scanned > RULES_MAX_ROWS:
            break
        posting = {**row, "description": row["text"]}
        screening = rules.screen(posting, candidate)
        if screening.reason:
            found.append(Match(row["id"], row["source"], row["kind"], row["title"], screening.reason, screening.evidence))
    return found, min(scanned, RULES_MAX_ROWS), scanned > RULES_MAX_ROWS


def tally(found):
    def count(field):
        counts = {}
        for match in found:
            key = getattr(match, field)
            counts[key] = counts.get(key, 0) + 1
        return counts

    return {"by_rule": count("reason"), "by_source": count("source"), "by_kind": count("kind")}


def _update_in_chunks(ids, **update):
    """Applies `update` to the rows `ids` that are still new and not exempt; chunked."""
    total = 0
    for start in range(0, len(ids), CHUNK):
        total += repositories.update_new_rows(ids[start : start + CHUNK], **update)
    return total


def _dismiss_ids(ids, reason, now):
    """Dismisses the still-new, non-exempt rows among `ids`. Returns how many."""
    return _update_in_chunks(ids, **dismissals.dismissed_fields(reason, now), updated_at=now)


def _store_evidence(found, now):
    """Stores each match's evidence, only on a row this apply dismissed (dismissed at `now`, without
    evidence yet): a row that changed meanwhile is left as it is."""
    for start in range(0, len(found), CHUNK):
        chunk = [Opportunity(pk=m.id, rule_evidence=m.evidence) for m in found[start : start + CHUNK] if m.evidence]
        repositories.store_rule_evidence(chunk, rules.REASONS, now)


def dismiss_matches(found):
    """Dismisses the matches in one transaction, with the rule code as the dismiss reason.
    Returns how many rows were dismissed. A database error rolls everything back."""
    by_reason = {}
    for match in found:
        by_reason.setdefault(match.reason, []).append(match.id)
    now = timezone.now()
    with transaction.atomic():
        dismissed = sum(_dismiss_ids(ids, reason, now) for reason, ids in by_reason.items())
        _store_evidence(found, now)
    return dismissed


def undo_dismissals():
    """Restores every visible row the rules dismissed and exempts it from the rules.
    Returns (restored count, count per rule)."""
    ids, by_rule = [], {}
    for pk, reason in repositories.rule_dismissed_rows(rules.REASONS).iterator(chunk_size=CHUNK):
        ids.append(pk)
        by_rule[reason] = by_rule.get(reason, 0) + 1
    now = timezone.now()
    restored = 0
    with transaction.atomic():
        for start in range(0, len(ids), CHUNK):
            restored += repositories.restore_rule_dismissed(
                ids[start : start + CHUNK], rules.REASONS,
                status=Opportunity.Status.NEW, **dismissals.CLEARED, rule_evidence="", rules_exempt=True, updated_at=now,
            )
    return restored, by_rule
