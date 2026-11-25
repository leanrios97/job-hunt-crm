from django.urls import include, path

urlpatterns = [path("api/content/", include("content.urls"))]
