from django.contrib import admin

from .models import FetchRun, Opportunity, SearchPreferences


@admin.register(Opportunity)
class OpportunityAdmin(admin.ModelAdmin):
    list_display = ["title", "company_name", "score", "ai_score", "status", "work_mode", "published_at"]
    list_filter = ["status", "source", "work_mode", "seniority"]
    search_fields = ["title", "company_name", "external_id"]
    raw_id_fields = ["application"]


@admin.register(FetchRun)
class FetchRunAdmin(admin.ModelAdmin):
    # fetched_count is what the source returned; billed_items is what Apify charged (the credit guard's input).
    list_display = ["started_at", "source", "trigger", "ok", "fetched_count", "billed_items", "new_count", "filtered_count", "error_code"]
    list_filter = ["ok", "trigger", "error_code"]


admin.site.register(SearchPreferences)
