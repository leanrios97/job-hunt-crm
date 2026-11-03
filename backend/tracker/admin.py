from django.contrib import admin, messages

from .models import (
    AppSettings,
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
)


class CatalogAdmin(admin.ModelAdmin):
    """The Settings page is the main editor; the admin keeps the same invariants.

    Changes go through the change form, whose model validation enforces the default rules
    (so `is_active` is not list-editable), the key never changes once created, and the
    default item cannot be deleted.
    """

    list_display = ["key", "__str__", "order", "is_active", "is_default"]
    list_editable = ["order"]
    ordering = ["order", "id"]

    def get_readonly_fields(self, request, obj=None):
        return ["key"] if obj is not None else []

    def has_delete_permission(self, request, obj=None):
        if obj is not None and obj.is_default:
            return False
        return super().has_delete_permission(request, obj)

    def delete_queryset(self, request, queryset):
        if queryset.filter(is_default=True).exists():
            self.message_user(
                request, "The default item was kept: it cannot be deleted.", messages.WARNING
            )
            queryset = queryset.exclude(is_default=True)
        super().delete_queryset(request, queryset)


@admin.register(ApplicationStatus)
class ApplicationStatusAdmin(CatalogAdmin):
    list_display = [*CatalogAdmin.list_display, "color", "counts_as_active", "is_closed"]


admin.site.register(ApplicationSource, CatalogAdmin)
admin.site.register(ApplicationStage, CatalogAdmin)


@admin.register(AppSettings)
class AppSettingsAdmin(admin.ModelAdmin):
    # A single row that the app reads on every stale check: edit it, never remove it.
    def has_add_permission(self, request):
        return not AppSettings.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


class ContactInline(admin.TabularInline):
    model = Contact
    extra = 0
    fields = ["full_name", "role", "email", "phone"]


class EventInline(admin.TabularInline):
    model = ApplicationEvent
    extra = 0
    fields = ["date", "event_type", "contact", "description"]


@admin.register(Company)
class CompanyAdmin(admin.ModelAdmin):
    list_display = ["name", "industry", "location", "website"]
    search_fields = ["name", "industry", "location"]
    inlines = [ContactInline]


@admin.register(Contact)
class ContactAdmin(admin.ModelAdmin):
    list_display = ["full_name", "role", "company", "email", "phone"]
    list_filter = ["company"]
    search_fields = ["full_name", "email", "company__name"]


@admin.register(JobApplication)
class JobApplicationAdmin(admin.ModelAdmin):
    list_display = [
        "position_title", "company", "status", "stage_reached", "source",
        "applied_at", "last_contact_at",
    ]
    list_filter = ["status", "stage_reached", "source"]
    search_fields = ["position_title", "company__name", "contacts__full_name", "notes"]
    date_hierarchy = "applied_at"
    filter_horizontal = ["contacts"]
    inlines = [EventInline]


@admin.register(ApplicationEvent)
class ApplicationEventAdmin(admin.ModelAdmin):
    list_display = ["date", "event_type", "application", "contact"]
    list_filter = ["event_type"]
    search_fields = ["description", "application__position_title", "contact__full_name"]


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = [
        "__str__", "kind", "reference_date", "created_at", "read_at", "dismissed_at",
    ]
    list_filter = ["kind"]
    search_fields = [
        "application__position_title", "application__company__name", "prospect__company__name",
    ]


class ProspectEventInline(admin.TabularInline):
    model = ProspectEvent
    extra = 0
    fields = ["date", "event_type", "contact", "description"]


@admin.register(Prospect)
class ProspectAdmin(admin.ModelAdmin):
    list_display = [
        "company", "contact", "segment", "channel", "status", "sent_at", "next_action_due",
    ]
    list_filter = ["status", "segment", "channel"]
    search_fields = ["company__name", "contact__full_name", "hook", "notes"]
    inlines = [ProspectEventInline]
