"""Search settings and exclusion rules: new SearchPreferences fields (English ceiling, blocked
phrases and companies, nullable runtime overrides of env defaults), Opportunity.english_level,
rules_exempt and rule_evidence, FetchRun.rejected_by_rule.

Additive only. Every NEW NOT NULL column has a database default (db_default, Django 5+), so code
from before this migration keeps inserting rows without those columns: after a code rollback the
old image still works against the migrated schema. No app code is imported here.

DATA STEP (explicit user decision): when a SearchPreferences row already exists, its
max_english_level becomes "A2" (the user's maximum accepted English level). With no row nothing is
created: a fresh install keeps the default "any". It is a no-op on the way back (the column is
dropped by the schema step).

Opportunity.english_level is NOT backfilled here: rows keep "" (not analyzed) and the rules detect
the level on the fly; run `manage.py backfill_english_level` to store it.
"""

from django.db import migrations, models


def set_default_english_ceiling(apps, schema_editor):
    SearchPreferences = apps.get_model("opportunities", "SearchPreferences")
    SearchPreferences.objects.update(max_english_level="A2")


class Migration(migrations.Migration):

    dependencies = [
        ('opportunities', '0008_billed_items_and_extraction'),
    ]

    operations = [
        migrations.AddField(
            model_name='fetchrun',
            name='rejected_by_rule',
            field=models.JSONField(blank=True, db_default={}, default=dict),
        ),
        migrations.AddField(
            model_name='opportunity',
            name='english_level',
            field=models.CharField(blank=True, choices=[('', 'Not analyzed'), ('none', 'No English required'), ('unspecified', 'Required, level not stated'), ('A1', 'A1'), ('A2', 'A2'), ('B1', 'B1'), ('B2', 'B2'), ('C1', 'C1'), ('C2', 'C2')], db_default='', default='', max_length=11),
        ),
        migrations.AddField(
            model_name='opportunity',
            name='rule_evidence',
            field=models.CharField(blank=True, db_default='', default='', max_length=240),
        ),
        migrations.AddField(
            model_name='opportunity',
            name='rules_exempt',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='blocked_companies',
            field=models.JSONField(blank=True, db_default=[], default=list),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='blocked_phrases',
            field=models.JSONField(blank=True, db_default=[], default=list),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='english_unspecified',
            field=models.CharField(choices=[('allow', 'Allow'), ('reject', 'Reject')], db_default='allow', default='allow', max_length=6),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='jobs_limit_per_keyword',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='max_age_days',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='max_english_level',
            field=models.CharField(choices=[('any', 'Any (no filter)'), ('none', 'No English'), ('A1', 'A1'), ('A2', 'A2'), ('B1', 'B1'), ('B2', 'B2'), ('C1', 'C1'), ('C2', 'C2')], db_default='any', default='any', max_length=4),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='max_keywords_per_run',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='posts_max_queries',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='searchpreferences',
            name='posts_per_query',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.RunPython(set_default_english_ceiling, migrations.RunPython.noop),
    ]
