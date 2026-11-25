from django.core.management.base import BaseCommand

from opportunities import service
from opportunities.models import FetchRun


class Command(BaseCommand):
    help = "Searches the job sources for new opportunities (the inbox's daily run)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--if-due",
            action="store_true",
            help=(
                "Scheduler mode: each source runs only when the daily search is on, it has not succeeded in the "
                "last interval and no retry backoff is pending. Get on Board, LinkedIn jobs and LinkedIn posts are judged separately."
            ),
        )

    def handle(self, *args, if_due=False, **options):
        if if_due:
            getonboard_run, linkedin_run, posts_run = service.fetch_due()
            if getonboard_run is None and linkedin_run is None and posts_run is None:
                self.stdout.write(
                    "Not due: the daily search is off, already succeeded in this interval, or waits to retry."
                )
                return
        else:
            try:
                getonboard_run, outcomes = service.search(FetchRun.Trigger.MANUAL)
                linkedin_run, posts_run = self._latest(outcomes, "linkedin"), self._latest(outcomes, "linkedin_post")
            except service.RunInProgress:
                self.stdout.write("Not due: another search is running.")
                return
        if getonboard_run is not None:
            self._report("Search", getonboard_run)
        if linkedin_run is not None:
            self._report("LinkedIn", linkedin_run)
        if posts_run is not None:
            self._report("LinkedIn posts", posts_run)

    @staticmethod
    def _latest(outcomes, source):
        """The FetchRun of a source that ran in this manual search (None when it was skipped)."""
        if not any(o["source"] == source and o["status"] != "skipped" for o in outcomes):
            return None
        return FetchRun.objects.filter(source=source).order_by("-started_at", "-id").first()

    def _report(self, name, run):
        # "fetched" is FetchRun.fetched_count: what the source really returned. What Apify billed for
        # the run (billed_items, the credit guard's figure) is in the admin's FetchRun list.
        line = (
            f"{run.fetched_count} fetched, {run.new_count} new, {run.filtered_count} filtered out, "
            f"{run.high_score_count} good matches."
        )
        if run.ok:
            self.stdout.write(f"{name} OK: {line}")
        elif name == "Search":
            self.stdout.write(f"ERROR ({run.error_code}): {run.error} | {line}")
        else:
            self.stdout.write(f"{name} ERROR ({run.error_code}): {run.error} | {line}")
