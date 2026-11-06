from django.apps import AppConfig


class OpportunitiesConfig(AppConfig):
    """Job discovery: postings pulled from job boards, filtered and scored against the CV."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "opportunities"
