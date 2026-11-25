from django.contrib import admin

from .models import CVVariant, Education, Experience, Profile, Project, Skill


class ExperienceInline(admin.StackedInline):
    model = Experience
    extra = 0


class EducationInline(admin.TabularInline):
    model = Education
    extra = 0


class SkillInline(admin.TabularInline):
    model = Skill
    extra = 0


class ProjectInline(admin.StackedInline):
    model = Project
    extra = 0


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = ["full_name", "headline", "email"]
    inlines = [ExperienceInline, EducationInline, SkillInline, ProjectInline]

    def has_add_permission(self, request):
        return not Profile.objects.exists()


@admin.register(Experience)
class ExperienceAdmin(admin.ModelAdmin):
    list_display = ["role", "company", "employment_type", "start_date", "end_date", "order"]
    list_filter = ["employment_type"]


@admin.register(Education)
class EducationAdmin(admin.ModelAdmin):
    list_display = ["degree", "institution", "start_date", "end_date", "order"]


@admin.register(Skill)
class SkillAdmin(admin.ModelAdmin):
    list_display = ["name", "category", "level", "order"]
    list_filter = ["category"]


@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = ["name", "experience", "tech", "order"]


@admin.register(CVVariant)
class CVVariantAdmin(admin.ModelAdmin):
    list_display = ["name", "target_role", "language"]
    filter_horizontal = ["experiences", "skills", "projects"]
