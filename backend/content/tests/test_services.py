import pytest

from content import services
from content.models import Idea


def test_convert_idea_creates_a_piece_and_marks_the_idea(project):
    idea = Idea.objects.create(project=project, title="Idea", description="d")
    piece = services.convert_idea(idea)
    idea.refresh_from_db()
    assert idea.status == Idea.Status.CONVERTED and idea.converted_piece == piece
    assert piece.title == "Idea" and piece.project == project


def test_a_converted_idea_cannot_be_converted_again(project):
    idea = Idea.objects.create(project=project, title="Idea")
    services.convert_idea(idea)
    with pytest.raises(services.IdeaNotConvertible):
        services.convert_idea(idea)
