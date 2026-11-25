from django.core.exceptions import ValidationError
from django.db import models


class ContentProject(models.Model):
    """A niche. Root of everything else in the content module."""

    name = models.CharField(max_length=200, unique=True)
    description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Account(models.Model):
    class Platform(models.TextChoices):
        INSTAGRAM = "instagram", "Instagram"
        TIKTOK = "tiktok", "TikTok"
        YOUTUBE = "youtube", "YouTube"
        LINKEDIN = "linkedin", "LinkedIn"
        X = "x", "X"
        OTHER = "other", "Other"

    project = models.ForeignKey(ContentProject, on_delete=models.CASCADE, related_name="accounts")
    platform = models.CharField(max_length=20, choices=Platform.choices)
    handle = models.CharField(max_length=200)
    url = models.URLField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["project__name", "platform", "handle"]
        constraints = [
            models.UniqueConstraint(
                fields=["project", "platform", "handle"], name="content_account_unique"
            )
        ]

    def __str__(self):
        return f"{self.platform}:{self.handle}"


class Topic(models.Model):
    """A subject within a project, used to track what has already been covered."""

    project = models.ForeignKey(ContentProject, on_delete=models.CASCADE, related_name="topics")
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["project", "name"], name="content_topic_unique")
        ]

    def __str__(self):
        return self.name


def _validate_topic_project(project_id, topic):
    """Return an errors dict if `topic` belongs to a different project."""
    if topic is not None and project_id and topic.project_id != project_id:
        return {"topic": "The topic must belong to the same project."}
    return {}


class Piece(models.Model):
    """A master piece of content that can have several platform variants."""

    class Format(models.TextChoices):
        REEL = "reel", "Reel"
        PHOTO = "photo", "Photo"

    project = models.ForeignKey(ContentProject, on_delete=models.CASCADE, related_name="pieces")
    topic = models.ForeignKey(
        Topic, null=True, blank=True, on_delete=models.SET_NULL, related_name="pieces"
    )
    format = models.CharField(max_length=10, choices=Format.choices, default=Format.REEL)
    title = models.CharField(max_length=300)
    description = models.TextField(blank=True)
    language = models.CharField(max_length=10, default="es")
    production_date = models.DateField(null=True, blank=True)
    production_done = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return self.title

    def clean(self):
        errors = _validate_topic_project(self.project_id, self.topic)
        if errors:
            raise ValidationError(errors)


class Idea(models.Model):
    """A content idea that can be accepted, discarded or converted into a piece."""

    class Status(models.TextChoices):
        PROPOSED = "proposed", "Proposed"
        ACCEPTED = "accepted", "Accepted"
        DISCARDED = "discarded", "Discarded"
        CONVERTED = "converted", "Converted"

    class Source(models.TextChoices):
        MANUAL = "manual", "Manual"
        AI = "ai", "AI"

    project = models.ForeignKey(ContentProject, on_delete=models.CASCADE, related_name="ideas")
    topic = models.ForeignKey(
        Topic, null=True, blank=True, on_delete=models.SET_NULL, related_name="ideas"
    )
    title = models.CharField(max_length=300)
    description = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PROPOSED)
    source = models.CharField(max_length=20, choices=Source.choices, default=Source.MANUAL)
    converted_piece = models.OneToOneField(
        Piece, null=True, blank=True, on_delete=models.SET_NULL, related_name="source_idea"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return self.title

    def clean(self):
        errors = _validate_topic_project(self.project_id, self.topic)
        if errors:
            raise ValidationError(errors)


class PlatformVariant(models.Model):
    """One publication of a piece on one account."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SCHEDULED = "scheduled", "Scheduled"
        PUBLISHED = "published", "Published"

    piece = models.ForeignKey(Piece, on_delete=models.CASCADE, related_name="variants")
    account = models.ForeignKey(Account, on_delete=models.CASCADE, related_name="variants")
    caption = models.TextField(blank=True)
    url = models.URLField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    scheduled_at = models.DateTimeField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["piece", "account"], name="content_variant_unique")
        ]

    def __str__(self):
        return f"{self.piece_id}@{self.account_id} ({self.status})"

    def clean(self):
        errors = {}
        if self.piece_id and self.account_id and self.piece.project_id != self.account.project_id:
            errors["account"] = "The account must belong to the same project as the piece."
        if self.status == self.Status.PUBLISHED and not self.published_at:
            errors["published_at"] = "A published variant requires a publication date."
        if self.status == self.Status.SCHEDULED and not self.scheduled_at:
            errors["scheduled_at"] = "A scheduled variant requires a scheduled date."
        if errors:
            raise ValidationError(errors)


class MetricSnapshot(models.Model):
    """Manually entered counters for a variant on a given date."""

    variant = models.ForeignKey(PlatformVariant, on_delete=models.CASCADE, related_name="metrics")
    date = models.DateField()
    views = models.PositiveIntegerField(default=0)
    likes = models.PositiveIntegerField(default=0)
    comments = models.PositiveIntegerField(default=0)
    saves = models.PositiveIntegerField(default=0)
    shares = models.PositiveIntegerField(default=0)
    clicks = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-date", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["variant", "date"], name="content_metric_unique")
        ]

    def __str__(self):
        return f"{self.variant_id} {self.date}"
