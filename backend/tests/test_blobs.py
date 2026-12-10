import hashlib
import io
from collections.abc import Callable
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.db import Database
from app.main import run_maintenance
from app.models import Blob
from app.services import blobs
from app.services.clock import DAY_MS
from tests.conftest import FakeClock
from tests.sync_helpers import Device


def image_bytes(fmt: str = "PNG", color: str = "red", size: tuple[int, int] = (4, 3)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, format=fmt)
    return out.getvalue()


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def upload(client: TestClient, data: bytes, blob_hash: str | None = None, name: str | None = None) -> Any:
    return client.put(
        f"/api/v1/blobs/{blob_hash or sha(data)}",
        params={"name": name} if name else None,
        content=data,
        headers={"Content-Type": "application/octet-stream"},
    )


def test_blob_endpoints_need_a_session(client: TestClient) -> None:
    data = image_bytes()
    assert client.head(f"/api/v1/blobs/{sha(data)}").status_code == 401
    assert client.get(f"/api/v1/blobs/{sha(data)}").status_code == 401
    assert upload(client, data).status_code == 401


def test_upload_check_and_download(device: Device, settings: Settings) -> None:
    data = image_bytes("JPEG")
    blob_hash = sha(data)
    client = device.client
    assert client.head(f"/api/v1/blobs/{blob_hash}").status_code == 404
    assert upload(client, data).status_code == 204
    assert client.head(f"/api/v1/blobs/{blob_hash}").status_code == 200

    response = client.get(f"/api/v1/blobs/{blob_hash}")
    assert response.status_code == 200
    assert response.content == data
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"] == "private, immutable, max-age=31536000"
    assert blobs.blob_path(settings, blob_hash).read_bytes() == data


def test_the_same_bytes_are_stored_once(
    app: FastAPI, device: Device, make_user: Callable[..., TestClient], settings: Settings
) -> None:
    data = image_bytes()
    other = make_user("b@example.com")
    for client in (device.client, device.client, other):
        assert upload(client, data).status_code == 204
    files = [p for p in blobs.blobs_dir(settings).glob("??/??/*")]
    assert [p.name for p in files] == [sha(data)]
    db: Database = app.state.db
    with db.reader() as session:
        assert session.query(Blob).count() == 2


def test_a_hash_is_not_enough_to_read_someone_elses_blob(
    device: Device, make_user: Callable[..., TestClient]
) -> None:
    data = image_bytes()
    assert upload(device.client, data).status_code == 204
    intruder = make_user("b@example.com")
    assert intruder.head(f"/api/v1/blobs/{sha(data)}").status_code == 404
    response = intruder.get(f"/api/v1/blobs/{sha(data)}")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_uploads_are_verified(device: Device, settings: Settings) -> None:
    data = image_bytes()
    wrong = upload(device.client, data, "0" * 64)
    assert (wrong.status_code, wrong.json()["code"]) == (400, "hash_mismatch")

    text = b"<svg xmlns='http://www.w3.org/2000/svg'/>"
    not_image = upload(device.client, text)
    assert (not_image.status_code, not_image.json()["code"]) == (415, "unsupported_image")

    bmp = image_bytes("BMP")
    assert upload(device.client, bmp).status_code == 415

    assert device.client.put("/api/v1/blobs/not-a-hash", content=data).status_code == 422
    assert list(blobs.blobs_dir(settings).glob("??/??/*")) == []
    assert list((blobs.blobs_dir(settings) / "tmp").glob("*")) == []


def test_uploads_over_the_limit_are_refused(admin: TestClient, device: Device) -> None:
    assert admin.patch("/api/v1/admin/settings", json={"max_image_mb": 1}).status_code == 200
    data = image_bytes("PNG") + b"\0" * (1024 * 1024)
    response = upload(device.client, data)
    assert (response.status_code, response.json()["code"]) == (413, "too_large")

    # A chunked upload has no Content-Length; the limit is enforced while streaming.
    chunked = device.client.put(f"/api/v1/blobs/{sha(data)}", content=iter([data[:1000], data[1000:]]))
    assert chunked.status_code == 413


def test_files_are_checked_by_extension_and_served_as_downloads(device: Device) -> None:
    client = device.client
    # Not looked inside: HTML named as a text file is stored, but never served as HTML.
    data = b"<script>alert(1)</script>"
    assert upload(client, data, name='Notes "Q1".TXT').status_code == 204
    response = client.get(f"/api/v1/blobs/{sha(data)}")
    assert response.content == data
    assert response.headers["content-type"].startswith("text/plain")
    assert response.headers["content-disposition"] == "attachment; filename*=utf-8''Notes%20%22Q1%22.TXT"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in response.headers.get_list("content-security-policy")

    for name in ("page.html", "image.svg", "no-extension", "archive.pdf.exe"):
        refused = upload(client, data + name.encode(), name=name)
        assert (refused.status_code, refused.json()["code"]) == (415, "unsupported_file"), name


def test_files_of_a_type_added_by_an_admin_are_served_as_bytes(admin: TestClient, device: Device) -> None:
    data = b"<gpx/>"
    assert upload(device.client, data, name="ride.gpx").status_code == 415
    assert admin.patch("/api/v1/admin/settings", json={"file_types": ["gpx"]}).status_code == 200
    assert upload(device.client, data, name="ride.gpx").status_code == 204
    response = device.client.get(f"/api/v1/blobs/{sha(data)}")
    assert response.headers["content-type"] == "application/octet-stream"
    assert response.headers["content-disposition"] == 'attachment; filename="ride.gpx"'


def test_files_have_their_own_size_limit(admin: TestClient, device: Device) -> None:
    data = b"%PDF" + b"\0" * (2 * 1024 * 1024)
    assert admin.patch("/api/v1/admin/settings", json={"max_image_mb": 1}).status_code == 200
    assert upload(device.client, data, name="big.pdf").status_code == 204
    assert admin.patch("/api/v1/admin/settings", json={"max_file_mb": 1}).status_code == 200
    refused = upload(device.client, data + b"\0", name="big.pdf")
    assert (refused.status_code, refused.json()["code"]) == (413, "too_large")


def test_a_hash_is_not_enough_to_read_someone_elses_file(
    device: Device, make_user: Callable[..., TestClient]
) -> None:
    data = b"private"
    assert upload(device.client, data, name="secret.txt").status_code == 204
    intruder = make_user("b@example.com")
    assert intruder.get(f"/api/v1/blobs/{sha(data)}").status_code == 404


def test_accepted_formats(device: Device) -> None:
    for fmt in ("PNG", "JPEG", "WEBP", "GIF"):
        assert upload(device.client, image_bytes(fmt, color="blue")).status_code == 204, fmt


def test_unreferenced_uploads_go_after_the_grace_period(
    app: FastAPI, device: Device, settings: Settings, fake_clock: FakeClock
) -> None:
    data = image_bytes()
    assert upload(device.client, data).status_code == 204

    # A fresh upload may still be waiting for the op that links it, so nothing goes at once.
    run_maintenance(app, clean_up=False)
    assert blobs.blob_path(settings, sha(data)).exists()

    fake_clock.advance(2 * DAY_MS)
    run_maintenance(app, clean_up=False)
    assert not blobs.blob_path(settings, sha(data)).exists()
    assert device.client.head(f"/api/v1/blobs/{sha(data)}").status_code == 404


def test_cleanup_keeps_a_file_another_user_still_has(
    app: FastAPI, device: Device, make_user: Callable[..., TestClient], fake_clock: FakeClock
) -> None:
    data = image_bytes()
    other = Device(make_user("b@example.com"))
    assert upload(device.client, data).status_code == 204
    fake_clock.advance(2 * DAY_MS)
    assert upload(other.client, data).status_code == 204
    run_maintenance(app, clean_up=False)
    assert device.client.head(f"/api/v1/blobs/{sha(data)}").status_code == 404
    assert other.client.get(f"/api/v1/blobs/{sha(data)}").content == data
