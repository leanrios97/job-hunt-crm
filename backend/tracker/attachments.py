"""What can be uploaded: the type comes from the file's content, never from its name or
the browser's claim, so an HTML or SVG file cannot pose as a PDF or an image."""

import zipfile
from pathlib import Path

import filetype

DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF = "application/pdf"
TEXT = "text/plain"
ZIP = "application/zip"
DOCX_MAIN_PART = "word/document.xml"
IMAGES = ("image/gif", "image/jpeg", "image/png", "image/webp")
# Types with a signature. Text has none, so detect_media_type() handles it apart.
ALLOWED_TYPES = (DOCX, PDF, *IMAGES)
EXTENSIONS = {
    DOCX: "docx",
    PDF: "pdf",
    TEXT: "txt",
    "image/gif": "gif",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}

# Same limit as frontend/nginx.conf (client_max_body_size, a little above this).
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_NAME_LENGTH = 255
# Bytes read to recognize a file. A multi-byte character may be cut at the end.
SNIFF_BYTES = 8192
MAX_UTF8_CHARACTER_BYTES = 4


def _is_text(head):
    if b"\x00" in head:
        return False
    try:
        head.decode("utf-8")
    except UnicodeDecodeError as exc:
        cut_at_the_end = exc.start >= len(head) - MAX_UTF8_CHARACTER_BYTES
        return len(head) == SNIFF_BYTES and cut_at_the_end
    return True


def _is_docx(file):
    # Not every writer orders the zip entries the way filetype's signature expects.
    try:
        with zipfile.ZipFile(file) as archive:
            return DOCX_MAIN_PART in archive.namelist()
    except zipfile.BadZipFile:
        return False
    finally:
        file.seek(0)


def detect_media_type(file, name):
    """The allowed media type of an open file, or None when it is not allowed."""
    file.seek(0)
    head = file.read(SNIFF_BYTES)
    file.seek(0)
    kind = filetype.guess(head)
    if kind is None:
        return TEXT if Path(name).suffix.lower() == ".txt" and _is_text(head) else None
    if kind.mime in (DOCX, ZIP):
        return DOCX if _is_docx(file) else None
    return kind.mime if kind.mime in ALLOWED_TYPES else None


def clean_name(name):
    """The name to show for an upload, short enough for the database."""
    path = Path(name.replace("\\", "/"))
    return f"{path.stem[: MAX_NAME_LENGTH - len(path.suffix)]}{path.suffix}"
