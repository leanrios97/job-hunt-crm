"""/api/attachments/: multipart upload, content validation, download and deletion."""

import io
import zipfile

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import OperationalError
from django.db.models.sql.compiler import SQLInsertCompiler

from tracker import attachments, views
from tracker.models import Attachment

URL = "/api/attachments/"
PDF = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"
PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + b"\x00" * 32
# What Chrome sends when following a link: DRF negotiation must not answer 406.
BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"


def zip_bytes(*names):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name in names or ("notes.txt",):
            archive.writestr(name, "<x/>")
    return buffer.getvalue()


def docx_bytes():
    return zip_bytes("[Content_Types].xml", "_rels/.rels", "word/document.xml")


def upload_file(content=PDF, name="cv.pdf", content_type="application/pdf"):
    return SimpleUploadedFile(name, content, content_type=content_type)


def upload(api, file=None, **extra):
    data = {"file": file or upload_file(), **extra.pop("data", {})}
    return api.post(URL, data, format="multipart", **extra)


@pytest.fixture(autouse=True)
def clear_throttle_history():
    cache.clear()
    yield
    cache.clear()


# --- Upload -----------------------------------------------------------------


def test_upload_stores_the_file_under_a_generated_name(api, db, media_root):
    response = upload(api, upload_file(name="my cv.pdf"))
    assert response.status_code == 201
    body = response.json()
    assert body["original_name"] == "my cv.pdf"
    assert body["media_type"] == "application/pdf"
    assert body["size"] == len(PDF)
    assert body["application"] is None
    assert body["download_url"] == f"/api/attachments/{body['id']}/download/"
    stored = Attachment.objects.get(pk=body["id"])
    assert "my cv" not in stored.file.name
    assert stored.file.name.endswith(".pdf")
    assert (media_root / stored.file.name).read_bytes() == PDF


def test_upload_links_the_application(api, make_application, media_root):
    application = make_application()
    response = upload(api, data={"application": application.id})
    assert response.status_code == 201
    assert response.json()["application"] == application.id


def test_unknown_application_is_rejected(api, db, media_root):
    assert upload(api, data={"application": 999}).status_code == 400


@pytest.mark.parametrize(
    ("content", "name", "media_type"),
    [
        (PDF, "a.pdf", "application/pdf"),
        (PNG, "a.png", "image/png"),
        (b"\xff\xd8\xff\xe0" + b"\x00" * 32, "a.jpg", "image/jpeg"),
        (b"GIF89a" + b"\x00" * 32, "a.gif", "image/gif"),
        (b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"\x00" * 32, "a.webp", "image/webp"),
        (docx_bytes(), "a.docx", attachments.DOCX),
        (zip_bytes("docProps/app.xml", "word/document.xml"), "a.docx", attachments.DOCX),
        ("Hola, ¿qué tal?".encode(), "a.txt", "text/plain"),
    ],
)
def test_allowed_types_are_detected_from_the_content(api, db, media_root, content, name, media_type):
    # The browser's declared type is ignored: the content decides.
    response = upload(api, upload_file(content, name, "application/octet-stream"))
    assert response.status_code == 201, response.content
    assert response.json()["media_type"] == media_type


@pytest.mark.parametrize(
    ("content", "name", "declared"),
    [
        (b"<script>alert(1)</script>", "cv.pdf", "application/pdf"),
        (b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>", "a.svg", "image/svg+xml"),
        (b"<html><script>alert(1)</script></html>", "a.html", "text/html"),
        (b"MZ\x90\x00" + b"\x00" * 64, "a.png", "image/png"),
        (zip_bytes(), "a.docx", attachments.DOCX),
        (b"plain\x00binary", "a.txt", "text/plain"),
        (b"\xff\xfe\x00bad", "a.txt", "text/plain"),
    ],
)
def test_other_content_is_rejected_whatever_it_claims_to_be(api, db, media_root, content, name, declared):
    response = upload(api, upload_file(content, name, declared))
    assert response.status_code == 400
    assert not Attachment.objects.exists()
    assert not list(media_root.rglob("*.*"))


def test_empty_file_is_rejected(api, db, media_root):
    assert upload(api, upload_file(b"")).status_code == 400


def test_oversized_file_is_rejected(api, db, media_root, monkeypatch):
    monkeypatch.setattr(attachments, "MAX_UPLOAD_BYTES", len(PDF) - 1)
    response = upload(api)
    assert response.status_code == 400
    assert not Attachment.objects.exists()


def test_a_file_of_exactly_the_limit_is_accepted(api, db, media_root, monkeypatch):
    monkeypatch.setattr(attachments, "MAX_UPLOAD_BYTES", len(PDF))
    assert upload(api).status_code == 201


def test_a_long_text_may_cut_a_character_where_the_sniffing_stops(api, db, media_root):
    content = b"a" * (attachments.SNIFF_BYTES - 1) + "é".encode() + b" and more"
    response = upload(api, upload_file(content, "a.txt", "text/plain"))
    assert response.status_code == 201
    assert response.json()["media_type"] == "text/plain"


def test_invalid_bytes_earlier_in_a_long_text_are_rejected(api, db, media_root):
    content = b"a" * 100 + b"\xff" + b"a" * attachments.SNIFF_BYTES
    assert upload(api, upload_file(content, "a.txt", "text/plain")).status_code == 400


def test_a_short_text_ending_in_half_a_character_is_rejected(api, db, media_root):
    assert upload(api, upload_file(b"abc\xc3", "a.txt", "text/plain")).status_code == 400


def test_a_failed_insert_leaves_no_file_behind(api, db, media_root, monkeypatch):
    original = SQLInsertCompiler.as_sql

    def write_the_file_then_fail(self):
        original(self)
        raise OperationalError("database is locked")

    monkeypatch.setattr(SQLInsertCompiler, "as_sql", write_the_file_then_fail)
    with pytest.raises(OperationalError):
        upload(api)
    assert not [path for path in media_root.rglob("*") if path.is_file()]


def test_a_long_name_is_cut_keeping_its_extension(api, db, media_root):
    response = upload(api, upload_file(name=f"{'a' * 300}.pdf"))
    assert response.status_code == 201
    name = response.json()["original_name"]
    assert len(name) <= 255
    assert name.endswith(".pdf")


def test_json_uploads_are_refused(api, db, media_root):
    assert api.post(URL, {"file": "x"}, format="json").status_code == 415


# --- Origin guard and throttle ----------------------------------------------


def test_foreign_origin_cannot_upload(api, db, media_root):
    response = upload(api, HTTP_ORIGIN="https://evil.example")
    assert response.status_code == 403
    assert not Attachment.objects.exists()


def test_foreign_origin_cannot_delete(api, db, media_root):
    attachment_id = upload(api).json()["id"]
    response = api.delete(f"{URL}{attachment_id}/", HTTP_ORIGIN="https://evil.example")
    assert response.status_code == 403
    assert Attachment.objects.filter(pk=attachment_id).exists()


@pytest.mark.parametrize("origin", ["http://localhost:5173", "http://testserver"])
def test_same_app_origins_can_upload(api, db, media_root, origin):
    assert upload(api, HTTP_ORIGIN=origin).status_code == 201


def test_uploads_are_throttled(api, db, media_root, monkeypatch):
    monkeypatch.setattr(views.UploadThrottle, "rate", "2/min", raising=False)
    assert [upload(api).status_code for _ in range(3)] == [201, 201, 429]


@pytest.fixture
def behind_nginx(settings, monkeypatch):
    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "NUM_PROXIES": 1}
    monkeypatch.setattr(views.UploadThrottle, "rate", "2/min", raising=False)


def forwarded(api, chain):
    return upload(api, HTTP_X_FORWARDED_FOR=chain, REMOTE_ADDR="172.18.0.5").status_code


def test_a_spoofed_forwarded_header_does_not_dodge_the_throttle(api, db, media_root, behind_nginx):
    # nginx appends the real address after whatever the client sent.
    statuses = [forwarded(api, f"10.0.0.{i}, 203.0.113.7") for i in range(3)]
    assert statuses == [201, 201, 429]


def test_each_client_behind_nginx_has_its_own_limit(api, db, media_root, behind_nginx):
    statuses = [forwarded(api, f"203.0.113.{i}") for i in range(3)]
    assert statuses == [201, 201, 201]


def test_without_a_proxy_the_forwarded_header_is_ignored(api, db, media_root, monkeypatch):
    monkeypatch.setattr(views.UploadThrottle, "rate", "2/min", raising=False)
    statuses = [upload(api, HTTP_X_FORWARDED_FOR=f"10.0.0.{i}").status_code for i in range(3)]
    assert statuses == [201, 201, 429]


# --- Reading ----------------------------------------------------------------


def test_list_filters_by_application(api, make_application, media_root):
    application = make_application()
    linked = upload(api, data={"application": application.id}).json()["id"]
    upload(api)
    results = api.get(URL, {"application": application.id}).json()["results"]
    assert [row["id"] for row in results] == [linked]


def test_download_is_forced_and_cannot_be_sniffed(api, db, media_root):
    attachment_id = upload(api, upload_file(name="my cv.pdf")).json()["id"]
    response = api.get(f"{URL}{attachment_id}/download/", HTTP_ACCEPT=BROWSER_ACCEPT)
    assert response.status_code == 200
    assert b"".join(response.streaming_content) == PDF
    assert response["Content-Type"] == "application/pdf"
    assert response["Content-Disposition"].startswith("attachment;")
    assert "my%20cv.pdf" in response["Content-Disposition"] or "my cv.pdf" in response["Content-Disposition"]
    assert response["X-Content-Type-Options"] == "nosniff"


def test_a_file_missing_from_disk_is_a_404(api, db, media_root):
    attachment_id = upload(api).json()["id"]
    (media_root / Attachment.objects.get(pk=attachment_id).file.name).unlink()
    assert api.get(f"{URL}{attachment_id}/download/").status_code == 404


# --- Deleting ---------------------------------------------------------------


def test_delete_removes_row_and_file(api, db, media_root):
    attachment_id = upload(api).json()["id"]
    path = media_root / Attachment.objects.get(pk=attachment_id).file.name
    assert api.delete(f"{URL}{attachment_id}/").status_code == 204
    assert not Attachment.objects.filter(pk=attachment_id).exists()
    assert not path.exists()


def test_a_delete_decides_from_the_database_not_from_the_loaded_row(api, db, media_root):
    attachment_id = upload(api).json()["id"]
    stale = Attachment.objects.get(pk=attachment_id)
    name = stale.file.name
    Attachment.objects.filter(pk=attachment_id).update(sent_to_assistant=True)
    stale.remove()
    assert (media_root / name).exists()
    assert Attachment.objects.get(pk=attachment_id).deleted_at is not None


def test_a_file_sent_to_the_assistant_keeps_its_bytes_but_disappears(api, db, media_root):
    # Its conversations replay the exact bytes: changing them would invalidate their thinking.
    attachment_id = upload(api).json()["id"]
    Attachment.objects.filter(pk=attachment_id).update(sent_to_assistant=True)
    path = media_root / Attachment.objects.get(pk=attachment_id).file.name

    assert api.delete(f"{URL}{attachment_id}/").status_code == 204

    assert path.exists()
    assert api.get(URL).json()["results"] == []
    assert api.get(f"{URL}{attachment_id}/").status_code == 404
    assert api.get(f"{URL}{attachment_id}/download/").status_code == 404


def test_deleting_the_application_keeps_its_files(api, make_application, media_root):
    application = make_application()
    attachment_id = upload(api, data={"application": application.id}).json()["id"]
    assert api.delete(f"/api/applications/{application.id}/").status_code == 204
    assert Attachment.objects.get(pk=attachment_id).application is None
