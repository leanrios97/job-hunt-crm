from django.apps import AppConfig


class UsageConfig(AppConfig):
    """Claude API usage of the assistant: token records, versioned prices and cost reports."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "usage"

    def ready(self):
        # usage depends on the assistant, never the reverse: the assistant's service
        # stores what its model calls used through the recorder registered here.
        from assistant import service

        from .recording import record_calls

        service.set_usage_recorder(record_calls)
