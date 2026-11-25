"""Persistence of the resume app: every ORM query lives here."""

from django.db import transaction
from django.db.models import Max

from .models import CVVariant, Education, Experience, Profile, Project, Skill


def load_profile():
    return Profile.load()


def profile_experiences():
    """Experiences of the singleton profile (the only ones a project can link to)."""
    return Experience.objects.filter(profile_id=Profile.SINGLETON_PK)


def section_queryset(model):
    """Entries of one profile section; sections always belong to the singleton profile."""
    return model.objects.filter(profile=Profile.load())


def find_section_entry(model, pk):
    return model.objects.filter(pk=pk, profile=Profile.load()).first()


def next_section_order(model, profile):
    last = model.objects.filter(profile=profile).aggregate(m=Max("order"))["m"]
    return 0 if last is None else last + 1


def reorder_section(model, ids):
    """Set `order` to each id's position, under row locks.

    Returns the entries in the new order, or None when `ids` is not exactly the section.
    """
    with transaction.atomic():
        entries = {entry.pk: entry for entry in section_queryset(model).select_for_update()}
        if set(ids) != set(entries):
            return None
        for position, pk in enumerate(ids):
            entries[pk].order = position
        model.objects.bulk_update(entries.values(), ["order"])
    return [entries[pk] for pk in ids]


def variant_queryset():
    return CVVariant.objects.prefetch_related("experiences", "skills", "projects")


def all_variants():
    return CVVariant.objects.all()


def experience_queryset():
    return Experience.objects.all()


def education_queryset():
    return Education.objects.all()


def skill_queryset():
    return Skill.objects.all()


def project_queryset():
    return Project.objects.all()


def skill_names():
    return list(Skill.objects.order_by("order", "id").values_list("name", flat=True))


def cv_skills():
    return list(Skill.objects.order_by("order", "id"))


def recent_experiences(limit):
    return list(Experience.objects.order_by("-start_date", "order")[:limit])


def cv_projects():
    return list(Project.objects.order_by("order", "id"))
