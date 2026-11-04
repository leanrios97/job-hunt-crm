from django.apps import AppConfig


class UsageConfig(AppConfig):
    """Claude API usage of the assistant: token records, versioned prices and cost reports."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "usage"
