import smtplib
from collections.abc import Callable
from email.message import EmailMessage
from typing import ClassVar

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.db import Database
from app.models import Setting
from tests.conftest import ADMIN

SERVER = {
    "host": "mail.example.com",
    "port": 2525,
    "username": "tasks",
    "password": "mail-password",
    "from_address": "tasks@example.com",
    "security": "starttls",
}


def test_email_is_off_until_an_admin_sets_up_a_mail_server(admin: TestClient) -> None:
    assert admin.get("/api/v1/config").json()["email_enabled"] is False
    assert admin.get("/api/v1/admin/smtp").json() == {
        "host": "",
        "port": None,
        "username": "",
        "from_address": "",
        "security": "starttls",
        "password_set": False,
    }
    assert admin.put("/api/v1/admin/smtp", json=SERVER).status_code == 200
    assert admin.get("/api/v1/config").json()["email_enabled"] is True

    # Clearing the server and the sender turns it off again.
    assert admin.put("/api/v1/admin/smtp", json={}).status_code == 200
    assert admin.get("/api/v1/config").json()["email_enabled"] is False


def test_the_password_is_never_shown_and_kept_by_a_save_without_one(app: FastAPI, admin: TestClient) -> None:
    saved = admin.put("/api/v1/admin/smtp", json=SERVER).json()
    assert "password" not in saved
    assert saved["password_set"] is True
    assert "mail-password" not in admin.get("/api/v1/admin/smtp").text

    # The form sends the other fields back with the password left empty.
    changed = admin.put("/api/v1/admin/smtp", json={**SERVER, "port": 587, "password": ""}).json()
    assert (changed["port"], changed["password_set"]) == (587, True)

    # Stored encrypted, not as written.
    db: Database = app.state.db
    with db.reader() as session:
        row = session.get(Setting, "smtp")
        assert row is not None and "mail-password" not in row.value

    # Without a user name there is no sign-in, so the password goes.
    dropped = admin.put("/api/v1/admin/smtp", json={**SERVER, "username": "", "password": ""}).json()
    assert dropped["password_set"] is False


def test_mail_server_settings_are_checked(admin: TestClient) -> None:
    def put(**changes: object) -> dict[str, object]:
        return admin.put("/api/v1/admin/smtp", json={**SERVER, **changes}).json()

    assert put(from_address="")["code"] == "smtp_incomplete"
    assert put(host="")["code"] == "smtp_incomplete"
    assert put(host="mail example.com")["code"] == "smtp_host_invalid"
    assert put(from_address="tasks")["code"] == "invalid_email"
    assert admin.put("/api/v1/admin/smtp", json={**SERVER, "port": 70000}).status_code == 422
    assert admin.put("/api/v1/admin/smtp", json={**SERVER, "security": "tls"}).status_code == 422


def test_only_an_admin_sees_or_sets_the_mail_server(make_user: Callable[..., TestClient]) -> None:
    user = make_user()
    assert user.get("/api/v1/admin/smtp").status_code == 403
    assert user.put("/api/v1/admin/smtp", json=SERVER).status_code == 403


class FakeSmtp:
    """Records messages instead of talking to a mail server."""

    sent: ClassVar[list[EmailMessage]] = []

    def __init__(self, host: str, port: int, timeout: float) -> None:
        del host, port, timeout

    def __enter__(self) -> FakeSmtp:
        return self

    def __exit__(self, *_exc: object) -> None:
        pass

    def starttls(self, context: object) -> None:
        del context

    def login(self, user: str, password: str) -> None:
        del user, password

    def send_message(self, message: EmailMessage) -> None:
        FakeSmtp.sent.append(message)


@pytest.fixture
def mailbox(monkeypatch: pytest.MonkeyPatch) -> list[EmailMessage]:
    FakeSmtp.sent = []
    monkeypatch.setattr(smtplib, "SMTP", FakeSmtp)
    return FakeSmtp.sent


def test_test_email_goes_to_the_admin(admin: TestClient, mailbox: list[EmailMessage]) -> None:
    assert admin.post("/api/v1/admin/test-email").json()["code"] == "email_disabled"
    admin.put("/api/v1/admin/smtp", json=SERVER)
    assert admin.post("/api/v1/admin/test-email").status_code == 204
    assert [m["To"] for m in mailbox] == [ADMIN["email"]]


def test_invites_and_password_resets_go_by_e_mail_once_it_is_set_up(
    admin: TestClient, new_client: Callable[[], TestClient], mailbox: list[EmailMessage]
) -> None:
    stranger = new_client()
    # Without a mail server there is no self-service reset, and invites are links only.
    assert (
        stranger.post("/api/v1/auth/password-reset/request", json={"email": ADMIN["email"]}).status_code
        == 403
    )
    assert admin.post("/api/v1/admin/invites", json={"email": "new@example.com"}).json()["emailed"] is False

    admin.put("/api/v1/admin/smtp", json=SERVER)
    invite = admin.post("/api/v1/admin/invites", json={"email": "friend@example.com"}).json()
    assert invite["emailed"] is True
    assert mailbox[-1]["To"] == "friend@example.com"
    assert invite["url"] in mailbox[-1].get_body(preferencelist=("plain",)).get_content()  # pyright: ignore[reportOptionalMemberAccess]

    # The answer is the same for an unknown address; only a real account gets a message.
    assert (
        stranger.post("/api/v1/auth/password-reset/request", json={"email": "nobody@example.com"}).status_code
        == 204
    )
    assert len(mailbox) == 1
    assert (
        stranger.post("/api/v1/auth/password-reset/request", json={"email": ADMIN["email"]}).status_code
        == 204
    )
    assert mailbox[-1]["To"] == ADMIN["email"]
    assert "/reset/" in mailbox[-1].get_body(preferencelist=("plain",)).get_content()  # pyright: ignore[reportOptionalMemberAccess]
