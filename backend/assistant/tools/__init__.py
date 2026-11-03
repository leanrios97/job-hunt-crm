"""CRM tools the assistant model can call.

- registry: definitions, input validation and execution (run_tool never raises).
- rows: the compact JSON shapes returned to the model.
- read / write: the tools themselves; importing them registers them.
"""

from . import read, write  # noqa: F401  (registers the tools)
from .registry import TOOLS, ToolError, ToolOutcome, definitions, register_tool, run_tool, validate

__all__ = ["TOOLS", "ToolError", "ToolOutcome", "definitions", "register_tool", "run_tool", "validate"]
