from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from django.db.models import ProtectedError
from django.http import FileResponse, Http404
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.filters import SearchFilter
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import SAFE_METHODS
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from config.origin import origin_allowed

from . import metrics, prospects, services
from .filters import (
    ApplicationEventFilter,
    AttachmentFilter,
    ContactFilter,
    JobApplicationFilter,
    NullsLastOrderingFilter,
    ProspectFilter,
)
from .models import (
    ApplicationEvent,
    ApplicationSource,
    ApplicationStage,
    ApplicationStatus,
    JobApplication,
)
from .serializers import (
    AppSettingsSerializer,
    ApplicationEventSerializer,
    ApplicationSourceSerializer,
    ApplicationStageSerializer,
    ApplicationStatusSerializer,
    AttachmentSerializer,
    CompanySerializer,
    ContactSerializer,
    JobApplicationSerializer,
    NotificationSerializer,
    ProspectCloseSerializer,
    ProspectConvertSerializer,
    ProspectEventSerializer,
    ProspectSerializer,
    ProspectTransitionSerializer,
    ReorderSerializer,
)


class CompanyViewSet(viewsets.ModelViewSet):
    queryset = services.company_queryset()
    serializer_class = CompanySerializer
    search_fields = ["name", "industry", "location", "notes"]
    ordering_fields = ["name", "industry", "created_at", "application_count"]
    filterset_fields = ["industry"]

    def destroy(self, request, *args, **kwargs):
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response(
                {"detail": "This company has applications or prospects. Delete or reassign "
                           "them first."},
                status=status.HTTP_409_CONFLICT,
            )


class ContactViewSet(viewsets.ModelViewSet):
    queryset = services.contact_queryset()
    serializer_class = ContactSerializer
    filterset_class = ContactFilter
    search_fields = ["full_name", "email", "role", "company__name"]
    ordering_fields = ["full_name", "level", "created_at", "company__name"]

    @action(detail=True, methods=["get"])
    def activity(self, request, pk=None):
        """Everything involving this contact: who holds my data and what was shared."""
        contact = self.get_object()
        applications, events = services.contact_activity(contact)
        return Response(
            {
                "applications": JobApplicationSerializer(
                    applications, many=True, context=self.get_serializer_context()
                ).data,
                "events": ApplicationEventSerializer(events, many=True).data,
            }
        )


class JobApplicationViewSet(viewsets.ModelViewSet):
    queryset = services.application_queryset()
    serializer_class = JobApplicationSerializer
    filter_backends = [DjangoFilterBackend, SearchFilter, NullsLastOrderingFilter]
    filterset_class = JobApplicationFilter
    search_fields = ["position_title", "company__name", "contacts__full_name", "notes"]
    ordering_fields = [
        "applied_at", "last_contact_at", "position_title", "company__name",
        "status", "stage_reached", "source", "created_at", "next_action_due",
    ]

    @action(detail=True, methods=["post"], url_path="complete-next-action")
    def complete_next_action(self, request, pk=None):
        application = self.get_object()
        if not application.next_action:
            return Response(
                {"detail": "This application has no next step to complete."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        services.complete_next_action(application)
        return Response(self.get_serializer(application).data)


class ApplicationEventViewSet(viewsets.ModelViewSet):
    queryset = services.event_queryset()
    serializer_class = ApplicationEventSerializer
    filterset_class = ApplicationEventFilter
    search_fields = ["description", "application__position_title", "contact__full_name"]
    ordering_fields = ["date", "created_at", "event_type"]


class UploadThrottle(AnonRateThrottle):
    """Per-client limit on uploads (rate in REST_FRAMEWORK, scope "attachments")."""

    scope = "attachments"


class AttachmentViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Files of the CRM. Only multipart here, which a form can post cross-site, so unsafe
    methods go through the same Origin guard as the assistant chat."""

    queryset = services.attachment_queryset()
    serializer_class = AttachmentSerializer
    parser_classes = [MultiPartParser]
    filterset_class = AttachmentFilter
    search_fields = ["original_name"]
    ordering_fields = ["created_at", "original_name", "size"]

    def initial(self, request, *args, **kwargs):
        if request.method not in SAFE_METHODS and not origin_allowed(request):
            raise PermissionDenied("Cross-site request refused.")
        super().initial(request, *args, **kwargs)

    def get_throttles(self):
        return [UploadThrottle()] if self.action == "create" else []

    def perform_destroy(self, instance):
        services.remove_attachment(instance)

    @action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        attachment = self.get_object()
        try:
            stream = attachment.file.open("rb")
        except FileNotFoundError:
            raise Http404 from None
        # Always a download, with the type checked at upload: an uploaded file must never
        # run in the app's origin.
        response = FileResponse(
            stream,
            as_attachment=True,
            filename=attachment.original_name,
            content_type=attachment.media_type,
        )
        response["X-Content-Type-Options"] = "nosniff"
        return response


class ProspectViewSet(viewsets.ModelViewSet):
    """Cold outreach threads. CRUD edits the content; the actions move the status."""

    queryset = services.prospect_queryset()
    serializer_class = ProspectSerializer
    filter_backends = [DjangoFilterBackend, SearchFilter, NullsLastOrderingFilter]
    filterset_class = ProspectFilter
    search_fields = ["company__name", "contact__full_name", "hook", "notes"]
    ordering_fields = [
        "created_at", "updated_at", "company__name", "status", "segment", "channel",
        "sent_at", "next_action_due",
    ]

    @action(detail=True, methods=["get", "post"])
    def events(self, request, pk=None):
        prospect = self.get_object()
        if request.method == "GET":
            events = services.prospect_events(prospect)
            return Response(ProspectEventSerializer(events, many=True).data)
        serializer = ProspectEventSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(prospect=prospect)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def _transition(self, request, apply, payload_class=ProspectTransitionSerializer):
        prospect = self.get_object()
        payload = payload_class(data=request.data)
        payload.is_valid(raise_exception=True)
        try:
            apply(prospect, **payload.validated_data)
        except prospects.TransitionError as exc:
            raise ValidationError({exc.field: [str(exc)]}) from exc
        return Response(self.get_serializer(prospect).data)

    @action(detail=True, methods=["post"], url_path="mark-sent")
    def mark_sent(self, request, pk=None):
        return self._transition(request, prospects.mark_sent)

    @action(detail=True, methods=["post"], url_path="follow-up")
    def follow_up(self, request, pk=None):
        return self._transition(request, prospects.log_follow_up)

    @action(detail=True, methods=["post"])
    def reply(self, request, pk=None):
        return self._transition(request, prospects.mark_replied)

    @action(detail=True, methods=["post"])
    def call(self, request, pk=None):
        return self._transition(request, prospects.mark_call)

    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        return self._transition(request, prospects.close, ProspectCloseSerializer)

    @action(detail=True, methods=["post"])
    def convert(self, request, pk=None):
        """Create the application (201), or return the one already linked (200)."""
        prospect = self.get_object()
        payload = ProspectConvertSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        try:
            application, created = services.convert_prospect(
                prospect, payload.validated_data["position_title"]
            )
        except prospects.TransitionError as exc:
            raise ValidationError({exc.field: [str(exc)]}) from exc
        return Response(
            JobApplicationSerializer(application, context=self.get_serializer_context()).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


def _choices(text_choices):
    return [{"value": value, "label": label} for value, label in text_choices.choices]


@api_view(["GET"])
def choices(request):
    return Response(
        {
            **services.all_catalog_choices(),
            "event_type": _choices(ApplicationEvent.EventType),
            "work_mode": _choices(JobApplication.WorkMode),
            "seniority": _choices(JobApplication.Seniority),
            "salary_currency": _choices(JobApplication.Currency),
            "salary_period": _choices(JobApplication.SalaryPeriod),
        }
    )


# --- Settings ---------------------------------------------------------------


class CatalogConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "The default item was changed at the same time. Reload and try again."
    default_code = "conflict"


class CatalogViewSet(viewsets.ModelViewSet):
    """CRUD for one option catalog. Items in use cannot be deleted, only deactivated."""

    pagination_class = None
    filter_backends = []

    def get_queryset(self):
        return services.catalog_queryset(self.get_serializer_class().Meta.model)

    def _save(self, serializer):
        try:
            services.save_catalog_item(serializer)
        except IntegrityError as exc:
            # Only the single-default constraint can fire here: another request changed
            # the default at the same time.
            raise CatalogConflict() from exc
        except DjangoValidationError as exc:
            raise ValidationError(exc.message_dict if hasattr(exc, "error_dict") else exc.messages)

    def perform_create(self, serializer):
        self._save(serializer)

    def perform_update(self, serializer):
        self._save(serializer)

    def destroy(self, request, *args, **kwargs):
        item = self.get_object()
        try:
            services.delete_catalog_item(item)
        except DjangoValidationError as exc:
            # The model refuses to delete the default item.
            return Response({"detail": " ".join(exc.messages)}, status=status.HTTP_409_CONFLICT)
        except ProtectedError:
            return Response(
                {"detail": f"{item.usage_count} application(s) use this item, so it cannot be "
                           "deleted. Deactivate it instead."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"])
    def reorder(self, request):
        """Set the order from a list holding every item id exactly once."""
        payload = ReorderSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        ids = payload.validated_data["ids"]
        model = self.get_serializer_class().Meta.model
        try:
            services.reorder_catalog(model, ids)
        except services.ReorderMismatch:
            return Response(
                {"ids": ["Send every item id exactly once."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(self.get_serializer(self.get_queryset(), many=True).data)


class ApplicationStatusViewSet(CatalogViewSet):
    serializer_class = ApplicationStatusSerializer


class ApplicationSourceViewSet(CatalogViewSet):
    serializer_class = ApplicationSourceSerializer


class ApplicationStageViewSet(CatalogViewSet):
    serializer_class = ApplicationStageSerializer


@api_view(["GET", "PATCH", "PUT"])
def app_settings(request):
    obj = services.load_settings()
    if request.method == "GET":
        return Response(AppSettingsSerializer(obj).data)
    serializer = AppSettingsSerializer(obj, data=request.data, partial=request.method == "PATCH")
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(["GET"])
def dashboard_counts(request):
    """Only the per-status counts: what the app shell's stage strip shows on every page."""
    return Response({"status_counts": services.status_counts()})


@api_view(["GET"])
def dashboard(request):
    data = services.dashboard()
    context = {"request": request}
    next_actions = data["next_actions"]
    return Response(
        {
            # Deprecated: sum of every status, drafts and closed included, so it is not a
            # useful KPI. Use `active_count` or `status_counts`. Kept for compatibility.
            "total": sum(data["status_counts"].values()),
            "active_count": data["active_count"],
            "status_counts": data["status_counts"],
            "stale_count": data["stale_count"],
            "stale_applications": JobApplicationSerializer(
                data["stale_applications"], many=True, context=context
            ).data,
            "ghosting_count": data["ghosting_count"],
            "ghosting_days": data["ghosting_days"],
            "overdue_actions_count": next_actions["overdue_count"],
            "response_rate_90d": data["response_rate_90d"],
            "prospects": data["prospects"],
            "next_actions": {
                **{k: v for k, v in next_actions.items() if k != "applications"},
                "applications": JobApplicationSerializer(
                    next_actions["applications"], many=True, context=context
                ).data,
            },
            "applications_per_week": data["applications_per_week"],
            "recent_events": ApplicationEventSerializer(data["recent_events"], many=True).data,
        }
    )


@api_view(["GET"])
def conversion_metrics(request):
    """Funnel per source or CV variant; the metric definitions live in tracker/metrics.py."""
    period = request.query_params.get("period", metrics.DEFAULT_PERIOD)
    group_by = request.query_params.get("group_by", metrics.DEFAULT_GROUP_BY)
    raw_min_age = request.query_params.get("min_age_days", "0")
    errors = {}
    if period not in metrics.PERIODS:
        errors["period"] = [f"Use one of: {', '.join(metrics.PERIODS)}."]
    if group_by not in metrics.GROUP_FIELDS:
        errors["group_by"] = [f"Use one of: {', '.join(metrics.GROUP_FIELDS)}."]
    min_age_days = None
    # The length guard keeps int() away from huge digit strings (it raises ValueError).
    if raw_min_age.isascii() and raw_min_age.isdigit() and len(raw_min_age) <= 4:
        min_age_days = int(raw_min_age)
    if min_age_days is None or min_age_days > metrics.MAX_MIN_AGE_DAYS:
        errors["min_age_days"] = [
            f"Use a whole number of days between 0 and {metrics.MAX_MIN_AGE_DAYS}."
        ]
    if errors:
        raise ValidationError(errors)
    return Response(services.conversion_metrics(period, group_by, min_age_days))


@api_view(["GET"])
def prospect_metrics(request):
    """Outreach results per segment and channel; definitions in tracker/metrics.py."""
    period = request.query_params.get("period", metrics.DEFAULT_PERIOD)
    if period not in metrics.PERIODS:
        raise ValidationError({"period": [f"Use one of: {', '.join(metrics.PERIODS)}."]})
    return Response(services.prospect_metrics(period))


class NotificationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """In-app notifications. Listing first generates the ones that are due (lazy sync)."""

    queryset = services.notification_queryset()
    serializer_class = NotificationSerializer
    # The list is bounded by the number of stale applications, and the badge needs it whole.
    pagination_class = None
    filter_backends = []

    def list(self, request, *args, **kwargs):
        visible, count, unread_count = services.list_notifications()
        return Response(
            {
                "count": count,
                "unread_count": unread_count,
                "results": self.get_serializer(visible, many=True).data,
            }
        )

    @action(detail=True, methods=["post"])
    def read(self, request, pk=None):
        notification = self.get_object()
        services.mark_notification_read(notification)
        return Response(self.get_serializer(notification).data)

    @action(detail=True, methods=["post"])
    def dismiss(self, request, pk=None):
        notification = self.get_object()
        services.dismiss_notification(notification)
        return Response(self.get_serializer(notification).data)

    @action(detail=False, methods=["post"], url_path="read-all")
    def read_all(self, request):
        marked = services.mark_all_notifications_read()
        return Response({"marked_read": marked, "unread_count": 0})
