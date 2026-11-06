import re

from django.db import transaction
from django.db.models import Max
from rest_framework import serializers

from . import attachments
from .catalog import BUILTIN_SOURCES, BUILTIN_STAGES, BUILTIN_STATUSES
from .models import (
    AppSettings,
    Attachment,
    ApplicationEvent,
    ApplicationSource,
    ApplicationStage,
    ApplicationStatus,
    Company,
    Contact,
    JobApplication,
    Notification,
    Prospect,
    ProspectEvent,
    local_today,
)


class CompanySerializer(serializers.ModelSerializer):
    application_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = Company
        fields = [
            "id", "name", "website", "industry", "location", "notes",
            "application_count", "created_at", "updated_at",
        ]


class ContactSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", read_only=True, default=None)

    class Meta:
        model = Contact
        fields = [
            "id", "company", "company_name", "full_name", "role", "email", "phone",
            "linkedin_url", "notes", "created_at", "updated_at",
        ]


class ContactSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Contact
        fields = ["id", "full_name", "role", "email"]


# --- Catalogs (Settings) ----------------------------------------------------


BUILTIN_KEYS = {
    ApplicationStatus: {item["key"] for item in BUILTIN_STATUSES},
    ApplicationSource: {item["key"] for item in BUILTIN_SOURCES},
    ApplicationStage: {item["key"] for item in BUILTIN_STAGES},
}

KEY_MAX_BASE = 36  # leaves room for a "_NN" suffix within the 40-char key


def unique_key_from_label(model, label):
    base = re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_") or "item"
    if not base[0].isalpha():
        base = f"item_{base}"
    base = base[:KEY_MAX_BASE].rstrip("_")
    key, n = base, 1
    while model.objects.filter(key=key).exists():
        n += 1
        key = f"{base}_{n}"
    return key


class CatalogItemSerializer(serializers.ModelSerializer):
    """Shared rules for statuses, sources and stages.

    - `key` is optional on create (derived from the label) and read-only afterwards.
    - A label is required, except that built-ins may clear theirs to fall back to the
      UI translation for their key.
    - The default item stays active; it changes by marking another item as default.
    """

    usage_count = serializers.IntegerField(read_only=True)

    class Meta:
        fields = ["id", "key", "label", "order", "is_active", "is_default", "usage_count"]
        read_only_fields = ["order"]
        extra_kwargs = {
            "key": {"required": False},
            "label": {"required": False},
            # The single-default constraint is kept by CatalogItem.save(), which clears the
            # previous default, so DRF must not reject a second `true` up front.
            "is_default": {"validators": []},
        }

    def get_fields(self):
        fields = super().get_fields()
        if self.instance is not None:
            fields["key"].read_only = True
        return fields

    def validate_label(self, value):
        value = value.strip()
        if value:
            return value
        if self.instance is not None and self.instance.key in BUILTIN_KEYS[self.Meta.model]:
            return value
        raise serializers.ValidationError("A label is required.")

    def validate(self, attrs):
        instance = self.instance
        if instance is None and not attrs.get("label"):
            raise serializers.ValidationError({"label": "A label is required."})

        was_default = bool(instance and instance.is_default)
        is_default = attrs.get("is_default", was_default)
        is_active = attrs.get("is_active", instance.is_active if instance else True)
        if was_default and not is_default:
            raise serializers.ValidationError(
                {"is_default": "Mark another item as the default instead."}
            )
        if is_default and not is_active:
            raise serializers.ValidationError({"is_active": "The default item must stay active."})
        if instance is None and not attrs.get("key"):
            attrs["key"] = unique_key_from_label(self.Meta.model, attrs["label"])
        return attrs

    def create(self, validated_data):
        top = self.Meta.model.objects.aggregate(top=Max("order"))["top"]
        validated_data["order"] = 0 if top is None else top + 1
        return super().create(validated_data)


class ApplicationStatusSerializer(CatalogItemSerializer):
    class Meta(CatalogItemSerializer.Meta):
        model = ApplicationStatus
        fields = [*CatalogItemSerializer.Meta.fields, "color", "counts_as_active", "is_closed"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        instance = self.instance
        closed = attrs.get("is_closed", instance.is_closed if instance else False)
        active = attrs.get("counts_as_active", instance.counts_as_active if instance else False)
        if closed and active:
            raise serializers.ValidationError(
                {"counts_as_active": "A closed status cannot count as active."}
            )
        return attrs


class ApplicationSourceSerializer(CatalogItemSerializer):
    class Meta(CatalogItemSerializer.Meta):
        model = ApplicationSource


class ApplicationStageSerializer(CatalogItemSerializer):
    class Meta(CatalogItemSerializer.Meta):
        model = ApplicationStage


class ReorderSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.IntegerField(), allow_empty=False)


class AppSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = AppSettings
        fields = ["stale_after_days"]


# --- Applications -----------------------------------------------------------


class CatalogKeyField(serializers.SlugRelatedField):
    """Reads and writes a catalog item by key.

    Inactive items are accepted only when they are the application's current value, so an
    old application can still be edited and saved without changing it.
    """

    def __init__(self, model, **kwargs):
        super().__init__(slug_field="key", queryset=model.objects.all(), **kwargs)

    def to_internal_value(self, data):
        item = super().to_internal_value(data)
        instance = getattr(self.parent, "instance", None)
        current = getattr(instance, f"{self.source}_id", None) if instance is not None else None
        if not item.is_active and item.key != current:
            raise serializers.ValidationError(f'"{data}" is inactive and cannot be selected.')
        return item


POSTING_FIELDS = (
    "salary_min", "salary_max", "salary_currency", "salary_period", "work_mode", "location",
    "seniority", "job_description",
)


def validate_salary_range(instance, attrs):
    """The posting's range: max >= min when both are set; any amount needs a currency.

    Fields missing from `attrs` (a partial update) fall back to the stored values.
    """
    def current_or_stored(field, empty):
        return attrs.get(field, getattr(instance, field) if instance else empty)

    low, high = current_or_stored("salary_min", None), current_or_stored("salary_max", None)
    if low is not None and high is not None and high < low:
        raise serializers.ValidationError(
            {"salary_max": "The maximum salary cannot be lower than the minimum."}
        )
    if (low is not None or high is not None) and not current_or_stored("salary_currency", ""):
        raise serializers.ValidationError(
            {"salary_currency": "Choose the currency of the salary range."}
        )


class JobApplicationSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", read_only=True)
    contacts_detail = ContactSummarySerializer(source="contacts", many=True, read_only=True)
    cv_variant_name = serializers.CharField(source="cv_variant.name", read_only=True, default=None)
    days_since_last_contact = serializers.IntegerField(read_only=True)
    is_stale = serializers.SerializerMethodField()
    next_action_overdue = serializers.BooleanField(read_only=True)
    next_action_due_today = serializers.BooleanField(read_only=True)
    status = CatalogKeyField(ApplicationStatus, required=False)
    source = CatalogKeyField(ApplicationSource, required=False)
    stage_reached = CatalogKeyField(ApplicationStage, required=False)

    class Meta:
        model = JobApplication
        fields = [
            "id", "company", "company_name", "position_title", "job_url", "source", "status",
            "stage_reached", "applied_at", "last_contact_at", "salary_expectation",
            *POSTING_FIELDS, "contacts",
            "contacts_detail", "cv_variant", "cv_variant_name", "notes", "next_action",
            "next_action_due", "next_action_overdue", "next_action_due_today",
            "days_since_last_contact", "is_stale", "created_at", "updated_at",
        ]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        self._validate_next_action(attrs)
        validate_salary_range(self.instance, attrs)
        if self.instance is None:
            # Omitted catalog fields take the catalog default; without one, say so
            # instead of failing on the NOT NULL column.
            missing = {
                field: f"No default {field.replace('_', ' ')} is configured. Choose one, "
                       "or mark a default in Settings."
                for field, model in JobApplication.CATALOG_FIELDS.items()
                if field not in attrs and model.default_key() is None
            }
            if missing:
                raise serializers.ValidationError(missing)
        return attrs

    def _validate_next_action(self, attrs):
        """A next step and its due date go together; past dates are allowed (overdue)."""
        instance = self.instance
        action = attrs.get("next_action", instance.next_action if instance else "")
        due = attrs.get("next_action_due", instance.next_action_due if instance else None)
        if due is not None and not action:
            raise serializers.ValidationError(
                {"next_action": "Describe the next step for this due date."}
            )
        if action and due is None:
            raise serializers.ValidationError(
                {"next_action_due": "Set a due date for the next step."}
            )

    def get_is_stale(self, obj):
        # One settings lookup per response instead of one per row.
        context = self.context
        if "stale_after_days" not in context:
            context["stale_after_days"] = AppSettings.current_stale_after_days()
        return obj.is_stale_after(context["stale_after_days"])

    @transaction.atomic
    def update(self, instance, validated_data):
        previous_status = instance.status_id
        instance = super().update(instance, validated_data)
        if instance.status_id != previous_status:
            self._record_status_change(instance, previous_status)
        return instance

    @staticmethod
    def _record_status_change(application, previous_status):
        # bulk_create skips ApplicationEvent.save(), so this bookkeeping note does not
        # count as contact and leaves last_contact_at (and staleness) untouched.
        # Keys, not labels: they are stable even if the status is renamed later.
        ApplicationEvent.objects.bulk_create(
            [
                ApplicationEvent(
                    application=application,
                    date=local_today(),
                    event_type=ApplicationEvent.EventType.NOTE,
                    description=f"Status changed: {previous_status} → {application.status_id}",
                )
            ]
        )


def complete_next_action(application):
    """Log the next step as done on the timeline and clear it.

    Like the status-change note, bulk_create keeps this bookkeeping note from counting as
    contact, so last_contact_at (and staleness) stay untouched.
    """
    with transaction.atomic():
        ApplicationEvent.objects.bulk_create(
            [
                ApplicationEvent(
                    application=application,
                    date=local_today(),
                    event_type=ApplicationEvent.EventType.NOTE,
                    description=f"Next step done: {application.next_action}",
                )
            ]
        )
        application.next_action = ""
        application.next_action_due = None
        application.save(update_fields=["next_action", "next_action_due", "updated_at"])
    return application


class ApplicationEventSerializer(serializers.ModelSerializer):
    contact_name = serializers.CharField(source="contact.full_name", read_only=True, default=None)
    application_title = serializers.CharField(
        source="application.position_title", read_only=True
    )
    company_name = serializers.CharField(source="application.company.name", read_only=True)

    class Meta:
        model = ApplicationEvent
        fields = [
            "id", "application", "application_title", "company_name", "contact",
            "contact_name", "date", "event_type", "description", "created_at",
        ]


class AttachmentSerializer(serializers.ModelSerializer):
    file = serializers.FileField(write_only=True)
    application = serializers.PrimaryKeyRelatedField(
        queryset=JobApplication.objects.all(), required=False, allow_null=True
    )
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = Attachment
        fields = [
            "id", "application", "file", "original_name", "media_type", "size",
            "download_url", "created_at",
        ]
        read_only_fields = ["original_name", "media_type", "size"]

    def get_download_url(self, attachment):
        return f"/api/attachments/{attachment.id}/download/"

    def validate_file(self, file):
        if file.size > attachments.MAX_UPLOAD_BYTES:
            limit = attachments.MAX_UPLOAD_BYTES // (1024 * 1024)
            raise serializers.ValidationError(f"The file is over {limit} MB.")
        if attachments.detect_media_type(file, file.name) is None:
            raise serializers.ValidationError("This file type is not supported.")
        return file

    def create(self, validated_data):
        file = validated_data["file"]
        media_type = attachments.detect_media_type(file, file.name)
        name = attachments.clean_name(file.name)
        file.name = f"upload.{attachments.EXTENSIONS[media_type]}"
        attachment = Attachment(**validated_data, original_name=name, media_type=media_type, size=file.size)
        try:
            attachment.save()
        except Exception:
            # The file is written just before the insert: do not leave it without a row.
            attachment.file.delete(save=False)
            raise
        return attachment


class NotificationApplicationSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", read_only=True)
    status = serializers.CharField(source="status_id", read_only=True)
    days_since_last_contact = serializers.IntegerField(read_only=True)

    class Meta:
        model = JobApplication
        fields = [
            "id", "position_title", "company_name", "status", "days_since_last_contact",
            "next_action", "next_action_due", "next_action_overdue", "next_action_due_today",
        ]


class NotificationProspectSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", read_only=True)
    contact_name = serializers.CharField(source="contact.full_name", read_only=True, default=None)

    class Meta:
        model = Prospect
        fields = [
            "id", "company_name", "contact_name", "status", "next_action", "next_action_due",
            "next_action_overdue", "next_action_due_today",
        ]


class NotificationSerializer(serializers.ModelSerializer):
    # At most one of the two is set (none for new opportunities); the other is null.
    application = NotificationApplicationSerializer(read_only=True)
    prospect = NotificationProspectSerializer(read_only=True)

    class Meta:
        model = Notification
        fields = [
            "id", "kind", "application", "prospect", "reference_date", "count", "created_at",
            "read_at", "dismissed_at",
        ]


# --- Prospects --------------------------------------------------------------


class ProspectSerializer(serializers.ModelSerializer):
    """CRUD fields of a prospect.

    Status, close reason, the cadence dates and the linked application only change through
    the transition actions (tracker/prospects.py), which keep the dates, the reminder and
    the timeline coherent. A closed prospect takes no new next step, and the company is
    fixed once the prospect was converted (the application belongs to that company).
    """

    company_name = serializers.CharField(source="company.name", read_only=True)
    contact_detail = ContactSummarySerializer(source="contact", read_only=True)
    application_title = serializers.CharField(
        source="application.position_title", read_only=True, default=None
    )
    next_action_overdue = serializers.BooleanField(read_only=True)
    next_action_due_today = serializers.BooleanField(read_only=True)

    class Meta:
        model = Prospect
        fields = [
            "id", "company", "company_name", "contact", "contact_detail", "segment",
            "channel", "language", "hook", "message", "status", "close_reason", "sent_at",
            "follow_up_1_at", "follow_up_2_at", "next_action", "next_action_due",
            "next_action_overdue", "next_action_due_today", "notes", "application",
            "application_title", "created_at", "updated_at",
        ]
        read_only_fields = [
            "status", "close_reason", "application", "sent_at", "follow_up_1_at",
            "follow_up_2_at",
        ]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        instance = self.instance
        if (
            instance is not None
            and instance.application_id is not None
            and "company" in attrs
            and attrs["company"].pk != instance.company_id
        ):
            raise serializers.ValidationError(
                {"company": "The prospect was converted: its company can no longer change."}
            )
        action = attrs.get("next_action", instance.next_action if instance else "")
        due = attrs.get("next_action_due", instance.next_action_due if instance else None)
        if instance is not None and instance.status == Prospect.Status.CLOSED and (action or due):
            raise serializers.ValidationError(
                {"next_action": "A closed prospect has no next step."}
            )
        if due is not None and not action:
            raise serializers.ValidationError(
                {"next_action": "Describe the next step for this due date."}
            )
        if action and due is None:
            raise serializers.ValidationError(
                {"next_action_due": "Set a due date for the next step."}
            )
        return attrs


class ProspectEventSerializer(serializers.ModelSerializer):
    contact_name = serializers.CharField(source="contact.full_name", read_only=True, default=None)

    class Meta:
        model = ProspectEvent
        fields = [
            "id", "prospect", "contact", "contact_name", "date", "event_type", "description",
            "created_at",
        ]
        read_only_fields = ["prospect"]

    def validate_event_type(self, value):
        # Every other type is written by a transition, which also moves the status; the
        # metrics count reply / call events on that basis.
        if value != ProspectEvent.EventType.NOTE:
            raise serializers.ValidationError(
                "Only notes can be added by hand; use the prospect actions for the rest."
            )
        return value

    def validate_date(self, value):
        if value > local_today():
            raise serializers.ValidationError("The date cannot be in the future.")
        return value


class ProspectTransitionSerializer(serializers.Serializer):
    """Optional date of a transition (defaults to today; past dates log what happened)."""

    date = serializers.DateField(required=False, allow_null=True)


class ProspectCloseSerializer(ProspectTransitionSerializer):
    close_reason = serializers.ChoiceField(choices=Prospect.CloseReason.choices)


class ProspectConvertSerializer(serializers.Serializer):
    position_title = serializers.CharField(max_length=200)
