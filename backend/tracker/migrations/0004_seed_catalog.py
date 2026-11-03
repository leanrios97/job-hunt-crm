"""Seed the catalogs with the former TextChoices and keep every stored value valid.

The seed is frozen here on purpose (migrations must not change when tracker/catalog.py
does); tracker/tests/test_catalog.py checks both stay in sync.
"""

from django.db import migrations

STATUSES = [
    {"key": "draft", "color": "slate"},
    {"key": "applied", "color": "sky", "counts_as_active": True, "is_default": True},
    {"key": "in_review", "color": "indigo", "counts_as_active": True},
    {"key": "interviewing", "color": "violet", "counts_as_active": True},
    {"key": "technical_test", "color": "amber", "counts_as_active": True},
    {"key": "offer", "color": "emerald", "counts_as_active": True},
    {"key": "hired", "color": "emerald_solid", "is_closed": True},
    {"key": "rejected", "color": "red", "is_closed": True},
    {"key": "ghosted", "color": "zinc", "is_closed": True},
    {"key": "withdrawn", "color": "zinc", "is_closed": True},
]
SOURCES = [
    {"key": "linkedin", "is_default": True},
    {"key": "indeed"},
    {"key": "computrabajo"},
    {"key": "referral"},
    {"key": "company_site"},
    {"key": "email"},
    {"key": "other"},
]
STAGES = [
    {"key": "none", "is_default": True},
    {"key": "cv_screening"},
    {"key": "hr_interview"},
    {"key": "technical_interview"},
    {"key": "technical_test"},
    {"key": "final_interview"},
    {"key": "offer"},
]

EMPTY_KEY = "legacy_empty"


def seed(apps, schema_editor):
    Application = apps.get_model("tracker", "JobApplication")
    catalogs = [
        (apps.get_model("tracker", "ApplicationStatus"), STATUSES, "status"),
        (apps.get_model("tracker", "ApplicationSource"), SOURCES, "source"),
        (apps.get_model("tracker", "ApplicationStage"), STAGES, "stage_reached"),
    ]
    for model, items, column in catalogs:
        for order, item in enumerate(items):
            fields = {k: v for k, v in item.items() if k != "key"}
            model.objects.get_or_create(key=item["key"], defaults={**fields, "order": order})
        # An empty string cannot be a catalog key, so those rows move to an inactive
        # "legacy_empty" item. This is the only value the migration rewrites (and the
        # reverse migration keeps "legacy_empty"; the blank carried no meaning).
        if Application.objects.filter(**{column: ""}).exists():
            Application.objects.filter(**{column: ""}).update(**{column: EMPTY_KEY})
        # Any other stored value outside the old choices would break the FK: keep it as
        # an inactive item labelled with the raw value so no row changes.
        known = set(model.objects.values_list("key", flat=True))
        stored = set(Application.objects.values_list(column, flat=True).distinct())
        next_order = len(items)
        for value in sorted(stored - known):
            label = "(empty)" if value == EMPTY_KEY else value
            model.objects.create(key=value, label=label, order=next_order, is_active=False)
            next_order += 1

    AppSettings = apps.get_model("tracker", "AppSettings")
    if not AppSettings.objects.exists():
        from django.conf import settings

        AppSettings.objects.create(pk=1, stale_after_days=settings.STALE_AFTER_DAYS)


class Migration(migrations.Migration):

    dependencies = [
        ("tracker", "0003_catalog_models"),
    ]

    # Reversing only needs the tables dropped, which 0003 does.
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
