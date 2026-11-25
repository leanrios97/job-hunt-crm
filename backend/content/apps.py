from django.apps import AppConfig


class ContentConfig(AppConfig):
    """Content planning: projects, accounts, pieces, platform variants and metrics."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "content"
