from django.apps import AppConfig


class OpportunitiesConfig(AppConfig):
    """Job discovery: postings pulled from job boards, filtered and scored against the CV."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "opportunities"

    def ready(self):
        from django.db import connections
        from django.db.backends.signals import connection_created

        from . import collation

        connection_created.connect(collation.register, dispatch_uid="opportunities.sort_key")
        # A connection opened before ready() (rare) gets the function too.
        for conn in connections.all(initialized_only=True):
            if conn.connection is not None:
                collation.register(connection=conn)
