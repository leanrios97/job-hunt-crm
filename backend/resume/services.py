"""Use cases of the resume app. The views, and other apps, go through here."""

from . import repositories
from .repositories import (  # noqa: F401  (querysets handed to the CRUD viewsets)
    education_queryset,
    experience_queryset,
    skill_queryset,
    project_queryset,
    variant_queryset,
)


class ReorderMismatch(Exception):
    """The ids sent are not exactly the entries of the section."""


def load_profile():
    return repositories.load_profile()


def section_entries(model):
    return repositories.section_queryset(model)


def find_section_entry(model, pk):
    return repositories.find_section_entry(model, pk)


def next_section_order(model, profile):
    return repositories.next_section_order(model, profile)


def reorder_section(model, ids):
    """Entries of the section in the order of `ids`; raises ReorderMismatch."""
    entries = repositories.reorder_section(model, ids)
    if entries is None:
        raise ReorderMismatch
    return entries


def skill_names():
    """Skill names of the master CV in display order."""
    return repositories.skill_names()


def cv_snapshot(max_experiences):
    """(profile, skills, latest experiences, projects) as the master CV, in display order."""
    return (
        repositories.load_profile(),
        repositories.cv_skills(),
        repositories.recent_experiences(max_experiences),
        repositories.cv_projects(),
    )
