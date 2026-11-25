"""Test-only settings: registers `content` without touching config/settings.py.

Run with: uv run --directory backend pytest --ds=content.tests.settings content
"""

from config.settings import *  # noqa: F401,F403
from config.settings import INSTALLED_APPS

if "content" not in INSTALLED_APPS:
    INSTALLED_APPS = [*INSTALLED_APPS, "content"]
ROOT_URLCONF = "content.tests.urls"
