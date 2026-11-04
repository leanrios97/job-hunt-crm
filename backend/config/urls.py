from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from assistant import api as assistant_api
from assistant import views as assistant_views
from resume import views as resume_views
from tracker import views as tracker_views
from usage import api as usage_api

router = DefaultRouter()
router.register("companies", tracker_views.CompanyViewSet)
router.register("contacts", tracker_views.ContactViewSet)
router.register("applications", tracker_views.JobApplicationViewSet)
router.register("events", tracker_views.ApplicationEventViewSet)
router.register("attachments", tracker_views.AttachmentViewSet)
router.register("notifications", tracker_views.NotificationViewSet)
router.register("prospects", tracker_views.ProspectViewSet)
router.register(
    "settings/statuses", tracker_views.ApplicationStatusViewSet, basename="application-status"
)
router.register(
    "settings/sources", tracker_views.ApplicationSourceViewSet, basename="application-source"
)
router.register(
    "settings/stages", tracker_views.ApplicationStageViewSet, basename="application-stage"
)
router.register("profile/experiences", resume_views.ExperienceViewSet, basename="experience")
router.register("profile/education", resume_views.EducationViewSet, basename="education")
router.register("profile/skills", resume_views.SkillViewSet, basename="skill")
router.register("profile/projects", resume_views.ProjectViewSet, basename="project")
router.register("cv-variants", resume_views.CVVariantViewSet)
router.register("assistant/conversations", assistant_api.ConversationViewSet)

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/profile/", resume_views.profile_detail, name="profile"),
    path("api/dashboard/", tracker_views.dashboard, name="dashboard"),
    path(
        "api/metrics/conversion/", tracker_views.conversion_metrics, name="conversion-metrics"
    ),
    path("api/metrics/prospects/", tracker_views.prospect_metrics, name="prospect-metrics"),
    path("api/choices/",tracker_views.choices, name="choices"),
    path("api/settings/", tracker_views.app_settings, name="app-settings"),
    path("api/assistant/chat/", assistant_views.chat, name="assistant-chat"),
    path("api/usage/summary/", usage_api.usage_summary, name="usage-summary"),
    path("api/usage/prices/", usage_api.price_list, name="usage-prices"),
    path("api/usage/prices/refresh/", usage_api.price_refresh, name="usage-prices-refresh"),
    path("api/", include(router.urls)),
]
