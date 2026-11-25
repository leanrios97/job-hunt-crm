from django.http import Http404, HttpResponse
from rest_framework import status as http_status
from rest_framework import viewsets
from rest_framework.decorators import action, api_view
from rest_framework.negotiation import DefaultContentNegotiation
from rest_framework.response import Response
from rest_framework.settings import api_settings

from . import publications, reports, services
from .serializers import (
    AccountSerializer,
    ContentProjectSerializer,
    IdeaSerializer,
    MetricSnapshotSerializer,
    PieceSerializer,
    PlatformVariantSerializer,
    PublishedVariantSerializer,
    TopicSerializer,
)


class ContentProjectViewSet(viewsets.ModelViewSet):
    queryset = services.project_queryset()
    serializer_class = ContentProjectSerializer
    search_fields = ["name", "description"]
    ordering_fields = ["name", "created_at"]

    @action(detail=True, methods=["get"])
    def published(self, request, pk=None):
        """Published variants of the project with their latest metric snapshot."""
        project = self.get_object()
        variants = services.published_variants(project)
        return Response(PublishedVariantSerializer(variants, many=True).data)

    @action(detail=True, methods=["get"], url_path="topics/summary")
    def topics_summary(self, request, pk=None):
        """Per-topic coverage and performance, from the latest snapshot of each variant."""
        return Response(reports.build_topic_summary(self.get_object()))


class AccountViewSet(viewsets.ModelViewSet):
    queryset = services.account_queryset()
    serializer_class = AccountSerializer
    filterset_fields = ["project", "platform"]
    search_fields = ["handle"]
    ordering_fields = ["platform", "handle", "created_at"]


class TopicViewSet(viewsets.ModelViewSet):
    queryset = services.topic_queryset()
    serializer_class = TopicSerializer
    filterset_fields = ["project"]
    search_fields = ["name", "description"]
    ordering_fields = ["name", "created_at"]


class IdeaViewSet(viewsets.ModelViewSet):
    queryset = services.idea_queryset()
    serializer_class = IdeaSerializer
    filterset_fields = ["project", "status", "topic"]
    search_fields = ["title", "description"]
    ordering_fields = ["title", "status", "created_at"]

    @action(detail=True, methods=["post"])
    def convert(self, request, pk=None):
        """Turn the idea into a piece of the same project and mark it as converted."""
        try:
            piece = services.convert_idea(self.get_object())
        except services.IdeaNotConvertible as exc:
            return Response({"detail": str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        return Response(PieceSerializer(piece).data, status=http_status.HTTP_201_CREATED)


class _NoFormatQuerySettings:
    """DRF settings view with the `?format=` renderer override switched off."""

    def __getattr__(self, name):
        return None if name == "URL_FORMAT_OVERRIDE" else getattr(api_settings, name)


class _IgnoreFormatQueryNegotiation(DefaultContentNegotiation):
    settings = _NoFormatQuerySettings()


class PieceViewSet(viewsets.ModelViewSet):
    # `?format=` is a piece filter here, so DRF must not read it as a renderer override.
    content_negotiation_class = _IgnoreFormatQueryNegotiation
    queryset = services.piece_queryset()
    serializer_class = PieceSerializer
    filterset_fields = ["project", "language", "topic", "format", "production_done"]
    search_fields = ["title", "description"]
    ordering_fields = ["title", "created_at"]


class PlatformVariantViewSet(viewsets.ModelViewSet):
    queryset = services.variant_queryset()
    serializer_class = PlatformVariantSerializer
    filterset_fields = ["piece", "account", "status"]
    search_fields = ["caption"]
    ordering_fields = ["status", "scheduled_at", "published_at", "created_at"]


class MetricSnapshotViewSet(viewsets.ModelViewSet):
    queryset = services.metric_queryset()
    serializer_class = MetricSnapshotSerializer
    filterset_fields = ["variant"]
    ordering_fields = ["date", "views"]


@api_view(["POST"])
def create_publication(request):
    """Create a piece (or reuse one), one platform variant and an optional first metric
    snapshot in a single transaction. Any validation failure creates nothing."""
    try:
        piece, variant, metrics = publications.create_publication(request.data)
    except publications.PublicationInvalid as exc:
        return Response(exc.errors, status=http_status.HTTP_400_BAD_REQUEST)
    return Response(
        {
            "piece": PieceSerializer(piece).data,
            "variant": PlatformVariantSerializer(variant).data,
            "metrics": MetricSnapshotSerializer(metrics).data if metrics else None,
        },
        status=http_status.HTTP_201_CREATED,
    )


def _optional_project_id(request):
    """Parse the optional ?project= filter. Returns (id or None, error response or None)."""
    raw = request.query_params.get("project")
    if raw in (None, ""):
        return None, None
    try:
        return int(raw), None
    except ValueError:
        return None, Response(
            {"project": "Must be an integer id."}, status=http_status.HTTP_400_BAD_REQUEST
        )


@api_view(["GET"])
def roadmap(request):
    """Weekly content board: to produce, drafts, scheduled and published (see build_roadmap)."""
    project_id, error = _optional_project_id(request)
    if error:
        return error
    week = request.query_params.get("week")
    week_day = None
    if week:
        try:
            week_day = reports.parse_week(week)
        except reports.InvalidWeek as exc:
            return Response({"week": str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
    return Response(reports.build_roadmap(week_day, project_id))


def _csv_response(content, filename):
    response = HttpResponse(content, content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


@api_view(["GET"])
def export_project_csv(request, pk):
    project = services.find_project(pk)
    if project is None:
        raise Http404
    return _csv_response(reports.build_csv(project.id), f"content-project-{project.id}.csv")


@api_view(["GET"])
def export_csv(request):
    project_id, error = _optional_project_id(request)
    if error:
        return error
    name = f"content-project-{project_id}.csv" if project_id else "content-all.csv"
    return _csv_response(reports.build_csv(project_id), name)
