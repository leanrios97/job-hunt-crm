from rest_framework import serializers

from . import repositories
from .models import CVVariant, Education, Experience, Profile, Project, Skill


class ExperienceSerializer(serializers.ModelSerializer):
    highlight_list = serializers.ListField(child=serializers.CharField(), read_only=True)

    class Meta:
        model = Experience
        fields = [
            "id", "company", "role", "location", "start_date", "end_date",
            "description", "highlights", "highlight_list", "employment_type", "order",
        ]


class EducationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Education
        fields = ["id", "institution", "degree", "start_date", "end_date", "order"]


class SkillSerializer(serializers.ModelSerializer):
    class Meta:
        model = Skill
        fields = ["id", "name", "category", "level", "order"]


class ProjectSerializer(serializers.ModelSerializer):
    # Only experiences of the (singleton) profile can be linked; null means a personal project.
    experience = serializers.PrimaryKeyRelatedField(
        queryset=repositories.profile_experiences(),
        allow_null=True,
        required=False,
    )

    class Meta:
        model = Project
        fields = ["id", "name", "description", "url", "tech", "experience", "order"]


PROFILE_FIELDS = [
    "full_name", "headline", "email", "phone", "location",
    "linkedin_url", "github_url", "portfolio_url", "summary",
]


class ProfileBasicsSerializer(serializers.ModelSerializer):
    class Meta:
        model = Profile
        fields = PROFILE_FIELDS


class ProfileSerializer(serializers.ModelSerializer):
    experiences = ExperienceSerializer(many=True, read_only=True)
    education = EducationSerializer(many=True, read_only=True)
    skills = SkillSerializer(many=True, read_only=True)
    projects = ProjectSerializer(many=True, read_only=True)

    class Meta:
        model = Profile
        fields = PROFILE_FIELDS + ["experiences", "education", "skills", "projects", "updated_at"]


class CVVariantSerializer(serializers.ModelSerializer):
    application_count = serializers.SerializerMethodField()

    class Meta:
        model = CVVariant
        fields = [
            "id", "name", "target_role", "custom_summary", "experiences", "skills",
            "projects", "language", "notes", "application_count", "created_at", "updated_at",
        ]

    def get_application_count(self, obj):
        return obj.applications.count()


def render_cv(variant):
    """Serialize the fully resolved CV (profile + filtered sections + summary override)."""
    data = variant.resolve()
    skills = SkillSerializer(data["skills"], many=True).data

    groups = {}
    for skill in skills:
        groups.setdefault(skill["category"] or "Other", []).append(skill)

    return {
        "variant": {
            "id": variant.id,
            "name": variant.name,
            "target_role": variant.target_role,
            "language": variant.language,
        },
        "profile": ProfileBasicsSerializer(data["profile"]).data,
        "summary": data["summary"],
        "experiences": ExperienceSerializer(data["experiences"], many=True).data,
        "education": EducationSerializer(data["education"], many=True).data,
        "skills": skills,
        "skill_groups": [{"category": c, "skills": s} for c, s in groups.items()],
        "projects": ProjectSerializer(data["projects"], many=True).data,
    }
