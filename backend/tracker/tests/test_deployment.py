"""The Docker deployment files: what they promise is what the app relies on."""

import os
import shutil
import stat
import subprocess
from pathlib import Path

import pytest
from django.conf import settings

BACKEND = Path(settings.BASE_DIR)
ROOT = BACKEND.parent
needs_sh = pytest.mark.skipif(shutil.which("sh") is None, reason="needs a POSIX shell")


def test_the_app_is_only_published_on_loopback():
    # It has no login: anyone who reaches the port reads every stored CV.
    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    assert '"127.0.0.1:${FRONTEND_PORT:-8080}:80"' in compose


def test_throttles_trust_exactly_the_nginx_proxy():
    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    assert 'DRF_NUM_PROXIES: "1"' in compose


def test_the_page_may_only_load_images_from_the_app():
    # A reply can carry a markdown image: its URL must not be able to leak data.
    nginx = (ROOT / "frontend/nginx.conf").read_text(encoding="utf-8")
    assert "img-src 'self' data:" in nginx
    assert "script-src 'self'" in nginx


def stub(tmp_path, name, body):
    folder = tmp_path / "bin"
    folder.mkdir(exist_ok=True)
    path = folder / name
    path.write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8", newline="\n")
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


def run_script(name, tmp_path, *args, **env):
    copy = tmp_path / name
    copy.write_bytes((BACKEND / name).read_bytes().replace(b"\r\n", b"\n"))
    path = f"{tmp_path / 'bin'}{os.pathsep}{os.environ['PATH']}"
    return subprocess.run(
        ["sh", copy.as_posix(), *args],
        env={**os.environ, "PATH": path, **env},
        capture_output=True,
        text=True,
        timeout=30,
    )


@needs_sh
def test_the_media_copy_runs_even_when_the_database_backup_fails(tmp_path):
    calls = tmp_path / "calls.log"
    stub(tmp_path, "python", f'echo "$2" >> "{calls.as_posix()}"; [ "$2" != backup_db ]')
    stub(tmp_path, "sleep", 'kill -TERM "$PPID"')
    result = run_script("backup-loop.sh", tmp_path)
    assert calls.read_text().split() == ["backup_db", "backup_media"]
    assert "ERROR" in result.stdout


@needs_sh
def test_a_clean_run_is_reported_as_ok(tmp_path):
    stub(tmp_path, "python", "exit 0")
    stub(tmp_path, "sleep", 'kill -TERM "$PPID"')
    result = run_script("backup-loop.sh", tmp_path)
    assert "Backup OK" in result.stdout
    assert "ERROR" not in result.stdout


@needs_sh
def test_the_entrypoint_creates_the_media_folder(tmp_path):
    stub(tmp_path, "python", "exit 0")
    media = tmp_path / "data/media"
    result = run_script("docker-entrypoint.sh", tmp_path, "true", DJANGO_MEDIA_ROOT=media.as_posix())
    assert result.returncode == 0, result.stderr
    assert media.is_dir()


@needs_sh
def test_the_entrypoint_stops_when_the_media_folder_cannot_be_created(tmp_path):
    stub(tmp_path, "python", "exit 0")
    blocker = tmp_path / "file"
    blocker.write_text("x")
    media = (blocker / "media").as_posix()
    result = run_script("docker-entrypoint.sh", tmp_path, "true", DJANGO_MEDIA_ROOT=media)
    assert result.returncode != 0
    assert "media" in result.stdout + result.stderr
