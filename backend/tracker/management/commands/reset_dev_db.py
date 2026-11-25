"""Wipe the development database and reseed it with a blank profile and the demo fixture."""

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import DEFAULT_DB_ALIAS, connections

from resume.models import Profile
from tracker.catalog import seed_catalog
from tracker.models import ApplicationSource, ApplicationStage, ApplicationStatus

PRODUCTION_DATA_DIR = "/data"


def is_production_path(db_name):
    """True when the database file lives in the Docker production volume."""
    normalized = str(db_name).replace("\\", "/")
    return normalized == PRODUCTION_DATA_DIR or normalized.startswith(PRODUCTION_DATA_DIR + "/")


class Command(BaseCommand):
    help = (
        "Delete ALL data in the configured development database, apply migrations, "
        "and load a blank profile and the demo fixture. Refuses to run against production."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--yes", action="store_true", help="Skip the interactive confirmation."
        )

    def handle(self, *args, yes=False, **options):
        db_name = connections[DEFAULT_DB_ALIAS].settings_dict["NAME"]

        if settings.APP_ENV == "production":
            raise CommandError(
                "Refusing to reset the database: APP_ENV is 'production' (DJANGO_ENV). "
                "reset_dev_db only runs against the development database."
            )
        if is_production_path(db_name):
            raise CommandError(
                f"Refusing to reset the database: {db_name} is under {PRODUCTION_DATA_DIR}, "
                "the Docker production volume."
            )

        if not yes:
            answer = input(
                f"This deletes ALL data in {db_name} and reloads the demo seeds. "
                "Type 'yes' to continue: "
            )
            if answer.strip().lower() != "yes":
                raise CommandError("Aborted, nothing was changed.")

        verbosity = options.get("verbosity", 1)
        call_command("flush", interactive=False, verbosity=verbosity)
        call_command("migrate", interactive=False, verbosity=verbosity)
        # flush also emptied the catalogs the migrations seeded; the demo data needs them.
        seed_catalog(ApplicationStatus, ApplicationSource, ApplicationStage)
        Profile.load()
        call_command("loaddata", "demo", verbosity=verbosity)
        self.stdout.write(self.style.SUCCESS(f"Development database reset: {db_name}"))
