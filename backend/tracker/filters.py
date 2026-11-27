import django_filters as filters
from django.db.models import F, Q
from django.db.models.functions import Coalesce
from rest_framework.filters import OrderingFilter

from . import metrics
from .models import (
    ApplicationEvent,
    ApplicationSource,
    ApplicationStage,
    Attachment,
    Contact,
    JobApplication,
    Prospect,
)


def csv_values(data, name, value):
    """Every value of a repeated and/or comma-separated query param (`?x=a&x=b,c`)."""
    raw = data.getlist(name) if hasattr(data, "getlist") else [value]
    return [item for chunk in raw for item in chunk.split(",") if item]


class JobApplicationFilter(filters.FilterSet):
    # Accepts `?status=a&status=b` as well as `?status=a,b` (catalog keys).
    status = filters.CharFilter(method="filter_status")
    # Single catalog key; an unknown key is a 400, as with the old choice filters.
    stage_reached = filters.ModelChoiceFilter(
        queryset=ApplicationStage.objects.all(), to_field_name="key"
    )
    source = filters.ModelChoiceFilter(
        queryset=ApplicationSource.objects.all(), to_field_name="key"
    )
    contact = filters.NumberFilter(field_name="contacts__id", distinct=True)
    contact_name = filters.CharFilter(
        field_name="contacts__full_name", lookup_expr="icontains", distinct=True
    )
    applied_at_after = filters.DateFilter(field_name="applied_at", lookup_expr="gte")
    applied_at_before = filters.DateFilter(field_name="applied_at", lookup_expr="lte")
    last_contact_after = filters.DateFilter(field_name="last_contact_at", lookup_expr="gte")
    last_contact_before = filters.DateFilter(field_name="last_contact_at", lookup_expr="lte")
    is_stale = filters.BooleanFilter(method="filter_is_stale")
    # Same set as the dashboard ghosting card (metrics.ghosting_queryset), not `is_stale`.
    ghosted = filters.BooleanFilter(method="filter_ghosted")
    next_action_due_after = filters.DateFilter(field_name="next_action_due", lookup_expr="gte")
    next_action_due_before = filters.DateFilter(field_name="next_action_due", lookup_expr="lte")
    has_next_action = filters.BooleanFilter(method="filter_has_next_action")
    # Posting data. Choice filters reject unknown values with a 400.
    work_mode = filters.ChoiceFilter(choices=JobApplication.WorkMode.choices)
    seniority = filters.ChoiceFilter(choices=JobApplication.Seniority.choices)
    salary_currency = filters.ChoiceFilter(choices=JobApplication.Currency.choices)
    # Salary bounds use overlap semantics, so open ranges (only a min or only a max) still
    # match; rows without any amount never match.
    salary_min_gte = filters.NumberFilter(
        method="filter_salary_min_gte",
        help_text="Postings whose range reaches this amount: max (or min if no max) >= value.",
    )
    salary_max_lte = filters.NumberFilter(
        method="filter_salary_max_lte",
        help_text="Postings whose range starts at or below this amount: "
        "min (or max if no min) <= value.",
    )

    class Meta:
        model = JobApplication
        fields = ["company", "cv_variant"]

    def filter_status(self, queryset, name, value):
        # Read every repeated `status` param, each possibly comma separated. Unknown keys
        # simply match nothing.
        statuses = csv_values(self.data, name, value)
        if not statuses:
            return queryset
        return queryset.filter(status__in=statuses)

    def filter_is_stale(self, queryset, name, value):
        if value is None:
            return queryset
        return queryset.stale() if value else queryset.not_stale()

    def filter_ghosted(self, queryset, name, value):
        if value is None:
            return queryset
        ghosted_ids = metrics.ghosting_queryset()[0].values("pk")
        return queryset.filter(pk__in=ghosted_ids) if value else queryset.exclude(pk__in=ghosted_ids)

    def filter_salary_min_gte(self, queryset, name, value):
        return queryset.alias(salary_top=Coalesce("salary_max", "salary_min")).filter(
            salary_top__gte=value
        )

    def filter_salary_max_lte(self, queryset, name, value):
        return queryset.alias(salary_bottom=Coalesce("salary_min", "salary_max")).filter(
            salary_bottom__lte=value
        )

    def filter_has_next_action(self, queryset, name, value):
        # Any recorded next step, whatever the status (closed ones included).
        if value is None:
            return queryset
        has = ~Q(next_action="") & Q(next_action_due__isnull=False)
        return queryset.filter(has) if value else queryset.exclude(has)


class ContactFilter(filters.FilterSet):
    # Accepts `?level=a&level=b` as well as `?level=a,b`; unknown keys match nothing.
    level = filters.CharFilter(method="filter_level")
    # Contacted = targeted by at least one prospect (the `has_prospect` annotation).
    contacted = filters.BooleanFilter(field_name="has_prospect")

    class Meta:
        model = Contact
        fields = ["company"]

    def filter_level(self, queryset, name, value):
        levels = csv_values(self.data, name, value)
        if not levels:
            return queryset
        return queryset.filter(level__in=levels)


class ApplicationEventFilter(filters.FilterSet):
    date_after = filters.DateFilter(field_name="date", lookup_expr="gte")
    date_before = filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = ApplicationEvent
        fields = ["application", "contact", "event_type"]


class AttachmentFilter(filters.FilterSet):
    class Meta:
        model = Attachment
        fields = ["application"]


class NullsLastOrderingFilter(OrderingFilter):
    """OrderingFilter that keeps rows without a value last for the given fields.

    SQLite sorts NULL first ascending; an application without a next step should never
    jump ahead of the dated ones, whichever direction is chosen.
    """

    nulls_last_fields = ("next_action_due",)

    def filter_queryset(self, request, queryset, view):
        ordering = self.get_ordering(request, queryset, view)
        if not ordering:
            return queryset
        return queryset.order_by(*(self._expression(term) for term in ordering))

    def _expression(self, term):
        name = term.lstrip("-")
        if name not in self.nulls_last_fields:
            return term
        field = F(name)
        return field.desc(nulls_last=True) if term.startswith("-") else field.asc(nulls_last=True)


class ProspectFilter(filters.FilterSet):
    # Accepts `?status=a&status=b` as well as `?status=a,b`, like applications.
    status = filters.CharFilter(method="filter_status")
    overdue = filters.BooleanFilter(method="filter_overdue")

    class Meta:
        model = Prospect
        fields = ["segment", "channel", "company", "contact", "language"]

    filter_status = JobApplicationFilter.filter_status

    def filter_overdue(self, queryset, name, value):
        # Open prospects whose next step is due today or earlier.
        if value is None:
            return queryset
        due = queryset.next_action_due()
        return due if value else queryset.exclude(pk__in=due.values("pk"))
