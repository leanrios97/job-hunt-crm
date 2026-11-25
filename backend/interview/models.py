"""A profile interview: an LLM asks, and what it learns becomes proposals the user reviews.

Proposals never touch the resume models until approved (see interview/apply.py).
"""

import uuid

from django.db import models

THREAD_PREFIX = "interview:"


class InterviewSession(models.Model):
    class Phase(models.TextChoices):
        IDENTITY = "identity", "Identity"
        EDUCATION = "education", "Education"
        EXPERIENCE = "experience", "Experience"
        SKILLS = "skills", "Skills"
        PROJECTS = "projects", "Projects"
        BEHAVIORAL = "behavioral", "Behavioral"
        GOALS = "goals", "Goals"
        REFERENCES = "references", "References"
        DONE = "done", "Done"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # The checkpointer thread of the chat; the prefix tells usage tracking it is an interview.
    thread_id = models.CharField(max_length=100, unique=True, editable=False)
    phase = models.CharField(max_length=20, choices=Phase.choices, default=Phase.IDENTITY)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.thread_id

    def save(self, *args, **kwargs):
        if not self.thread_id:
            self.thread_id = f"{THREAD_PREFIX}{self.id}"
        super().save(*args, **kwargs)


class ProfileProposal(models.Model):
    class Target(models.TextChoices):
        PROFILE = "profile", "Profile"
        EXPERIENCE = "experience", "Experience"
        EDUCATION = "education", "Education"
        SKILL = "skill", "Skill"
        PROJECT = "project", "Project"

    class Op(models.TextChoices):
        CREATE = "create", "Create"
        UPDATE = "update", "Update"
        DELETE = "delete", "Delete"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    session = models.ForeignKey(InterviewSession, on_delete=models.CASCADE, related_name="proposals")
    target = models.CharField(max_length=20, choices=Target.choices)
    op = models.CharField(max_length=10, choices=Op.choices)
    # The row to update or delete; null for creates and for the singleton profile.
    target_id = models.PositiveIntegerField(null=True, blank=True)
    payload = models.JSONField(default=dict, blank=True)
    rationale = models.TextField(blank=True)
    # True when the model inferred the change instead of the user stating it.
    inferred = models.BooleanField(default=False)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self):
        return f"{self.op} {self.target} ({self.status})"
