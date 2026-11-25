"""Opportunity.dismiss_filters: which preference filters dismissed a row (matching.filter_failures).

Additive only: the field has a database default, so code from before this migration keeps inserting
rows after a rollback. No app code is imported here (the rules are copied below).

DATA STEP (idempotent, reversible, no model call): a row dismissed as filtered_after_analysis that is
still "low_match" with no failures gets them re-derived from what it stores, against the CURRENT
preferences. Only the work mode and the seniority can be re-derived: they are what post_analysis
handed the filters (a post carries no countries and no salary, so those filters never failed). A
row whose stored values the current preferences accept, or whose values are unknown, or any row when
no preferences are saved, cannot be explained and stays "low_match". dismiss_reason and updated_at
are never changed. Going back puts every filtered_after_analysis row with failures back to
"low_match" (the schema step then drops the field).
"""

from django.db import migrations, models

REASON = "filtered_after_analysis"
LOW_MATCH = "low_match"
# matching.FILTER_PRIORITY, restricted to what this step can re-derive.
PRIORITY = ("location", "work_mode", "seniority", "salary")


def failures(work_mode, seniority, prefs):
    """matching.filter_failures for the work mode and seniority filters, in priority order."""
    found = []
    work_modes, seniorities = list(prefs.get("work_modes") or []), list(prefs.get("seniorities") or [])
    if work_modes and work_mode and work_mode not in work_modes:
        found.append({"filter": "work_mode", "expected": work_modes, "found": work_mode})
    if seniorities and seniority and seniority not in seniorities:
        found.append({"filter": "seniority", "expected": seniorities, "found": seniority})
    return found


def category(found):
    """The failed filter with the highest priority, or low_match when none failed."""
    names = {f["filter"] for f in found}
    return next((name for name in PRIORITY if name in names), LOW_MATCH)


def backfill(apps, schema_editor):
    Opportunity = apps.get_model("opportunities", "Opportunity")
    SearchPreferences = apps.get_model("opportunities", "SearchPreferences")
    saved = SearchPreferences.objects.filter(pk=1).first()
    if saved is None:
        return
    prefs = {"work_modes": saved.work_modes, "seniorities": saved.seniorities}
    rows = Opportunity.objects.filter(status="dismissed", dismiss_reason=REASON, dismiss_category=LOW_MATCH)
    for pk, work_mode, seniority, stored in rows.values_list("pk", "work_mode", "seniority", "dismiss_filters").iterator():
        if stored:
            continue
        found = failures(work_mode, seniority, prefs)
        if found:
            # update() leaves updated_at alone (auto_now applies to save() only).
            Opportunity.objects.filter(pk=pk).update(dismiss_filters=found, dismiss_category=category(found))


def restore_low_match(apps, schema_editor):
    Opportunity = apps.get_model("opportunities", "Opportunity")
    rows = Opportunity.objects.filter(dismiss_reason=REASON)
    pks = [pk for pk, stored in rows.values_list("pk", "dismiss_filters").iterator() if stored]
    for start in range(0, len(pks), 500):
        Opportunity.objects.filter(pk__in=pks[start : start + 500]).update(dismiss_category=LOW_MATCH, dismiss_filters=[])


class Migration(migrations.Migration):

    dependencies = [
        ('opportunities', '0010_dismiss_category'),
    ]

    operations = [
        migrations.AddField(
            model_name='opportunity',
            name='dismiss_filters',
            field=models.JSONField(blank=True, db_default=[], default=list),
        ),
        migrations.RunPython(backfill, restore_low_match),
    ]
