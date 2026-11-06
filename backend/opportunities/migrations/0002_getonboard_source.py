"""Adds "Get on Board" to the editable application source catalog (Settings > Sources).

Applications created from the opportunities inbox use it. The label is set because the
key has no built-in translation; the user can rename or reorder it like any other item.
Frozen here on purpose: migrations must not change when the service code does.
"""

from django.db import migrations
from django.db.models import Max

KEY = "getonboard"
LABEL = "Get on Board"


def seed(apps, schema_editor):
    Source = apps.get_model("tracker", "ApplicationSource")
    if Source.objects.filter(key=KEY).exists():
        return
    order = (Source.objects.aggregate(top=Max("order"))["top"] or 0) + 1
    Source.objects.create(key=KEY, label=LABEL, order=order)


class Migration(migrations.Migration):

    dependencies = [
        ("opportunities", "0001_initial"),
        ("tracker", "0013_notification_new_opportunities"),
    ]

    # Reversing keeps the item: applications may already point at it.
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
