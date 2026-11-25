from rest_framework import serializers, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.response import Response

from . import services
from .models import Education, Experience, Project, Skill
from .serializers import (
    CVVariantSerializer,
    EducationSerializer,
    ExperienceSerializer,
    ProfileBasicsSerializer,
    ProfileSerializer,
    ProjectSerializer,
    SkillSerializer,
    render_cv,
)


@api_view(["GET", "PUT", "PATCH"])
def profile_detail(request):
    """Singleton endpoint: GET returns the profile with sections, PUT/PATCH edits the basics."""
    profile = services.load_profile()
    if request.method in ("PUT", "PATCH"):
        serializer = ProfileBasicsSerializer(
            profile, data=request.data, partial=request.method == "PATCH"
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
    return Response(ProfileSerializer(profile).data)


class ReorderSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.IntegerField(), allow_empty=True)


class ProfileSectionViewSet(viewsets.ModelViewSet):
    """CRUD for a section that always belongs to the singleton profile."""

    ordering_fields = ["order", "id"]

    def get_queryset(self):
        return services.section_entries(self.queryset.model)

    def perform_create(self, serializer):
        serializer.save(profile=services.load_profile())

    @action(detail=False, methods=["post"])
    def reorder(self, request):
        """Sets every entry's `order` to its position in `ids`, in one transaction.

        `ids` must list each entry of this section exactly once (no unknown, missing or
        repeated ids); otherwise 400 and nothing changes. Returns the section in its new order.
        """
        payload = ReorderSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        ids = payload.validated_data["ids"]
        if len(set(ids)) != len(ids):
            raise serializers.ValidationError({"ids": ["Each id must appear only once."]})
        try:
            entries = services.reorder_section(self.queryset.model, ids)
        except services.ReorderMismatch:
            raise serializers.ValidationError({"ids": ["Send every entry of this section exactly once."]})
        return Response(self.get_serializer(entries, many=True).data)


class ExperienceViewSet(ProfileSectionViewSet):
    queryset = services.experience_queryset()
    serializer_class = ExperienceSerializer


class EducationViewSet(ProfileSectionViewSet):
    queryset = services.education_queryset()
    serializer_class = EducationSerializer


class SkillViewSet(ProfileSectionViewSet):
    queryset = services.skill_queryset()
    serializer_class = SkillSerializer
    search_fields = ["name", "category"]


class ProjectViewSet(ProfileSectionViewSet):
    queryset = services.project_queryset()
    serializer_class = ProjectSerializer


class CVVariantViewSet(viewsets.ModelViewSet):
    queryset = services.variant_queryset()
    serializer_class = CVVariantSerializer
    search_fields = ["name", "target_role", "notes"]
    ordering_fields = ["name", "created_at", "updated_at"]

    @action(detail=True, methods=["get"])
    def render(self, request, pk=None):
        return Response(render_cv(self.get_object()))
