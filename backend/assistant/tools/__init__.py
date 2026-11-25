"""CRM tools the assistant model can call.

- registry: definitions, input validation and execution (run_tool never raises).
- rows: the compact JSON shapes returned to the model.
- read / write: the tools themselves; importing them registers them.
"""

from . import read, write  # noqa: F401  (registers the tools)
from .registry import TOOLS, ToolError, ToolOutcome, definitions, register_tool, run_tool, validate

__all__ = ["TOOLS", "ToolError", "ToolOutcome", "definitions", "register_tool", "run_tool", "validate"]

# Tools of the optional content module (registers them when that app is installed).
from django.apps import apps as _apps  # noqa: E402

if _apps.is_installed("content"):
    from content.integrations import assistant_tools  # noqa: E402,F401

# Tools of the resume module: the profile, its sections and the CV variants.
if _apps.is_installed("resume"):
    from resume.integrations import assistant_tools as _resume_tools  # noqa: E402,F401
