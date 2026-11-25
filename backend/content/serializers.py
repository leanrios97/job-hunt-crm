from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from . import repositories
from .models import Account, ContentProject, Idea, MetricSnapshot, Piece, PlatformVariant, Topic


class ContentProjectSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContentProject
        fields = ["id", "name", "description", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class AccountSerializer(serializers.ModelSerializer):
    class Meta:
        model = Account
        fields = ["id", "project", "platform", "handle", "url", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class TopicSerializer(serializers.ModelSerializer):
    class Meta:
        model = Topic
        fields = ["id", "project", "name", "description", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class SameProjectTopicMixin:
    """Validates that `topic` belongs to the (possibly inherited) project."""

    def validate(self, attrs):
        attrs = super().validate(attrs)
        project = attrs.get("project", getattr(self.instance, "project", None))
        topic = attrs.get("topic", getattr(self.instance, "topic", None))
        if topic is not None and project is not None and topic.project_id != project.id:
            raise serializers.ValidationError({"topic": "The topic must belong to the same project."})
        return attrs


class PieceSerializer(SameProjectTopicMixin, serializers.ModelSerializer):
    class Meta:
        model = Piece
        fields = [
            "id", "project", "topic", "format", "title", "description", "language",
            "production_date", "production_done", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]


class IdeaSerializer(SameProjectTopicMixin, serializers.ModelSerializer):
    class Meta:
        model = Idea
        fields = [
            "id", "project", "topic", "title", "description", "status", "source",
            "converted_piece", "created_at", "updated_at",
        ]
        read_only_fields = ["converted_piece", "created_at", "updated_at"]

    def validate_status(self, value):
        # `converted` is only reachable through POST /ideas/{id}/convert/ and is final.
        current = getattr(self.instance, "status", None)
        converted = Idea.Status.CONVERTED
        if value == converted and current != converted:
            raise serializers.ValidationError(
                "An idea can only become converted through the convert action."
            )
        if current == converted and value != converted:
            raise serializers.ValidationError("The status of a converted idea cannot be changed.")
        return value


class PlatformVariantSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformVariant
        fields = [
            "id", "piece", "account", "caption", "url", "status",
            "scheduled_at", "published_at", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, attrs):
        # Partial updates only send some fields: validate the merged state.
        merged = PlatformVariant(
            piece=attrs.get("piece", getattr(self.instance, "piece", None)),
            account=attrs.get("account", getattr(self.instance, "account", None)),
            status=attrs.get("status", getattr(self.instance, "status", PlatformVariant.Status.DRAFT)),
            scheduled_at=attrs.get("scheduled_at", getattr(self.instance, "scheduled_at", None)),
            published_at=attrs.get("published_at", getattr(self.instance, "published_at", None)),
        )
        try:
            merged.clean()
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.message_dict)
        # Leaving `published` drops the publication date, so a move back never leaves a stale one.
        # The schedule is kept: on a draft it is only a hint.
        was_published = getattr(self.instance, "status", None) == PlatformVariant.Status.PUBLISHED
        if was_published and merged.status != PlatformVariant.Status.PUBLISHED:
            attrs["published_at"] = None
        return attrs


class MetricSnapshotSerializer(serializers.ModelSerializer):
    class Meta:
        model = MetricSnapshot
        fields = [
            "id", "variant", "date", "views", "likes", "comments", "saves", "shares",
            "clicks", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]


class PublishedVariantSerializer(serializers.ModelSerializer):
    """Flat row of a published variant plus its latest metric snapshot."""

    piece_title = serializers.CharField(source="piece.title")
    format = serializers.CharField(source="piece.format")
    platform = serializers.CharField(source="account.platform")
    handle = serializers.CharField(source="account.handle")
    latest_metrics = serializers.SerializerMethodField()

    class Meta:
        model = PlatformVariant
        fields = [
            "id", "piece", "piece_title", "format", "account", "platform", "handle",
            "caption", "url", "published_at", "latest_metrics",
        ]

    def get_latest_metrics(self, variant):
        # Metrics are prefetched newest first (see the view), so [0] is the latest.
        metrics = list(variant.metrics.all())
        if not metrics:
            return None
        return MetricSnapshotSerializer(metrics[0]).data


class _PieceRefField(serializers.Field):
    """Either an existing piece id or an object with the fields of a new piece."""

    def to_internal_value(self, data):
        if isinstance(data, dict):
            return data
        if isinstance(data, int) and not isinstance(data, bool):
            return data
        raise serializers.ValidationError("Must be a piece id or an object with the new piece.")

    def to_representation(self, value):
        return value


class PublicationSerializer(serializers.Serializer):
    """Top-level shape of POST /publications/. Nested pieces, variants and metrics are
    validated later with their own serializers so the rules are not duplicated."""

    project = serializers.PrimaryKeyRelatedField(queryset=repositories.project_queryset())
    piece = _PieceRefField()
    production_date = serializers.DateField(required=False, allow_null=True)
    production_done = serializers.BooleanField(required=False)
    account = serializers.PrimaryKeyRelatedField(queryset=repositories.account_queryset())
    status = serializers.ChoiceField(choices=PlatformVariant.Status.choices)
    scheduled_at = serializers.DateTimeField(required=False, allow_null=True)
    published_at = serializers.DateTimeField(required=False, allow_null=True)
    url = serializers.URLField(required=False, allow_blank=True)
    caption = serializers.CharField(required=False, allow_blank=True)
    metrics = serializers.DictField(required=False)

    def validate(self, attrs):
        if "metrics" in attrs and attrs["status"] != PlatformVariant.Status.PUBLISHED:
            raise serializers.ValidationError(
                {"metrics": "Metrics are only allowed for published content."}
            )
        return attrs
