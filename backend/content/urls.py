from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("projects", views.ContentProjectViewSet, basename="content-project")
router.register("accounts", views.AccountViewSet, basename="content-account")
router.register("topics", views.TopicViewSet, basename="content-topic")
router.register("ideas", views.IdeaViewSet, basename="content-idea")
router.register("pieces", views.PieceViewSet, basename="content-piece")
router.register("variants", views.PlatformVariantViewSet, basename="content-variant")
router.register("metrics", views.MetricSnapshotViewSet, basename="content-metric")

urlpatterns = [
    path("roadmap/", views.roadmap, name="content-roadmap"),
    path("publications/", views.create_publication, name="content-publication-create"),
    path("export.csv", views.export_csv, name="content-export"),
    path("projects/<int:pk>/export.csv", views.export_project_csv, name="content-project-export"),
    *router.urls,
]
