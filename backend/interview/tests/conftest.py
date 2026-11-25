import datetime as dt

import pytest


@pytest.fixture
def session(db):
    from interview.models import InterviewSession

    return InterviewSession.objects.create()


@pytest.fixture
def propose(session):
    from interview.models import ProfileProposal

    def _make(target, op, payload=None, target_id=None, **kwargs):
        return ProfileProposal.objects.create(
            session=session, target=target, op=op, target_id=target_id, payload=payload or {}, **kwargs
        )

    return _make


@pytest.fixture
def profile(db):
    from resume.models import Profile

    return Profile.load()


@pytest.fixture
def experience(profile):
    return profile.experiences.create(company="Acme", role="Dev", start_date=dt.date(2020, 1, 1))


@pytest.fixture
def section_rows(profile, experience):
    """One existing row per section target, keyed by target."""
    return {
        "experience": experience,
        "education": profile.education.create(institution="UBA", degree="CS"),
        "skill": profile.skills.create(name="Python"),
        "project": profile.projects.create(name="CRM"),
    }


# Per section target: a valid create payload, an update of one field, and that field.
SECTION_CASES = {
    "experience": (
        {"company": "Initech", "role": "Engineer", "start_date": "2021-03-01"},
        {"role": "Lead"},
        "role",
    ),
    "education": ({"institution": "MIT", "degree": "MSc"}, {"degree": "PhD"}, "degree"),
    "skill": ({"name": "Django", "category": "Backend"}, {"level": "Expert"}, "level"),
    "project": ({"name": "Bot", "url": "https://example.com"}, {"tech": "Go"}, "tech"),
}


@pytest.fixture(autouse=True)
def clear_throttle_history():
    # The chat throttle counts requests in the cache; each test starts from zero.
    from django.core.cache import cache

    cache.clear()
    yield
    cache.clear()
