from opportunities import exclusion, repositories, service
from opportunities.models import Opportunity


def test_inbox_summary_has_every_status_kind_and_source_key(db):
    summary = service.inbox_summary()
    assert set(summary["counts"]) == set(Opportunity.Status.values)
    assert set(summary["by_kind"]) == set(Opportunity.Kind.values)
    assert summary["posts_pending_analysis"] == 0


def test_exclusion_finds_nothing_in_an_empty_inbox(db):
    found, scanned, truncated = exclusion.find_matches(repositories.peek_preferences())
    assert (found, scanned, truncated) == ([], 0, False)
    assert exclusion.undo_dismissals() == (0, {})
