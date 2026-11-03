"""Turn status/source/stage_reached into FKs to the catalogs.

The FKs target the catalog `key` and keep the original column names, so the stored strings
are untouched; the table rebuild only adds the foreign key constraints. No field default:
JobApplication.save() fills in the catalog default, so this migration does not depend on
live model code.
"""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("tracker", "0004_seed_catalog"),
    ]

    operations = [
        migrations.AlterField(
            model_name="jobapplication",
            name="source",
            field=models.ForeignKey(db_column="source", on_delete=django.db.models.deletion.PROTECT, related_name="applications", to="tracker.applicationsource", to_field="key"),
        ),
        migrations.AlterField(
            model_name="jobapplication",
            name="stage_reached",
            field=models.ForeignKey(db_column="stage_reached", on_delete=django.db.models.deletion.PROTECT, related_name="applications", to="tracker.applicationstage", to_field="key"),
        ),
        migrations.AlterField(
            model_name="jobapplication",
            name="status",
            field=models.ForeignKey(db_column="status", on_delete=django.db.models.deletion.PROTECT, related_name="applications", to="tracker.applicationstatus", to_field="key"),
        ),
    ]
