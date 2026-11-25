"""Dismissal taxonomy: Opportunity.dismiss_category (closed list) and Opportunity.dismissed_at.

Additive only: dismiss_category has a database default, so code from before this migration keeps
inserting rows after a rollback. No app code is imported here (the taxonomy is copied below).

DATA STEP (idempotent, reversible): every dismissed row WITHOUT a category gets one from its
dismiss_reason. The codes the pipeline writes map exactly; free text goes through a small
deterministic keyword table (case- and accent-insensitive, first match wins); anything else, an
empty reason included, becomes "other". dismiss_reason itself is never changed. dismissed_at is
approximated by updated_at, the last change of the dismissed row. Going back clears both fields
(the schema step then drops them). No model is called.
"""

import re
import unicodedata

from django.db import migrations, models
from django.db.models import F

CODES = {
    "english_required": "english",
    "blocked_phrase": "other",
    "blocked_company": "other",
    "not_hiring": "not_hiring",
    "no_hiring_signal": "not_hiring",
    "filtered_after_analysis": "low_match",
}

# (category, pattern) over the reason lowercased and without accents, in this order.
KEYWORDS = [
    ("removed", re.compile(r"retir|elimin|no se ha encontrado")),
    ("english", re.compile(r"ingl|english")),
    ("location", re.compile(
        r"mexico|ubicaci|location|pais|residente|chile|colombia|costa rica|peru|espana|brasil|"
        r"estados? unidos|united states|\b(?:us|usa|eeuu)\b"
    )),
    ("seniority", re.compile(r"senior|junior|\bssr\b")),
    ("work_mode", re.compile(r"presencial|hibrido|onsite|on-site")),
    ("salary", re.compile(r"salari|salary")),
]


def _plain(text):
    decomposed = unicodedata.normalize("NFKD", text or "")
    return "".join(c for c in decomposed if not unicodedata.combining(c)).lower()


def classify(reason):
    """The category of a stored dismiss_reason (a pipeline code or text typed by the user)."""
    reason = (reason or "").strip()
    if reason in CODES:
        return CODES[reason]
    plain = _plain(reason)
    for category, pattern in KEYWORDS:
        if pattern.search(plain):
            return category
    return "other"


def backfill(apps, schema_editor):
    Opportunity = apps.get_model("opportunities", "Opportunity")
    rows = Opportunity.objects.filter(status="dismissed", dismiss_category="")
    by_category = {}
    for pk, reason in rows.values_list("pk", "dismiss_reason").iterator():
        by_category.setdefault(classify(reason), []).append(pk)
    # update() leaves updated_at alone (auto_now applies to save() only).
    for category, pks in by_category.items():
        for start in range(0, len(pks), 500):
            Opportunity.objects.filter(pk__in=pks[start : start + 500]).update(dismiss_category=category)
    Opportunity.objects.filter(status="dismissed", dismissed_at__isnull=True).update(dismissed_at=F("updated_at"))


def clear(apps, schema_editor):
    Opportunity = apps.get_model("opportunities", "Opportunity")
    Opportunity.objects.exclude(dismiss_category="", dismissed_at__isnull=True).update(dismiss_category="", dismissed_at=None)


class Migration(migrations.Migration):

    dependencies = [
        ('opportunities', '0009_search_rules'),
    ]

    operations = [
        migrations.AddField(
            model_name='opportunity',
            name='dismiss_category',
            field=models.CharField(blank=True, choices=[('english', 'English required'), ('location', 'Location'), ('seniority', 'Seniority'), ('stack', 'Tech stack'), ('work_mode', 'Work mode'), ('salary', 'Salary'), ('low_match', 'Low match'), ('not_hiring', 'Not hiring'), ('removed', 'Posting removed'), ('other', 'Other')], db_default='', default='', max_length=20),
        ),
        migrations.AddField(
            model_name='opportunity',
            name='dismissed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(backfill, clear),
    ]
