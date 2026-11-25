"""Layering rule: the entry layer (views, api modules, serializers) never touches the ORM.

Every endpoint goes view -> service -> repository -> ORM. Queries live in `repositories.py`
(or the read-model modules), use cases in `services.py`.
"""

import ast
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2]
APPS = ["tracker", "opportunities", "resume", "content", "interview", "assistant", "usage"]
ENTRY_FILES = ["views.py", "api.py", "api_settings.py", "serializers.py"]

ORM_NAMES = {
    "Q", "F", "Count", "Sum", "Max", "Min", "Avg", "Prefetch", "Subquery", "OuterRef", "Exists",
    "TruncWeek", "Substr", "NullIf", "transaction",
}
# Query-building methods that only exist on querysets and managers.
ORM_METHODS = {
    "select_related", "prefetch_related", "annotate", "aggregate", "bulk_create", "bulk_update",
    "select_for_update", "get_or_create", "update_or_create",
}


def _entry_modules():
    for app in APPS:
        for name in ENTRY_FILES:
            path = BACKEND / app / name
            if path.exists():
                yield pytest.param(path, id=f"{app}/{name}")


def _violations(path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute):
            if node.attr == "objects":
                found.append((node.lineno, "uses a model manager (.objects)"))
            elif node.attr in ORM_METHODS:
                found.append((node.lineno, f"calls the queryset method .{node.attr}()"))
        elif isinstance(node, ast.ImportFrom) and node.module and node.module.startswith("django.db"):
            for alias in node.names:
                if alias.name in ORM_NAMES:
                    found.append((node.lineno, f"imports the ORM helper {alias.name}"))
    return found


@pytest.mark.parametrize("path", _entry_modules())
def test_entry_layer_does_not_touch_the_orm(path):
    found = _violations(path)
    assert not found, f"{path.relative_to(BACKEND)} reaches the ORM: {found}"


@pytest.mark.parametrize("app", APPS)
def test_every_app_has_a_repository_module(app):
    assert (BACKEND / app / "repositories.py").exists()
