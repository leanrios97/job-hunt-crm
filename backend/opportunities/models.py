import datetime as dt

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.db.models.functions import Coalesce
from django.utils import timezone

from tracker.models import JobApplication

from . import tunables

SCORE_VALIDATORS = [MinValueValidator(0), MaxValueValidator(100)]


def max_age_days(prefs=None):
    """The recency window in days: the preferences' override, else settings.OPPORTUNITY_MAX_AGE_DAYS
    (7 by default). See tunables."""
    return tunables.effective("max_age_days", prefs)


def recency_cutoff(now=None, days=None):
    """The oldest effective date still inside the recency window: `now` minus the window (`days`
    when the caller already read it, to avoid one query per call in a loop)."""
    return (now or timezone.now()) - dt.timedelta(days=max_age_days() if days is None else days)


class OpportunityQuerySet(models.QuerySet):
    def visible(self, now=None):
        """The rows the inbox shows: recent ones, plus every applied or application-linked one.

        A row is recent when its effective date, Coalesce(published_at, fetched_at), is not
        older than `recency_cutoff(now)`. The boundary is inclusive: a row exactly the window
        old is still visible. Hidden rows are kept (never deleted) and still deduplicate
        later fetches. The list and the summary counts both go through this method.
        """
        return self.annotate(_effective_date=Coalesce("published_at", "fetched_at")).filter(
            Q(_effective_date__gte=recency_cutoff(now))
            | Q(status=Opportunity.Status.APPLIED)
            | Q(application__isnull=False)
        )


class Source(models.TextChoices):
    GETONBOARD = "getonboard", "Get on Board"
    LINKEDIN = "linkedin", "LinkedIn"
    # Hiring posts (not job ads) found on LinkedIn through Apify.
    LINKEDIN_POST = "linkedin_post", "LinkedIn posts"


MAX_ENGLISH_CHOICES = [
    ("any", "Any (no filter)"), ("none", "No English"),
    ("A1", "A1"), ("A2", "A2"), ("B1", "B1"), ("B2", "B2"), ("C1", "C1"), ("C2", "C2"),
]
UNSPECIFIED_CHOICES = [("allow", "Allow"), ("reject", "Reject")]
# The level a posting REQUIRES: "" not analyzed, "none" no requirement, "unspecified" English
# required without a level.
ENGLISH_LEVEL_CHOICES = [
    ("", "Not analyzed"), ("none", "No English required"), ("unspecified", "Required, level not stated"),
    ("A1", "A1"), ("A2", "A2"), ("B1", "B1"), ("B2", "B2"), ("C1", "C1"), ("C2", "C2"),
]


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
    # LinkedIn post search queries (boolean syntax, each at most 500 chars); empty means "derive
    # them from the keywords".
    post_queries = models.JSONField(default=list, blank=True)
    # The scheduler's daily run; "Search now" works either way.
    enabled = models.BooleanField(default=True)
    # Exclusion rules (see rules.py). Postings whose REQUIRED English level (english.py) is above
    # this one are rejected: "any" is no filter, "none" rejects every posting that asks for English.
    max_english_level = models.CharField(max_length=4, choices=MAX_ENGLISH_CHOICES, default="any", db_default="any")
    # What to do with a posting that requires English but states no level.
    english_unspecified = models.CharField(max_length=6, choices=UNSPECIFIED_CHOICES, default="allow", db_default="allow")
    # Phrases (title or text) and company names that reject a posting; case, accent and whitespace
    # insensitive. Lists of strings.
    blocked_phrases = models.JSONField(default=list, blank=True, db_default=[])
    blocked_companies = models.JSONField(default=list, blank=True, db_default=[])
    # Runtime overrides of env defaults (see tunables.py); null means "use the env default".
    max_age_days = models.PositiveSmallIntegerField(null=True, blank=True)
    jobs_limit_per_keyword = models.PositiveSmallIntegerField(null=True, blank=True)
    max_keywords_per_run = models.PositiveSmallIntegerField(null=True, blank=True)
    posts_per_query = models.PositiveSmallIntegerField(null=True, blank=True)
    posts_max_queries = models.PositiveSmallIntegerField(null=True, blank=True)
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

    @classmethod
    def peek(cls):
        """The stored preferences, or an UNSAVED default instance when there is no row: reads never
        write (the GET endpoints and `visible()` use this one)."""
        return cls.objects.filter(pk=cls.SINGLETON_PK).first() or cls(pk=cls.SINGLETON_PK)


class Opportunity(models.Model):
    """One posting from a source. Dismissed rows are kept so the posting never comes back."""

    class Status(models.TextChoices):
        NEW = "new", "New"
        SAVED = "saved", "Saved"
        DISMISSED = "dismissed", "Dismissed"
        APPLIED = "applied", "Applied"

    class Kind(models.TextChoices):
        JOB = "job", "Job"
        POST = "post", "Post"

    class ContactChannel(models.TextChoices):
        EMAIL = "email", "Email"
        DM = "dm", "Direct message"
        LINK = "link", "Link"
        FORM = "form", "Form"
        UNKNOWN = "unknown", "Unknown"

    class DismissCategory(models.TextChoices):
        """Why a row was dismissed, as a closed list the dismissals dashboard can count. The
        automatic paths map their reason code (dismissals.CATEGORY_OF_REASON); the user picks one."""

        ENGLISH = "english", "English required"
        LOCATION = "location", "Location"
        SENIORITY = "seniority", "Seniority"
        STACK = "stack", "Tech stack"
        WORK_MODE = "work_mode", "Work mode"
        SALARY = "salary", "Salary"
        # The preference filters rejected it once the model read it (filtered_after_analysis) and no
        # specific filter failure is known (dismiss_filters empty): otherwise the failed filter's own
        # category (location, work_mode, seniority, salary) is used.
        LOW_MATCH = "low_match", "Low match"
        NOT_HIRING = "not_hiring", "Not hiring"
        # The posting was withdrawn or deleted by its publisher.
        REMOVED = "removed", "Posting removed"
        OTHER = "other", "Other"

    source =models.CharField(max_length=20, choices=Source.choices)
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
    # The detail of a dismissal: the automatic reason code (english_required, not_hiring, ...) or
    # the note the user typed. `dismiss_category` is the closed category the dashboard counts and
    # `dismissed_at` when it happened; all three are cleared when the row leaves "dismissed".
    dismiss_reason = models.CharField(max_length=300, blank=True)
    dismiss_category = models.CharField(
        max_length=20, choices=DismissCategory.choices, blank=True, default="", db_default=""
    )
    dismissed_at = models.DateTimeField(null=True, blank=True)
    # The preference filters that rejected the row (matching.filter_failures), in priority order:
    # [{"filter": "work_mode", "expected": ["remote"], "found": "onsite"}, ...]. Empty unless a filter
    # dismissed it; cleared with the other dismissal fields. Not `reasons`: those explain the score.
    dismiss_filters = models.JSONField(default=list, blank=True, db_default=[])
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
    # Posts only: when the model finished reading the post (role, company, contact), even if it
    # returned an empty summary. Null means it still waits for its extraction.
    extracted_at = models.DateTimeField(null=True, blank=True)
    # A job ad, or a recruiter's hiring post (then the fields below describe its author and how
    # to apply; all of it is untrusted text, shown as text only). Never stores the avatar.
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.JOB, db_index=True)
    author_name = models.CharField(max_length=200, blank=True)
    author_headline = models.CharField(max_length=300, blank=True)
    author_url = models.URLField(max_length=500, blank=True)
    contact_channel = models.CharField(max_length=10, choices=ContactChannel.choices, default=ContactChannel.UNKNOWN)
    # An email or a link that appears literally in the post; empty for dm and unknown.
    contact_value = models.CharField(max_length=300, blank=True)
    # The English level the posting REQUIRES (english.py); "" until it was analyzed.
    english_level = models.CharField(max_length=11, choices=ENGLISH_LEVEL_CHOICES, blank=True, default="", db_default="")
    # Set when the user restores a row the rules (or anything else) dismissed: the exclusion rules
    # never judge it again, so a restore sticks through later runs and analyses.
    rules_exempt = models.BooleanField(default=False, db_default=False)
    # Why an exclusion rule dismissed the row, in the posting's own words (see rules.explain): the
    # English clause with the level, the blocked phrase or the company. At most 240 characters;
    # empty when no rule dismissed it and cleared on restore.
    rule_evidence = models.CharField(max_length=240, blank=True, default="", db_default="")
    fetched_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    objects = OpportunityQuerySet.as_manager()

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
    # What the source really handed over. Get on Board: distinct postings within the recency window
    # (older ones are dropped before counting). LinkedIn jobs and posts: the items Apify returned,
    # before any filtering; never a charge for a run that returned nothing. It says whether the
    # run produced anything ("partial success is success"); it is NOT what Apify bills.
    fetched_count = models.PositiveIntegerField(default=0)
    # What Apify bills for this run (the credit guard reads this, never fetched_count): the items
    # returned on success, the requested maximum when a run that started failed, timed out or
    # raised, and that same maximum as a provisional value from the moment the run starts (so a
    # killed process still leaves its spend recorded). Always 0 for Get on Board.
    billed_items = models.PositiveIntegerField(default=0)
    # Then: stored as new / dropped by the filters.
    new_count = models.PositiveIntegerField(default=0)
    filtered_count = models.PositiveIntegerField(default=0)
    # How many of the filtered postings each exclusion rule rejected: {"english_required": 2, ...}.
    rejected_by_rule = models.JSONField(default=dict, blank=True, db_default={})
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
