from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone

MODEL_MAX_LENGTH = 100
THREAD_ID_MAX_LENGTH = 64
PRICE_DIGITS = 12
PRICE_DECIMALS = 6
CURRENCY = "USD"
# The API's iteration type of a plain request (no fallback, compaction or advisor).
DEFAULT_KIND = "message"
# Stored when a call reports no model id.
UNKNOWN_MODEL = "unknown"

# Token field of a UsageRecord -> price field of a ModelPrice (USD per million tokens).
TOKEN_PRICE_FIELDS = {
    "input_tokens": "input_per_mtok",
    "output_tokens": "output_per_mtok",
    "cache_creation_5m_input_tokens": "cache_write_5m_per_mtok",
    "cache_creation_1h_input_tokens": "cache_write_1h_per_mtok",
    "cache_read_input_tokens": "cache_read_per_mtok",
}
TOKEN_FIELDS = tuple(TOKEN_PRICE_FIELDS)
PRICE_FIELDS = tuple(TOKEN_PRICE_FIELDS.values())


class UsageRecord(models.Model):
    """The tokens one billed model attempt used. Cost is derived from ModelPrice on read."""

    created_at = models.DateTimeField(default=timezone.now, db_index=True)
    model = models.CharField(max_length=MODEL_MAX_LENGTH)
    # The API's iteration type: message, fallback_message, compaction, advisor_message.
    kind = models.CharField(max_length=32, default=DEFAULT_KIND)
    input_tokens = models.PositiveBigIntegerField(default=0)
    output_tokens = models.PositiveBigIntegerField(default=0)
    cache_creation_5m_input_tokens = models.PositiveBigIntegerField(default=0)
    cache_creation_1h_input_tokens = models.PositiveBigIntegerField(default=0)
    cache_read_input_tokens = models.PositiveBigIntegerField(default=0)
    # The assistant thread; kept when its conversation is deleted.
    thread_id = models.CharField(max_length=THREAD_ID_MAX_LENGTH, blank=True, db_index=True)
    conversation = models.ForeignKey(
        "assistant.Conversation",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="usage_records",
    )

    class Meta:
        ordering = ["-created_at", "-id"]

    @property
    def cache_creation_input_tokens(self):
        return self.cache_creation_5m_input_tokens + self.cache_creation_1h_input_tokens

    def __str__(self):
        return f"{self.model} @ {self.created_at:%Y-%m-%d %H:%M}"


def _price_field(label):
    return models.DecimalField(
        label,
        max_digits=PRICE_DIGITS,
        decimal_places=PRICE_DECIMALS,
        validators=[MinValueValidator(0)],
    )


class ModelPrice(models.Model):
    """One version of a model's prices in USD per million tokens.

    Never edited: a price change is a new row. A record is priced with the row of its
    model that has the greatest effective_from <= the record's created_at.
    """

    class Source(models.TextChoices):
        SEED = "seed", "Seed"
        MANUAL = "manual", "Manual"
        WEB = "web", "Web"

    model = models.CharField(max_length=MODEL_MAX_LENGTH)
    input_per_mtok = _price_field("input")
    output_per_mtok = _price_field("output")
    cache_write_5m_per_mtok = _price_field("5-minute cache write")
    cache_write_1h_per_mtok = _price_field("1-hour cache write")
    cache_read_per_mtok = _price_field("cache read")
    currency = models.CharField(max_length=3, default=CURRENCY)
    effective_from = models.DateTimeField(default=timezone.now)
    source = models.CharField(max_length=16, choices=Source.choices, default=Source.MANUAL)
    source_url = models.URLField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["model", "-effective_from", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["model", "effective_from"], name="unique_price_version"),
        ]

    def __str__(self):
        return f"{self.model} from {self.effective_from:%Y-%m-%d}"
