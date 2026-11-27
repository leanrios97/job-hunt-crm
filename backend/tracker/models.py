import datetime as dt
import uuid
from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import IntegrityError, models, transaction
from django.db.models.functions import Coalesce
from django.utils import timezone


def local_today():
    """The user's calendar date (settings.TIME_ZONE), not the server's UTC date.

    The single source of "today" for due dates, staleness and note dates; also the default
    for date fields (a callable, so migrations reference it by path).
    """
    return timezone.localdate()


class TimestampedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Company(TimestampedModel):
    name = models.CharField(max_length=200, unique=True)
    website = models.URLField(blank=True)
    industry = models.CharField(max_length=120, blank=True)
    location = models.CharField(max_length=120, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["name"]
        verbose_name_plural = "companies"

    def __str__(self):
        return self.name


class Contact(TimestampedModel):
    class Level(models.TextChoices):
        """How much hiring say the person has; `role` keeps the exact title."""

        FOUNDER = "founder", "Founder"
        C_LEVEL = "c_level", "C-level"
        ENG_LEADER = "eng_leader", "Engineering leader"  # VP / Head / Director
        TECH_LEAD = "tech_lead", "Tech lead"
        RECRUITER = "recruiter", "Recruiter / talent"
        OTHER = "other", "Other"

    company = models.ForeignKey(
        Company, null=True, blank=True, on_delete=models.SET_NULL, related_name="contacts"
    )
    full_name = models.CharField(max_length=200)
    role = models.CharField("role / title", max_length=150, blank=True)
    level = models.CharField(
        max_length=20, choices=Level.choices, blank=True, default="", db_default=""
    )
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=50, blank=True)
    linkedin_url = models.URLField(blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["full_name"]

    def __str__(self):
        return self.full_name


# --- User-editable settings -------------------------------------------------


def default_stale_after_days():
    return settings.STALE_AFTER_DAYS


class AppSettings(models.Model):
    """Single-row table with the settings the user can change from the UI."""

    SINGLETON_PK = 1

    stale_after_days = models.PositiveSmallIntegerField(
        default=default_stale_after_days,
        validators=[MinValueValidator(1), MaxValueValidator(365)],
        help_text="Days without contact after which an active application is stale.",
    )

    class Meta:
        verbose_name = "app settings"
        verbose_name_plural = "app settings"

    def __str__(self):
        return "App settings"

    def save(self, *args, **kwargs):
        self.pk = self.SINGLETON_PK
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=cls.SINGLETON_PK)
        return obj

    @classmethod
    def current_stale_after_days(cls):
        return cls.load().stale_after_days


CATALOG_KEY_VALIDATOR = RegexValidator(
    r"^[a-z][a-z0-9_]*$",
    "Use lowercase letters, digits and underscores, starting with a letter.",
)


class CatalogItem(models.Model):
    """A user-editable option list entry (status, source or stage).

    Applications reference items by `key` (stable, never edited after creation) so the
    API, URL filters and fixtures keep speaking in keys. Exactly one item per catalog is
    the default for new applications, and the default is always active.
    """

    # Group used for ENGLISH_LABELS (and, in the UI, the `choices.*` translation keys).
    catalog_group = ""

    key = models.CharField(max_length=40, unique=True, validators=[CATALOG_KEY_VALIDATOR])
    # Blank means "use the translation for the key" (built-ins); any text overrides it.
    label = models.CharField(max_length=80, blank=True)
    order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False)

    class Meta:
        abstract = True
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["is_default"],
                condition=models.Q(is_default=True),
                name="%(app_label)s_%(class)s_single_default",
            )
        ]

    def __str__(self):
        from .catalog import ENGLISH_LABELS

        return self.label or ENGLISH_LABELS.get(self.catalog_group, {}).get(self.key, self.key)

    def _check_default_rules(self):
        """The default stays active and is only replaced, never unset, so one always exists."""
        if self.is_default and not self.is_active:
            raise ValidationError({"is_active": "The default item must stay active."})
        if not self.is_default and self.pk is not None:
            was_default = (
                type(self).objects.filter(pk=self.pk, is_default=True).exists()
            )
            if was_default:
                raise ValidationError(
                    {"is_default": "Mark another item as the default instead."}
                )

    def clean(self):
        super().clean()
        self._check_default_rules()

    def _clear_other_defaults(self):
        type(self).objects.filter(is_default=True).exclude(pk=self.pk).update(is_default=False)

    @transaction.atomic
    def save(self, *args, **kwargs):
        self._check_default_rules()
        if self.is_default:
            self._clear_other_defaults()
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.is_default:
            raise ValidationError(
                "This is the default for new applications. Make another item the default first."
            )
        return super().delete(*args, **kwargs)

    @classmethod
    def default_key(cls):
        return cls.objects.filter(is_default=True).values_list("key", flat=True).first()


class ApplicationStatus(CatalogItem):
    # Mirrors the badge tones in the frontend (lib/catalog.ts); keep both lists in sync.
    class Color(models.TextChoices):
        SLATE = "slate", "Slate"
        ZINC = "zinc", "Zinc"
        SKY = "sky", "Sky"
        INDIGO = "indigo", "Indigo"
        VIOLET = "violet", "Violet"
        TEAL = "teal", "Teal"
        EMERALD = "emerald", "Emerald"
        EMERALD_SOLID = "emerald_solid", "Emerald (solid)"
        AMBER = "amber", "Amber"
        ORANGE = "orange", "Orange"
        RED = "red", "Red"
        ROSE = "rose", "Rose"

    catalog_group = "status"

    color = models.CharField(max_length=20, choices=Color.choices, default=Color.SLATE)
    # The process is open, so silence means a follow-up is due (drives the stale rule).
    counts_as_active = models.BooleanField(default=False)
    # The process is over; the board lets these columns collapse.
    is_closed = models.BooleanField(default=False)

    class Meta(CatalogItem.Meta):
        verbose_name_plural = "application statuses"


class ApplicationSource(CatalogItem):
    catalog_group = "source"

    class Meta(CatalogItem.Meta):
        pass


class ApplicationStage(CatalogItem):
    catalog_group = "stage"

    class Meta(CatalogItem.Meta):
        pass


# --- Applications -----------------------------------------------------------


def stale_cutoff(today=None):
    """Latest reference date that makes an active application stale (configured days)."""
    today = today or local_today()
    return today - dt.timedelta(days=AppSettings.current_stale_after_days())


def reference_date_expression(prefix=""):
    """Day the silence counts from: the last contact, else the application date."""
    return Coalesce(f"{prefix}last_contact_at", f"{prefix}applied_at")


class JobApplicationQuerySet(models.QuerySet):
    def with_reference_date(self):
        return self.annotate(reference_date=reference_date_expression())

    def _stale_q(self):
        return models.Q(
            status__counts_as_active=True,
            reference_date__isnull=False,
            reference_date__lte=stale_cutoff(),
        )

    def stale(self):
        return self.with_reference_date().filter(self._stale_q())

    def not_stale(self):
        return self.with_reference_date().exclude(self._stale_q())

    def with_next_action(self):
        """Applications with a pending next step whose process is still open."""
        return self.exclude(next_action="").filter(
            next_action_due__isnull=False, status__is_closed=False
        )

    def next_action_due(self, today=None):
        """Open applications whose next step is due today or overdue."""
        return self.with_next_action().filter(next_action_due__lte=today or local_today())


class JobApplication(TimestampedModel):
    class Currency(models.TextChoices):
        ARS = "ARS", "ARS"
        USD = "USD", "USD"
        EUR = "EUR", "EUR"

    class SalaryPeriod(models.TextChoices):
        MONTHLY = "monthly", "Monthly"
        YEARLY = "yearly", "Yearly"
        HOURLY = "hourly", "Hourly"

    class WorkMode(models.TextChoices):
        REMOTE = "remote", "Remote"
        HYBRID = "hybrid", "Hybrid"
        ONSITE = "onsite", "On-site"

    class Seniority(models.TextChoices):
        JUNIOR = "junior", "Junior"
        SEMI_SENIOR = "semi_senior", "Semi-senior"
        SENIOR = "senior", "Senior"
        LEAD = "lead", "Lead"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="applications")
    position_title = models.CharField(max_length=200)
    job_url = models.URLField(max_length=500, blank=True)
    # Catalog FKs target the stable `key` and keep the original column names, so the
    # stored values are the same strings the old TextChoices held. They have no field
    # default (it would live in the migrations); save() fills in the catalog default.
    source = models.ForeignKey(
        ApplicationSource,
        to_field="key",
        db_column="source",
        on_delete=models.PROTECT,
        related_name="applications",
    )
    status = models.ForeignKey(
        ApplicationStatus,
        to_field="key",
        db_column="status",
        on_delete=models.PROTECT,
        related_name="applications",
    )
    stage_reached = models.ForeignKey(
        ApplicationStage,
        to_field="key",
        db_column="stage_reached",
        on_delete=models.PROTECT,
        related_name="applications",
    )
    applied_at = models.DateField(null=True, blank=True, default=local_today)
    last_contact_at = models.DateField(null=True, blank=True)
    # The user's own ask ("pretensión"), free text; the posting's range is below.
    salary_expectation = models.CharField(max_length=120, blank=True)
    # Posting data: what the job ad offers. Amounts need a currency (API-validated).
    salary_min = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(0)],
    )
    salary_max = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(0)],
    )
    # The text fields also carry a DB default so an older image, which does not know
    # these columns, can still INSERT rows into a migrated schema (safe rollbacks).
    salary_currency = models.CharField(
        max_length=3, choices=Currency.choices, blank=True, default="", db_default=""
    )
    salary_period = models.CharField(
        max_length=10, choices=SalaryPeriod.choices, blank=True, default="", db_default=""
    )
    work_mode = models.CharField(
        max_length=10, choices=WorkMode.choices, blank=True, default="", db_default=""
    )
    location = models.CharField(max_length=120, blank=True, default="", db_default="")
    seniority = models.CharField(
        max_length=20, choices=Seniority.choices, blank=True, default="", db_default=""
    )
    job_description = models.TextField(blank=True, default="", db_default="")
    contacts = models.ManyToManyField(Contact, blank=True, related_name="applications")
    cv_variant = models.ForeignKey(
        "resume.CVVariant",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="applications",
    )
    notes = models.TextField(blank=True)
    # One proactive reminder per application; both set or both empty (API-validated).
    next_action = models.CharField(max_length=200, blank=True)
    next_action_due = models.DateField(null=True, blank=True)

    objects = JobApplicationQuerySet.as_manager()

    class Meta:
        ordering = ["-applied_at", "-id"]

    # FK field name -> catalog model, for filling in defaults.
    CATALOG_FIELDS = {
        "status": ApplicationStatus,
        "source": ApplicationSource,
        "stage_reached": ApplicationStage,
    }

    def __str__(self):
        return f"{self.position_title} @ {self.company}"

    def save(self, *args, **kwargs):
        for field, model in self.CATALOG_FIELDS.items():
            if getattr(self, f"{field}_id") is None:
                setattr(self, f"{field}_id", model.default_key())
        super().save(*args, **kwargs)

    @property
    def days_since_last_contact(self):
        reference = self.last_contact_at or self.applied_at
        if reference is None:
            return None
        return (local_today() - reference).days

    @property
    def is_stale(self):
        return self.is_stale_after(AppSettings.current_stale_after_days())

    def is_stale_after(self, stale_after_days):
        days = self.days_since_last_contact
        return self.status.counts_as_active and days is not None and days >= stale_after_days

    @property
    def next_action_overdue(self):
        return self.next_action_due is not None and self.next_action_due < local_today()

    @property
    def next_action_due_today(self):
        return self.next_action_due == local_today()


class ApplicationEvent(TimestampedModel):
    class EventType(models.TextChoices):
        CV_SENT = "cv_sent", "CV sent"
        DATA_SHARED = "data_shared", "Personal data shared"
        EMAIL = "email", "Email"
        CALL = "call", "Call"
        INTERVIEW = "interview", "Interview"
        FOLLOW_UP = "follow_up", "Follow-up"
        RESPONSE_RECEIVED = "response_received", "Response received"
        REJECTION = "rejection", "Rejection"
        OFFER = "offer", "Offer"
        NOTE = "note", "Note"

    application = models.ForeignKey(
        JobApplication, on_delete=models.CASCADE, related_name="events"
    )
    contact = models.ForeignKey(
        Contact, null=True, blank=True, on_delete=models.SET_NULL, related_name="events"
    )
    date = models.DateField(default=local_today)
    event_type = models.CharField(max_length=30, choices=EventType.choices)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ["-date", "-id"]

    def __str__(self):
        return f"{self.get_event_type_display()} on {self.date:%d/%m/%Y}"

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        self._touch_application()

    def _touch_application(self):
        # Single UPDATE guarded by the condition, so an older event never moves the date back.
        JobApplication.objects.filter(pk=self.application_id).filter(
            models.Q(last_contact_at__isnull=True) | models.Q(last_contact_at__lt=self.date)
        ).update(last_contact_at=self.date)


# --- Attachments ------------------------------------------------------------


def attachment_path(instance, filename):
    """Generated, so a stored path never depends on what the user named the file."""
    extension = Path(filename).suffix.lower()
    return f"attachments/{timezone.now():%Y/%m}/{uuid.uuid4().hex}{extension}"


class AttachmentQuerySet(models.QuerySet):
    def visible(self):
        return self.filter(deleted_at__isnull=True)


class Attachment(TimestampedModel):
    """An uploaded file. Without an application it only belongs to a chat conversation."""

    application = models.ForeignKey(
        JobApplication,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="attachments",
    )
    file = models.FileField(upload_to=attachment_path, max_length=255)
    original_name = models.CharField(max_length=255)
    media_type = models.CharField(max_length=100)
    size = models.PositiveBigIntegerField()
    # Assistant threads replay a sent file on every request, and its bytes must not change
    # or the thread's thinking blocks become invalid: such a file is hidden, never removed.
    sent_to_assistant = models.BooleanField(default=False)
    deleted_at = models.DateTimeField(null=True, blank=True)

    objects = AttachmentQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return self.original_name

    def remove(self):
        """Hide the file, then drop it unless a conversation holds it.

        The row is hidden first because hidden rows cannot be claimed: from then on the
        flag read from the database is final, whatever this instance loaded earlier.
        """
        file = self.file
        with transaction.atomic():
            now = timezone.now()
            rows = type(self).objects.filter(pk=self.pk)
            rows.update(deleted_at=now, updated_at=now)
            in_a_conversation = rows.filter(sent_to_assistant=True).exists()
            if not in_a_conversation:
                rows.delete()
        if not in_a_conversation:
            file.delete(save=False)


# --- Prospects (cold outreach) ----------------------------------------------


class ProspectQuerySet(models.QuerySet):
    def with_next_action(self):
        """Open prospects with a pending, dated next step."""
        return (
            self.exclude(next_action="")
            .exclude(status=Prospect.Status.CLOSED)
            .filter(next_action_due__isnull=False)
        )

    def next_action_due(self, today=None):
        """Open prospects whose next step is due today or overdue."""
        return self.with_next_action().filter(next_action_due__lte=today or local_today())


class Prospect(TimestampedModel):
    """One outreach thread to one person at a company that has not published a posting.

    Segment, channel and status are fixed TextChoices, not Settings catalogs: the
    follow-up cadence and the metrics depend on these exact keys. Status only moves
    through the transitions in tracker/prospects.py.
    """

    class Segment(models.TextChoices):
        STARTUP = "startup", "Startup"
        AGENCY = "agency", "Agency"
        ABROAD = "abroad", "Abroad"

    class Channel(models.TextChoices):
        EMAIL = "email", "Email"
        LINKEDIN = "linkedin", "LinkedIn"
        X = "x", "X"
        CONTACT_FORM = "contact_form", "Contact form"
        OTHER = "other", "Other"

    class Language(models.TextChoices):
        ES = "es", "Spanish"
        EN_WRITTEN = "en_written", "English (written)"

    class Status(models.TextChoices):
        RESEARCHED = "researched", "Researched"
        SENT = "sent", "Sent"
        FOLLOW_UP_1 = "follow_up_1", "Follow-up 1"
        FOLLOW_UP_2 = "follow_up_2", "Follow-up 2"
        REPLIED = "replied", "Replied"
        CALL = "call", "Call"
        CLOSED = "closed", "Closed"

    class CloseReason(models.TextChoices):
        NO_REPLY = "no_reply", "No reply"
        NOT_NOW = "not_now", "Not now"
        NOT_INTERESTED = "not_interested", "Not interested"
        CONVERTED = "converted", "Converted"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="prospects")
    contact = models.ForeignKey(
        Contact, null=True, blank=True, on_delete=models.SET_NULL, related_name="prospects"
    )
    segment = models.CharField(max_length=20, choices=Segment.choices)
    channel = models.CharField(max_length=20, choices=Channel.choices)
    language = models.CharField(max_length=20, choices=Language.choices, default=Language.ES)
    hook = models.TextField(blank=True)
    message = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.RESEARCHED)
    # Required when closed, empty otherwise (DB-enforced below).
    close_reason = models.CharField(max_length=20, choices=CloseReason.choices, blank=True)
    sent_at = models.DateField(null=True, blank=True)
    follow_up_1_at = models.DateField(null=True, blank=True)
    follow_up_2_at = models.DateField(null=True, blank=True)
    next_action = models.CharField(max_length=200, blank=True)
    next_action_due = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True)
    application = models.OneToOneField(
        JobApplication,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="prospect",
    )

    objects = ProspectQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(status="closed") & ~models.Q(close_reason="")
                    | ~models.Q(status="closed") & models.Q(close_reason="")
                ),
                name="prospect_close_reason_iff_closed",
            )
        ]

    def __str__(self):
        who = f"{self.contact} @ " if self.contact_id else ""
        return f"{who}{self.company}"

    @property
    def next_action_overdue(self):
        return self.next_action_due is not None and self.next_action_due < local_today()

    @property
    def next_action_due_today(self):
        return self.next_action_due == local_today()


class ProspectEvent(TimestampedModel):
    """Timeline entry of a prospect. Same shape as ApplicationEvent, without its
    last_contact_at side effect: outreach never touches application staleness."""

    class EventType(models.TextChoices):
        SENT = "sent", "Message sent"
        FOLLOW_UP = "follow_up", "Follow-up"
        REPLY = "reply", "Reply received"
        CALL = "call", "Call"
        CLOSED = "closed", "Closed"
        CONVERTED = "converted", "Converted to application"
        NOTE = "note", "Note"

    prospect = models.ForeignKey(Prospect, on_delete=models.CASCADE, related_name="events")
    contact = models.ForeignKey(
        Contact, null=True, blank=True, on_delete=models.SET_NULL, related_name="prospect_events"
    )
    date = models.DateField(default=local_today)
    event_type = models.CharField(max_length=30, choices=EventType.choices)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ["-date", "-id"]

    def __str__(self):
        return f"{self.get_event_type_display()} on {self.date:%d/%m/%Y}"


def content_notifications():
    """The content module's notification rules (content/integrations/notifications.py), or
    None when that app is not installed. The only place tracker knows about it."""
    if apps.is_installed("content"):
        from content.integrations import notifications

        return notifications
    return None


CONTENT_KINDS = [
    "content_publication_due_today",
    "content_publication_overdue",
    "content_production_overdue",
]
# Kinds that point at no application or prospect (the constraint below allows each its own target).
NO_RECORD_TARGET_KINDS = ["new_opportunities", *CONTENT_KINDS]


class NotificationQuerySet(models.QuerySet):
    def visible(self):
        """Undismissed notifications whose condition still holds, per kind.

        - Stale: the application is still stale for the same silence. Registering contact
          or closing the application hides it.
        - Next action due: the application still has that same due date, a non-empty next
          step and an open status. Completing, clearing or moving the step hides it.
        - Prospect follow-up due: same rule as next action, for an open prospect.
        - New opportunities: for NEW_OPPORTUNITIES_VISIBLE_DAYS after the run that found them.

        Nothing touches the rows; the condition is re-evaluated on every read.
        """
        stale = models.Q(
            kind=Notification.Kind.STALE_APPLICATION,
            application__in=JobApplication.objects.stale(),
            reference_date=reference_date_expression("application__"),
        )
        next_action = models.Q(
            kind=Notification.Kind.NEXT_ACTION_DUE,
            application__in=JobApplication.objects.with_next_action(),
            reference_date=models.F("application__next_action_due"),
        )
        prospect = models.Q(
            kind=Notification.Kind.PROSPECT_FOLLOW_UP_DUE,
            prospect__in=Prospect.objects.with_next_action(),
            reference_date=models.F("prospect__next_action_due"),
        )
        opportunities = models.Q(
            kind=Notification.Kind.NEW_OPPORTUNITIES,
            reference_date__gte=local_today() - dt.timedelta(days=NEW_OPPORTUNITIES_VISIBLE_DAYS),
        )
        condition = stale | next_action | prospect | opportunities
        if content := content_notifications():
            condition |= content.visible_q()
        return self.filter(condition, dismissed_at__isnull=True)

    def unread(self):
        return self.filter(read_at__isnull=True)


class Notification(models.Model):
    class Kind(models.TextChoices):
        STALE_APPLICATION = "stale_application", "Stale application"
        NEXT_ACTION_DUE = "next_action_due", "Next action due"
        PROSPECT_FOLLOW_UP_DUE = "prospect_follow_up_due", "Prospect follow-up due"
        # Raised by the opportunities inbox; it points at the inbox, not at a record.
        NEW_OPPORTUNITIES = "new_opportunities", "New opportunities"
        # Raised by the content module (content/integrations/notifications.py); they point
        # at a content record through content_target_id, a weak reference with no foreign key.
        CONTENT_PUBLICATION_DUE_TODAY = "content_publication_due_today", "Content publication due today"
        CONTENT_PUBLICATION_OVERDUE = "content_publication_overdue", "Content publication overdue"
        CONTENT_PRODUCTION_OVERDUE = "content_production_overdue", "Content production overdue"

    # Exactly one target (DB-enforced): an application for the stale and next-action kinds,
    # a prospect for the prospect kind, none for new opportunities.
    application = models.ForeignKey(
        JobApplication,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    prospect = models.ForeignKey(
        Prospect, null=True, blank=True, on_delete=models.CASCADE, related_name="notifications"
    )
    kind = models.CharField(max_length=30, choices=Kind.choices, default=Kind.STALE_APPLICATION)
    # Stale: the application's reference date when generated. Next action and prospect
    # follow-up: the due date. New opportunities: the day of the run.
    reference_date = models.DateField()
    # New opportunities only: how many good matches the day's runs found.
    count = models.PositiveIntegerField(null=True, blank=True)
    # Content kinds only: the id of a content variant or piece (which one follows from
    # `kind`). Deliberately not a foreign key: tracker does not depend on the content app.
    content_target_id = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)
    dismissed_at = models.DateTimeField(null=True, blank=True)

    objects = NotificationQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=(
                    ~models.Q(kind__in=NO_RECORD_TARGET_KINDS)
                    & models.Q(content_target_id__isnull=True)
                    & (
                        models.Q(application__isnull=False, prospect__isnull=True)
                        | models.Q(application__isnull=True, prospect__isnull=False)
                    )
                    | models.Q(
                        kind="new_opportunities",
                        application__isnull=True,
                        prospect__isnull=True,
                        content_target_id__isnull=True,
                    )
                    | models.Q(
                        kind__in=CONTENT_KINDS,
                        application__isnull=True,
                        prospect__isnull=True,
                        content_target_id__isnull=False,
                    )
                ),
                name="notification_single_target",
            ),
            # Back the idempotency of sync_stale_notifications under concurrent requests.
            # `kind` is part of them, so both application kinds coexist for one date.
            # Prospect rows have a NULL application, and NULLs never collide in the first.
            models.UniqueConstraint(
                fields=["application", "kind", "reference_date"],
                condition=models.Q(dismissed_at__isnull=True),
                name="unique_open_notification",
            ),
            models.UniqueConstraint(
                fields=["prospect", "kind", "reference_date"],
                condition=models.Q(dismissed_at__isnull=True, prospect__isnull=False),
                name="unique_open_prospect_notification",
            ),
            models.UniqueConstraint(
                fields=["kind", "reference_date"],
                condition=models.Q(dismissed_at__isnull=True, kind="new_opportunities"),
                name="unique_open_opportunities_notification",
            ),
            models.UniqueConstraint(
                fields=["kind", "content_target_id", "reference_date"],
                condition=models.Q(dismissed_at__isnull=True, content_target_id__isnull=False),
                name="unique_open_content_notification",
            ),
        ]

    def __str__(self):
        target = self.application or self.prospect
        return f"{self.get_kind_display()}: {target if target else self.count}"

    def mark_read(self):
        if self.read_at is None:
            self.read_at = timezone.now()
            self.save(update_fields=["read_at"])

    def dismiss(self):
        if self.dismissed_at is None:
            self.dismissed_at = timezone.now()
            self.save(update_fields=["dismissed_at"])

    def is_due_again(self, reference_date, cutoff):
        """Whether a stale application whose latest notification is this one needs a new one."""
        if self.reference_date != reference_date:
            return True
        return self.dismissed_at is not None and timezone.localdate(self.dismissed_at) <= cutoff


# How long a "new opportunities" notification stays in the bell when nobody dismisses it.
NEW_OPPORTUNITIES_VISIBLE_DAYS = 7


@transaction.atomic
def notify_new_opportunities(count, today=None):
    """Adds `count` good matches to today's open "new opportunities" notification.

    One open row per day: a second run the same day raises its count (and marks it unread
    again). Returns the notification, or None when there is nothing to report.
    """
    if count <= 0:
        return None
    today = today or local_today()
    notification = _open_opportunities_notification(today)
    if notification is None:
        try:
            # A savepoint: a concurrent run that inserted first must not break the caller's
            # transaction. The unique_open_opportunities_notification constraint decides.
            with transaction.atomic():
                return Notification.objects.create(
                    kind=Notification.Kind.NEW_OPPORTUNITIES, reference_date=today, count=count
                )
        except IntegrityError:
            notification = _open_opportunities_notification(today)
            if notification is None:  # Dismissed in between: nothing left to add to.
                raise
    # One UPDATE, so a concurrent increment is never lost (no read-modify-write).
    Notification.objects.filter(pk=notification.pk).update(count=Coalesce("count", 0) + count, read_at=None)
    notification.refresh_from_db(fields=["count", "read_at"])
    return notification


def _open_opportunities_notification(today):
    return Notification.objects.filter(
        kind=Notification.Kind.NEW_OPPORTUNITIES, reference_date=today, dismissed_at__isnull=True
    ).first()


def sync_stale_notifications():
    """Create every notification that is due, of both kinds. Idempotent.

    The kinds are independent: a future next step does not suppress the stale alert.
    """
    created = (
        _sync_stale_application_notifications()
        + _sync_next_action_notifications()
        + _sync_prospect_notifications()
    )
    if content := content_notifications():
        created += content.sync()
    return created


def _sync_prospect_notifications():
    """One notification per (prospect, due date) once an open prospect's next step is due.

    Same rules as the application next action: dismissing is final for that due date.
    """
    kind = Notification.Kind.PROSPECT_FOLLOW_UP_DUE
    due_prospects = Prospect.objects.next_action_due()
    existing = set(
        Notification.objects.filter(kind=kind, prospect__in=due_prospects).values_list(
            "prospect_id", "reference_date"
        )
    )
    due = [
        Notification(prospect_id=pk, kind=kind, reference_date=due_date)
        for pk, due_date in due_prospects.values_list("pk", "next_action_due")
        if (pk, due_date) not in existing
    ]
    Notification.objects.bulk_create(due, ignore_conflicts=True)
    return len(due)


def _sync_next_action_notifications():
    """One notification per (application, due date) once an open next step is due.

    Dismissing it is final for that due date; moving the date creates a new one.
    """
    kind = Notification.Kind.NEXT_ACTION_DUE
    due_apps = JobApplication.objects.next_action_due()
    existing = set(
        Notification.objects.filter(kind=kind, application__in=due_apps).values_list(
            "application_id", "reference_date"
        )
    )
    due = [
        Notification(application_id=pk, kind=kind, reference_date=due_date)
        for pk, due_date in due_apps.values_list("pk", "next_action_due")
        if (pk, due_date) not in existing
    ]
    Notification.objects.bulk_create(due, ignore_conflicts=True)
    return len(due)


def _sync_stale_application_notifications():
    """Create the notifications that are due for stale applications.

    A stale application gets a new notification when it has none, when its reference date
    moved since the latest one (contact happened, then silence again), or when the latest one
    was dismissed a full stale period ago and the application is still stale. The stale
    period is the configured AppSettings.stale_after_days.
    """
    cutoff = stale_cutoff()
    kind = Notification.Kind.STALE_APPLICATION
    stale_apps = JobApplication.objects.stale().values_list("pk", "reference_date")

    latest = {}
    for notification in Notification.objects.filter(
        kind=kind, application__in=JobApplication.objects.stale()
    ).order_by("application_id", "-created_at", "-id"):
        latest.setdefault(notification.application_id, notification)

    due = []
    for pk, reference_date in stale_apps:
        previous = latest.get(pk)
        if previous is None or previous.is_due_again(reference_date, cutoff):
            due.append(Notification(application_id=pk, kind=kind, reference_date=reference_date))
    Notification.objects.bulk_create(due, ignore_conflicts=True)
    return len(due)
