"""One open FetchRun per source, enforced by the database (the run lock).

Before the constraint, every open run but the newest of each source is closed as
"stale": the old check-then-insert lock may have let two in, and a killed process may
have left one open forever. Frozen here on purpose: no service code is imported.
"""

from django.db import migrations, models
from django.utils import timezone

STALE_ERROR = "The run stopped before finishing (closed when the run lock was added)."


def close_extra_open_runs(apps, schema_editor):
    FetchRun = apps.get_model("opportunities", "FetchRun")
    open_runs = FetchRun.objects.filter(finished_at__isnull=True).order_by("source", "-started_at", "-id")
    seen = set()
    stale = []
    for run in open_runs:
        if run.source in seen:
            stale.append(run.pk)
        seen.add(run.source)
    FetchRun.objects.filter(pk__in=stale).update(
        finished_at=timezone.now(), ok=False, error_code="stale", error=STALE_ERROR
    )


class Migration(migrations.Migration):

    dependencies = [
        ("opportunities", "0002_getonboard_source"),
    ]

    operations = [
        migrations.AlterField(
            model_name="fetchrun",
            name="error_code",
            field=models.CharField(
                blank=True,
                choices=[
                    ("no_keywords", "No keywords"),
                    ("source_error", "Source error"),
                    ("time_budget", "Time budget reached"),
                    ("unexpected", "Unexpected error"),
                    ("stale", "Stopped before finishing"),
                ],
                max_length=20,
            ),
        ),
        migrations.RunPython(close_extra_open_runs, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="fetchrun",
            constraint=models.UniqueConstraint(
                condition=models.Q(("finished_at__isnull", True)), fields=("source",), name="one_open_run_per_source"
            ),
        ),
    ]
