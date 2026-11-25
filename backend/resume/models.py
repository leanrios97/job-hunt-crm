from django.db import models


class Profile(models.Model):
    """Singleton holding the master CV data. Always stored with pk=1."""

    SINGLETON_PK = 1

    full_name = models.CharField(max_length=200, blank=True)
    headline = models.CharField(max_length=250, blank=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=50, blank=True)
    location = models.CharField(max_length=150, blank=True)
    linkedin_url = models.URLField(blank=True)
    github_url = models.URLField(blank=True)
    portfolio_url = models.URLField(blank=True)
    summary = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.full_name or "Profile"

    def save(self, *args, **kwargs):
        self.pk = self.SINGLETON_PK
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=cls.SINGLETON_PK)
        return obj


class ProfileSection(models.Model):
    order = models.PositiveIntegerField(default=0)

    class Meta:
        abstract = True
        ordering = ["order", "id"]


class Experience(ProfileSection):
    class EmploymentType(models.TextChoices):
        EMPLOYEE = "employee", "Employee"
        FREELANCE = "freelance", "Freelance"

    profile = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="experiences")
    company = models.CharField(max_length=200)
    role = models.CharField(max_length=200)
    location = models.CharField(max_length=150, blank=True)
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)
    description = models.TextField(blank=True)
    highlights = models.TextField(blank=True, help_text="One highlight per line.")
    employment_type = models.CharField(
        max_length=20, choices=EmploymentType.choices, default=EmploymentType.EMPLOYEE
    )

    class Meta(ProfileSection.Meta):
        pass

    def __str__(self):
        return f"{self.role} @ {self.company}"

    @property
    def highlight_list(self):
        return [line.strip() for line in self.highlights.splitlines() if line.strip()]


class Education(ProfileSection):
    profile = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="education")
    institution = models.CharField(max_length=200)
    degree = models.CharField(max_length=200)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)

    class Meta(ProfileSection.Meta):
        verbose_name_plural = "education"

    def __str__(self):
        return f"{self.degree} - {self.institution}"


class Skill(ProfileSection):
    profile = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="skills")
    name = models.CharField(max_length=100)
    category = models.CharField(max_length=100, blank=True)
    level = models.CharField(max_length=50, blank=True)

    class Meta(ProfileSection.Meta):
        pass

    def __str__(self):
        return self.name


class Project(ProfileSection):
    profile = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="projects")
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    url = models.URLField(blank=True)
    tech = models.CharField(max_length=300, blank=True)
    experience = models.ForeignKey(
        Experience,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="projects",
        help_text="The job or freelance work it was built in. Empty for personal projects.",
    )

    class Meta(ProfileSection.Meta):
        pass

    def __str__(self):
        return self.name


class CVVariant(models.Model):
    class Language(models.TextChoices):
        EN = "en", "English"
        ES = "es", "Spanish"

    name = models.CharField(max_length=150)
    target_role = models.CharField(max_length=200, blank=True)
    custom_summary = models.TextField(
        blank=True, help_text="Overrides the profile summary when set."
    )
    experiences = models.ManyToManyField(Experience, blank=True, related_name="cv_variants")
    skills = models.ManyToManyField(Skill, blank=True, related_name="cv_variants")
    projects = models.ManyToManyField(Project, blank=True, related_name="cv_variants")
    language = models.CharField(max_length=2, choices=Language.choices, default=Language.EN)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        verbose_name = "CV variant"

    def __str__(self):
        return self.name

    @staticmethod
    def _pick(selected, all_items):
        """Empty selection means "include everything"."""
        chosen = list(selected.all())
        return chosen if chosen else list(all_items)

    def resolve(self):
        profile = Profile.load()
        return {
            "profile": profile,
            "summary": self.custom_summary.strip() or profile.summary,
            "experiences": self._pick(self.experiences, profile.experiences.all()),
            "skills": self._pick(self.skills, profile.skills.all()),
            "projects": self._pick(self.projects, profile.projects.all()),
            "education": list(profile.education.all()),
        }
