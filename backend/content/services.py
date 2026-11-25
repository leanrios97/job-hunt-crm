"""Use cases of the content app: what the views call. Queries live in repositories.py."""

from . import repositories
from .repositories import (  # noqa: F401  (querysets handed to the CRUD viewsets)
    account_queryset,
    idea_queryset,
    metric_queryset,
    piece_queryset,
    project_queryset,
    topic_queryset,
    variant_queryset,
)


class IdeaNotConvertible(Exception):
    def __init__(self, status):
        super().__init__(f"A {status} idea cannot be converted.")


def convert_idea(idea):
    """Turn the idea into a piece of the same project; raises IdeaNotConvertible."""
    piece, blocking_status = repositories.convert_idea_to_piece(idea.pk)
    if piece is None:
        raise IdeaNotConvertible(blocking_status)
    return piece


def published_variants(project):
    """Published variants of the project with their latest metric snapshot."""
    return repositories.published_variants_of_project(project)


def find_project(pk):
    return repositories.find_project(pk)
