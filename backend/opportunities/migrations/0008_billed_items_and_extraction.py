"""FetchRun.billed_items (what Apify bills, apart from fetched_count) and Opportunity.extracted_at
(when a post was read by the model). Both additive; the data steps are reversible no-ops on the way
back (the columns are dropped with the schema steps)."""

from django.db import migrations, models
from django.db.models import F
from django.db.models.functions import Coalesce


def backfill_billed_items(apps, schema_editor):
    """Until now fetched_count of the two Apify sources WAS the billed count (items returned plus the
    pessimistic charge of a failed run), so it is the best starting point for what they billed.
    Get on Board stays at 0: it costs nothing."""
    FetchRun = apps.get_model("opportunities", "FetchRun")
    FetchRun.objects.filter(source__in=["linkedin", "linkedin_post"]).update(billed_items=F("fetched_count"))


def backfill_extracted_at(apps, schema_editor):
    """A post that already has a summary was read by the model: stamp it so it is not read again."""
    Opportunity = apps.get_model("opportunities", "Opportunity")
    Opportunity.objects.filter(kind="post").exclude(ai_summary="").update(
        extracted_at=Coalesce(F("ai_analyzed_at"), F("fetched_at"))
    )


class Migration(migrations.Migration):

    dependencies = [
        ("opportunities", "0007_linkedin_posts"),
    ]

    operations = [
        migrations.AddField(
            model_name="fetchrun",
            name="billed_items",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="opportunity",
            name="extracted_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(backfill_billed_items, migrations.RunPython.noop),
        migrations.RunPython(backfill_extracted_at, migrations.RunPython.noop),
    ]
