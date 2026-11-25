"""Historical work mode failures: the hybrid postings 0011 could not explain.

Those rows were dismissed as filtered_after_analysis while the preferences accepted only remote work;
hybrid was accepted later, so 0011 (which compares against the CURRENT preferences) found no failure
and left them "low_match". This step gives them back the failure they had, marked historical (it
failed under a past preference, not the current one).

DATA ONLY (idempotent, reversible, no model call, no app code imported): a dismissed row with reason
filtered_after_analysis, category "low_match", no stored failures and work mode "hybrid" gets category
"work_mode" and HISTORICAL as its failures. Every other row is left as it is; dismiss_reason and
updated_at are never changed. Going back puts the rows holding exactly HISTORICAL back to "low_match"
with no failures.
"""

from django.db import migrations

REASON = "filtered_after_analysis"
LOW_MATCH = "low_match"
WORK_MODE = "work_mode"
HYBRID = "hybrid"
HISTORICAL = [{"filter": WORK_MODE, "expected": ["remote"], "found": HYBRID, "historical": True}]


def backfill(apps, schema_editor):
    Opportunity = apps.get_model("opportunities", "Opportunity")
    rows = Opportunity.objects.filter(
        status="dismissed", dismiss_reason=REASON, dismiss_category=LOW_MATCH, work_mode=HYBRID
    )
    pks = [pk for pk, stored in rows.values_list("pk", "dismiss_filters").iterator() if not stored]
    for start in range(0, len(pks), 500):
        # update() leaves updated_at alone (auto_now applies to save() only).
        Opportunity.objects.filter(pk__in=pks[start : start + 500]).update(
            dismiss_category=WORK_MODE, dismiss_filters=HISTORICAL
        )


def restore_low_match(apps, schema_editor):
    Opportunity = apps.get_model("opportunities", "Opportunity")
    rows = Opportunity.objects.filter(dismiss_reason=REASON, dismiss_category=WORK_MODE)
    pks = [pk for pk, stored in rows.values_list("pk", "dismiss_filters").iterator() if stored == HISTORICAL]
    for start in range(0, len(pks), 500):
        Opportunity.objects.filter(pk__in=pks[start : start + 500]).update(dismiss_category=LOW_MATCH, dismiss_filters=[])


class Migration(migrations.Migration):

    dependencies = [
        ('opportunities', '0011_dismiss_filters'),
    ]

    operations = [
        migrations.RunPython(backfill, restore_low_match),
    ]
