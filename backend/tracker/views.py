import datetime as dt

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Count, Prefetch, ProtectedError, Q
from django.http import FileResponse, Http404
from django.utils import timezone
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

from . import metrics, prospects
from .filters import (
    ApplicationEventFilter,
    AttachmentFilter,
    ContactFilter,
    JobApplicationFilter,
    NullsLastOrderingFilter,
    ProspectFilter,
)
from .models import (
    AppSettings,
    ApplicationEvent,
    ApplicationSource,
    ApplicationStage,
    ApplicationStatus,
    Attachment,
    Company,
    Contact,
    JobApplication,
    Notification,
    Prospect,
    local_today,
    sync_stale_notifications,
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
    complete_next_action,
)

# The catalog FKs are rendered by key, which needs the related rows.
APPLICATION_RELATED = ("company", "cv_variant", "status", "source", "stage_reached")


class CompanyViewSet(viewsets.ModelViewSet):
    # Meta.ordering is dropped for aggregate queries, so order explicitly.
    queryset = Company.objects.annotate(application_count=Count("applications")).order_by("name")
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
    queryset = Contact.objects.select_related("company")
    serializer_class = ContactSerializer
    filterset_class = ContactFilter
    search_fields = ["full_name", "email", "role", "company__name"]
    ordering_fields = ["full_name", "created_at", "company__name"]

    @action(detail=True, methods=["get"])
    def activity(self, request, pk=None):
        """Everything involving this contact: who holds my data and what was shared."""
        contact = self.get_object()
        applications = (
            JobApplication.objects.filter(contacts=contact)
            .select_related(*APPLICATION_RELATED)
            .prefetch_related("contacts")
        )
        events = ApplicationEvent.objects.filter(contact=contact).select_related(
            "application__company", "contact"
        )
        return Response(
            {
                "applications": JobApplicationSerializer(
                    applications, many=True, context=self.get_serializer_context()
                ).data,
                "events": ApplicationEventSerializer(events, many=True).data,
            }
        )


class JobApplicationViewSet(viewsets.ModelViewSet):
    queryset = JobApplication.objects.select_related(*APPLICATION_RELATED).prefetch_related(
        Prefetch("contacts", queryset=Contact.objects.order_by("full_name"))
    )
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
        complete_next_action(application)
        return Response(self.get_serializer(application).data)


class ApplicationEventViewSet(viewsets.ModelViewSet):
    queryset = ApplicationEvent.objects.select_related("application__company", "contact")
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

    queryset = Attachment.objects.visible()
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
        instance.remove()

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

    queryset = Prospect.objects.select_related("company", "contact", "application")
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
            events = prospect.events.select_related("contact")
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
            application, created = prospects.convert(
                prospect.pk, payload.validated_data["position_title"]
            )
        except prospects.TransitionError as exc:
            raise ValidationError({exc.field: [str(exc)]}) from exc
        application = (
            JobApplication.objects.select_related(*APPLICATION_RELATED)
            .prefetch_related("contacts")
            .get(pk=application.pk)
        )
        return Response(
            JobApplicationSerializer(application, context=self.get_serializer_context()).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


def _choices(text_choices):
    return [{"value": value, "label": label} for value, label in text_choices.choices]


def _catalog_choices(model, *extra):
    """Every item, inactive ones included: they still label existing applications.

    `label` is blank for built-ins, meaning "use the UI translation for the key".
    """
    fields = ("key", "label", *extra, "is_active", "is_default")
    return [
        {"value": row["key"], **{k: v for k, v in row.items() if k != "key"}}
        for row in model.objects.values(*fields)
    ]


@api_view(["GET"])
def choices(request):
    return Response(
        {
            "status": _catalog_choices(
                ApplicationStatus, "color", "counts_as_active", "is_closed"
            ),
            "stage_reached": _catalog_choices(ApplicationStage),
            "source": _catalog_choices(ApplicationSource),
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
        model = self.get_serializer_class().Meta.model
        # Meta.ordering is dropped for aggregate queries, so order explicitly.
        return model.objects.annotate(usage_count=Count("applications")).order_by("order", "id")

    def _save(self, serializer):
        try:
            with transaction.atomic():
                serializer.save()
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
            item.delete()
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
        existing = set(model.objects.values_list("id", flat=True))
        if len(ids) != len(set(ids)) or set(ids) != existing:
            return Response(
                {"ids": ["Send every item id exactly once."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            for position, pk in enumerate(ids):
                model.objects.filter(pk=pk).update(order=position)
        return Response(self.get_serializer(self.get_queryset(), many=True).data)


class ApplicationStatusViewSet(CatalogViewSet):
    serializer_class = ApplicationStatusSerializer
    queryset = ApplicationStatus.objects.none()


class ApplicationSourceViewSet(CatalogViewSet):
    serializer_class = ApplicationSourceSerializer
    queryset = ApplicationSource.objects.none()


class ApplicationStageViewSet(CatalogViewSet):
    serializer_class = ApplicationStageSerializer
    queryset = ApplicationStage.objects.none()


@api_view(["GET", "PATCH", "PUT"])
def app_settings(request):
    obj = AppSettings.load()
    if request.method == "GET":
        return Response(AppSettingsSerializer(obj).data)
    serializer = AppSettingsSerializer(obj, data=request.data, partial=request.method == "PATCH")
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


WEEKS_IN_DASHBOARD = 8


def _applications_per_week(today):
    current_week_start = today - dt.timedelta(days=today.weekday())
    first_week_start = current_week_start - dt.timedelta(weeks=WEEKS_IN_DASHBOARD - 1)
    applied_dates = JobApplication.objects.filter(applied_at__gte=first_week_start).values_list(
        "applied_at", flat=True
    )
    buckets = {first_week_start + dt.timedelta(weeks=i): 0 for i in range(WEEKS_IN_DASHBOARD)}
    for applied in applied_dates:
        week_start = applied - dt.timedelta(days=applied.weekday())
        if week_start in buckets:
            buckets[week_start] += 1
    return [{"week_start": week.isoformat(), "count": n} for week, n in buckets.items()]


NEXT_ACTIONS_IN_DASHBOARD = 10
NEXT_ACTIONS_HORIZON_DAYS = 7


def _next_actions(request, today):
    """Open applications with a next step, soonest (so overdue) first."""
    pending = JobApplication.objects.with_next_action()
    week_end = today + dt.timedelta(days=NEXT_ACTIONS_HORIZON_DAYS)
    counts = pending.aggregate(
        total=Count("id"),
        overdue_count=Count("id", filter=Q(next_action_due__lt=today)),
        today_count=Count("id", filter=Q(next_action_due=today)),
        next_7_days_count=Count(
            "id", filter=Q(next_action_due__gt=today, next_action_due__lte=week_end)
        ),
    )
    applications = (
        pending.select_related(*APPLICATION_RELATED)
        .prefetch_related("contacts")
        .order_by("next_action_due", "id")[:NEXT_ACTIONS_IN_DASHBOARD]
    )
    return {
        **counts,
        "applications": JobApplicationSerializer(
            applications, many=True, context={"request": request}
        ).data,
    }


@api_view(["GET"])
def dashboard(request):
    today = local_today()
    counts = dict(
        JobApplication.objects.values_list("status").annotate(n=Count("id")).order_by()
    )
    # Every catalog status in board order; the dict keeps that order in the JSON.
    status_counts = {
        key: counts.get(key, 0)
        for key in ApplicationStatus.objects.values_list("key", flat=True)
    }

    stale_qs = (
        JobApplication.objects.stale()
        .select_related(*APPLICATION_RELATED)
        .prefetch_related("contacts")
        .order_by("reference_date")
    )
    recent_events = ApplicationEvent.objects.select_related(
        "application__company", "contact"
    ).order_by("-date", "-id")[:10]

    return Response(
        {
            "total": sum(status_counts.values()),
            "status_counts": status_counts,
            "stale_count": stale_qs.count(),
            "stale_applications": JobApplicationSerializer(
                stale_qs[:20], many=True, context={"request": request}
            ).data,
            "next_actions": _next_actions(request, today),
            "applications_per_week": _applications_per_week(today),
            "recent_events": ApplicationEventSerializer(recent_events, many=True).data,
        }
    )


@api_view(["GET"])
def conversion_metrics(request):
    """Funnel per source or CV variant; the metric definitions live in tracker/metrics.py."""
    period = request.query_params.get("period", metrics.DEFAULT_PERIOD)
    group_by = request.query_params.get("group_by", metrics.DEFAULT_GROUP_BY)
    errors = {}
    if period not in metrics.PERIODS:
        errors["period"] = [f"Use one of: {', '.join(metrics.PERIODS)}."]
    if group_by not in metrics.GROUP_FIELDS:
        errors["group_by"] = [f"Use one of: {', '.join(metrics.GROUP_FIELDS)}."]
    if errors:
        raise ValidationError(errors)
    return Response(metrics.conversion(period, group_by))


@api_view(["GET"])
def prospect_metrics(request):
    """Outreach results per segment and channel; definitions in tracker/metrics.py."""
    period = request.query_params.get("period", metrics.DEFAULT_PERIOD)
    if period not in metrics.PERIODS:
        raise ValidationError({"period": [f"Use one of: {', '.join(metrics.PERIODS)}."]})
    return Response(metrics.prospects(period))


class NotificationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """In-app notifications. Listing first generates the ones that are due (lazy sync)."""

    queryset = Notification.objects.select_related(
        "application__company", "prospect__company", "prospect__contact"
    )
    serializer_class = NotificationSerializer
    # The list is bounded by the number of stale applications, and the badge needs it whole.
    pagination_class = None
    filter_backends = []

    def list(self, request, *args, **kwargs):
        with transaction.atomic():
            sync_stale_notifications()
        visible = self.get_queryset().visible()
        return Response(
            {
                "count": visible.count(),
                "unread_count": visible.unread().count(),
                "results": self.get_serializer(visible, many=True).data,
            }
        )

    @action(detail=True, methods=["post"])
    def read(self, request, pk=None):
        notification = self.get_object()
        notification.mark_read()
        return Response(self.get_serializer(notification).data)

    @action(detail=True, methods=["post"])
    def dismiss(self, request, pk=None):
        notification = self.get_object()
        notification.dismiss()
        return Response(self.get_serializer(notification).data)

    @action(detail=False, methods=["post"], url_path="read-all")
    def read_all(self, request):
        marked = Notification.objects.visible().unread().update(read_at=timezone.now())
        return Response({"marked_read": marked, "unread_count": 0})
