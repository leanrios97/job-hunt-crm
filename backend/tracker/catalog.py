"""Built-in catalog items: the statuses, sources and stages the app ships with.

Built-ins are stored with a blank label so the UI shows its own translation for the key
(`choices.<group>.<key>`); a label typed in Settings overrides that translation.
`ENGLISH_LABELS` only serves the backend (admin, __str__) when the label is blank.
"""

BUILTIN_STATUSES = [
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

BUILTIN_SOURCES = [
    {"key": "linkedin", "is_default": True},
    {"key": "indeed"},
    {"key": "computrabajo"},
    {"key": "referral"},
    {"key": "company_site"},
    {"key": "email"},
    {"key": "other"},
]

BUILTIN_STAGES = [
    {"key": "none", "is_default": True},
    {"key": "cv_screening"},
    {"key": "hr_interview"},
    {"key": "technical_interview"},
    {"key": "technical_test"},
    {"key": "final_interview"},
    {"key": "offer"},
]

ENGLISH_LABELS = {
    "status": {
        "draft": "Draft",
        "applied": "Applied",
        "in_review": "In review",
        "interviewing": "Interviewing",
        "technical_test": "Technical test",
        "offer": "Offer",
        "hired": "Hired",
        "rejected": "Rejected",
        "ghosted": "Ghosted",
        "withdrawn": "Withdrawn",
    },
    "source": {
        "linkedin": "LinkedIn",
        "indeed": "Indeed",
        "computrabajo": "Computrabajo",
        "referral": "Referral",
        "company_site": "Company site",
        "email": "Email",
        "other": "Other",
    },
    "stage": {
        "none": "None",
        "cv_screening": "CV screening",
        "hr_interview": "HR interview",
        "technical_interview": "Technical interview",
        "technical_test": "Technical test",
        "final_interview": "Final interview",
        "offer": "Offer",
    },
}


def seed_catalog(status_model, source_model, stage_model):
    """Create the built-in items that are missing. Idempotent; never touches existing rows.

    Takes the model classes so a data migration can pass its historical models.
    """
    for model, items in (
        (status_model, BUILTIN_STATUSES),
        (source_model, BUILTIN_SOURCES),
        (stage_model, BUILTIN_STAGES),
    ):
        has_default = model.objects.filter(is_default=True).exists()
        for order, item in enumerate(items):
            defaults = {k: v for k, v in item.items() if k != "key"}
            if has_default:
                defaults.pop("is_default", None)
            model.objects.get_or_create(key=item["key"], defaults={**defaults, "order": order})
