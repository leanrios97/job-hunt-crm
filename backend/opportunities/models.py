from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from tracker.models import JobApplication

SCORE_VALIDATORS = [MinValueValidator(0), MaxValueValidator(100)]


class Source(models.TextChoices):
    GETONBOARD = "getonboard", "Get on Board"


class SearchPreferences(models.Model):
    """Singleton (pk=1): what the daily search asks for and how postings are filtered."""

    SINGLETON_PK = 1

    # Each keyword is one search query against every source.
    keywords = models.JSONField(default=list, blank=True)
    # Subset of JobApplication.WorkMode; empty means any.
    work_modes = models.JSONField(default=list, blank=True)
    # Subset of matching.GEOGRAPHY (country slugs and "latam"); empty means anywhere.
    countries = models.JSONField(default=list, blank=True)
    # Monthly gross USD. Postings without a salary are kept.
    min_salary_usd = models.PositiveIntegerField(null=True, blank=True)
    # Subset of JobApplication.Seniority; empty means any.
    seniorities = models.JSONField(default=list, blank=True)
    # The scheduler's daily run; "Search now" works either way.
    enabled = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "search preferences"
        verbose_name_plural = "search preferences"

    def __str__(self):
        return "Search preferences"

    def save(self, *args, **kwargs):
        self.pk = self.SINGLETON_PK
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=cls.SINGLETON_PK)
        return obj


class Opportunity(models.Model):
    """One posting from a source. Dismissed rows are kept so the posting never comes back."""

    class Status(models.TextChoices):
        NEW = "new", "New"
        SAVED = "saved", "Saved"
        DISMISSED = "dismissed", "Dismissed"
        APPLIED = "applied", "Applied"

    source = models.CharField(max_length=20, choices=Source.choices)
    external_id = models.CharField(max_length=255)
    url = models.URLField(max_length=500)
    title = models.CharField(max_length=300)
    company_name = models.CharField(max_length=200, blank=True)
    # Plain text with line breaks, converted from the source's HTML (never stored as HTML).
    description = models.TextField(blank=True)
    salary_min = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    salary_max = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    salary_currency = models.CharField(max_length=3, choices=JobApplication.Currency.choices, blank=True)
    salary_period = models.CharField(max_length=10, choices=JobApplication.SalaryPeriod.choices, blank=True)
    work_mode = models.CharField(max_length=10, choices=JobApplication.WorkMode.choices, blank=True)
    # Where: the countries or regions a remote posting is open to, or the city of an office.
    location = models.CharField(max_length=200, blank=True)
    # Country slugs ("argentina") and region slugs ("south_america") the posting names.
    countries = models.JSONField(default=list, blank=True)
    seniority = models.CharField(max_length=20, choices=JobApplication.Seniority.choices, blank=True)
    tags = models.JSONField(default=list, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    applications_count = models.PositiveIntegerField(null=True, blank=True)
    # Rule-based fit, 0-100, and why: [{"code": ..., "params": {...}}], translated by the UI.
    score = models.PositiveSmallIntegerField(default=0, validators=SCORE_VALIDATORS)
    reasons = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.NEW)
    dismiss_reason = models.CharField(max_length=300, blank=True)
    application = models.ForeignKey(
        JobApplication, null=True, blank=True, on_delete=models.SET_NULL, related_name="opportunities"
    )
    # On-demand Claude analysis. The summary, strengths and gaps are user-facing Spanish text.
    ai_score = models.PositiveSmallIntegerField(null=True, blank=True, validators=SCORE_VALIDATORS)
    ai_summary = models.TextField(blank=True)
    ai_strengths = models.JSONField(default=list, blank=True)
    ai_gaps = models.JSONField(default=list, blank=True)
    ai_model = models.CharField(max_length=100, blank=True)
    # What the analysis cost when it ran (display only; the usage reports price it anew).
    ai_cost_usd = models.DecimalField(max_digits=12, decimal_places=6, null=True, blank=True)
    ai_analyzed_at = models.DateTimeField(null=True, blank=True)
    fetched_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-score", "-published_at", "-id"]
        verbose_name_plural = "opportunities"
        constraints = [
            models.UniqueConstraint(fields=["source", "external_id"], name="unique_opportunity_per_source"),
        ]
        indexes = [models.Index(fields=["status", "-score"])]

    def __str__(self):
        return f"{self.title} @ {self.company_name or '?'}"


class FetchRun(models.Model):
    """One search run (daily or "Search now"), so the inbox can show when it last ran."""

    class Trigger(models.TextChoices):
        MANUAL = "manual", "Manual"
        SCHEDULED = "scheduled", "Scheduled"

    class ErrorCode(models.TextChoices):
        NO_KEYWORDS = "no_keywords", "No keywords"
        SOURCE_ERROR = "source_error", "Source error"
        TIME_BUDGET = "time_budget", "Time budget reached"
        UNEXPECTED = "unexpected", "Unexpected error"
        # Still open RUN_STALE_MINUTES after it started: its process died mid-way.
        STALE = "stale", "Stopped before finishing"
        # HTTP 429: the run stopped at once; `retry_at` says when the scheduler may try again.
        RATE_LIMITED = "rate_limited", "Rate limited"

    source = models.CharField(max_length=20, choices=Source.choices, default=Source.GETONBOARD)
    trigger = models.CharField(max_length=10, choices=Trigger.choices, default=Trigger.MANUAL)
    started_at = models.DateTimeField(default=timezone.now)
    finished_at = models.DateTimeField(null=True, blank=True)
    ok = models.BooleanField(default=False)
    # Distinct postings the source returned / stored as new / dropped by the filters.
    fetched_count = models.PositiveIntegerField(default=0)
    new_count = models.PositiveIntegerField(default=0)
    filtered_count = models.PositiveIntegerField(default=0)
    # New postings at or above the notification threshold.
    high_score_count = models.PositiveIntegerField(default=0)
    error_code = models.CharField(max_length=20, choices=ErrorCode.choices, blank=True)
    # English detail for the log and the UI tooltip (e.g. "python: HTTP 429").
    error = models.TextField(blank=True)
    # Rate limited runs only: the scheduler does not try again before this.
    retry_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-started_at", "-id"]
        constraints = [
            # The run lock: starting a run is inserting its open row, so two runs of one
            # source can never overlap (SQLite has no SELECT ... FOR UPDATE).
            models.UniqueConstraint(
                fields=["source"], condition=models.Q(finished_at__isnull=True), name="one_open_run_per_source"
            ),
        ]

    def __str__(self):
        return f"{self.source} run at {self.started_at:%Y-%m-%d %H:%M}"


class Lease(models.Model):
    """A named lock that expires on its own (SQLite has no row locks).

    Holding it is having its row: acquiring inserts it, and the unique name makes a second
    insert fail. A holder that dies without releasing it stops blocking at `expires_at`.
    Used to run one Claude analysis at a time, so the daily cap check cannot be raced.
    """

    name = models.CharField(max_length=50, unique=True)
    token = models.CharField(max_length=32)
    expires_at = models.DateTimeField()

    def __str__(self):
        return f"{self.name} until {self.expires_at:%Y-%m-%d %H:%M:%S}"
