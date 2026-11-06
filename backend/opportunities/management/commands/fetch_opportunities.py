from django.core.management.base import BaseCommand

from opportunities import service
from opportunities.models import FetchRun


class Command(BaseCommand):
    help = "Searches the job sources for new opportunities (the inbox's daily run)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--if-due",
            action="store_true",
            help="Scheduler mode: run only when the daily search is on, no run succeeded in the last interval and no retry backoff is pending.",
        )

    def handle(self, *args, if_due=False, **options):
        if if_due and not service.is_due():
            self.stdout.write("Not due: the daily search is off, already succeeded in this interval, or waits to retry.")
            return
        trigger = FetchRun.Trigger.SCHEDULED if if_due else FetchRun.Trigger.MANUAL
        try:
            run = service.fetch_opportunities(trigger)
        except service.RunInProgress:
            self.stdout.write("Not due: another search is running.")
            return
        line = (
            f"{run.fetched_count} fetched, {run.new_count} new, {run.filtered_count} filtered out, "
            f"{run.high_score_count} good matches."
        )
        if run.ok:
            self.stdout.write(f"Search OK: {line}")
        else:
            self.stdout.write(f"ERROR ({run.error_code}): {run.error} | {line}")
