import pytest

from interview import services


def test_list_proposals_filters_by_status(db):
    from interview.models import InterviewSession

    session = InterviewSession.objects.create()
    session.proposals.create(target="skill", op="create", payload={})
    assert services.list_proposals(session).count() == 1
    assert services.list_proposals(session, "approved").count() == 0


def test_list_proposals_rejects_an_unknown_status(db):
    from interview.models import InterviewSession

    with pytest.raises(services.InvalidStatusFilter):
        services.list_proposals(InterviewSession.objects.create(), "nope")
