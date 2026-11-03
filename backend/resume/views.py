from rest_framework import viewsets
from rest_framework.decorators import action, api_view
from rest_framework.response import Response

from .models import CVVariant, Education, Experience, Profile, Project, Skill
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
    profile = Profile.load()
    if request.method in ("PUT", "PATCH"):
        serializer = ProfileBasicsSerializer(
            profile, data=request.data, partial=request.method == "PATCH"
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
    return Response(ProfileSerializer(profile).data)


class ProfileSectionViewSet(viewsets.ModelViewSet):
    """CRUD for a section that always belongs to the singleton profile."""

    ordering_fields = ["order", "id"]

    def get_queryset(self):
        return self.queryset.filter(profile=Profile.load())

    def perform_create(self, serializer):
        serializer.save(profile=Profile.load())


class ExperienceViewSet(ProfileSectionViewSet):
    queryset = Experience.objects.all()
    serializer_class = ExperienceSerializer


class EducationViewSet(ProfileSectionViewSet):
    queryset = Education.objects.all()
    serializer_class = EducationSerializer


class SkillViewSet(ProfileSectionViewSet):
    queryset = Skill.objects.all()
    serializer_class = SkillSerializer
    search_fields = ["name", "category"]


class ProjectViewSet(ProfileSectionViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectSerializer


class CVVariantViewSet(viewsets.ModelViewSet):
    queryset = CVVariant.objects.prefetch_related("experiences", "skills", "projects")
    serializer_class = CVVariantSerializer
    search_fields = ["name", "target_role", "notes"]
    ordering_fields = ["name", "created_at", "updated_at"]

    @action(detail=True, methods=["get"])
    def render(self, request, pk=None):
        return Response(render_cv(self.get_object()))
