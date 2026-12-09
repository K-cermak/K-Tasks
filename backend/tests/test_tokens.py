from collections.abc import Callable
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.api.deps import CurrentApiAuth
from app.services.clock import DAY_MS
from tests.conftest import FakeClock, user_id

# shortcut: no data endpoint takes tokens until the REST API of SPEC 13; a probe stands in for it.
PROBE = "/api/v1/probe"


def create_token(client: TestClient, scope: str = "read", **extra: Any) -> dict[str, Any]:
    response = client.post("/api/v1/me/tokens", json={"name": "Script", "scope": scope, **extra})
    assert response.status_code == 201, response.text
    return response.json()


def _probe(auth: CurrentApiAuth) -> dict[str, str]:
    return {"user_id": auth.user.id}


@pytest.fixture
def bearer(app: FastAPI, admin: TestClient) -> Callable[[str], TestClient]:
    """A client without cookies that sends the given token. Through admin, the app has started."""
    del admin
    # In front of the SPA fallback, which would otherwise answer the GET.
    app.router.routes.insert(0, APIRoute(PROBE, _probe, methods=["GET", "POST"]))

    def make(token: str) -> TestClient:
        client = TestClient(app)
        client.headers["Authorization"] = f"Bearer {token}"
        return client

    return make


def test_a_token_is_shown_once_and_listed_by_its_prefix(admin: TestClient) -> None:
    created = create_token(admin, "write", expires_in_days=30)
    assert created["token"].startswith("tsk_")
    assert created["prefix"] == created["token"][:12]
    listed = admin.get("/api/v1/me/tokens").json()
    assert [t["id"] for t in listed] == [created["id"]]
    assert "token" not in listed[0]
    assert listed[0]["scope"] == "write"
    assert listed[0]["expires_at"] is not None


def test_a_read_token_reads_and_cannot_write(admin: TestClient, bearer: Callable[[str], TestClient]) -> None:
    assert bearer(create_token(admin, "write")["token"]).post(PROBE).status_code == 200
    read = bearer(create_token(admin, "read")["token"])
    assert read.get(PROBE).json() == {"user_id": user_id(admin)}
    refused = read.post(PROBE)
    assert (refused.status_code, refused.json()["code"]) == (403, "insufficient_scope")


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/v1/me"),
        ("PATCH", "/api/v1/me"),
        ("POST", "/api/v1/me/password"),
        ("GET", "/api/v1/me/sessions"),
        ("GET", "/api/v1/me/tokens"),
        ("POST", "/api/v1/me/tokens"),
        ("POST", "/api/v1/me/totp/setup"),
        ("GET", "/api/v1/admin/users"),
        ("POST", "/api/v1/admin/invites"),
        ("GET", "/api/v1/sync/pull"),
        ("POST", "/api/v1/sync/push"),
        ("POST", "/api/v1/auth/logout"),
    ],
)
def test_no_token_reaches_account_security_or_admin_endpoints(
    admin: TestClient, bearer: Callable[[str], TestClient], method: str, path: str
) -> None:
    client = bearer(create_token(admin, "write")["token"])
    response = client.request(method, path, json={})
    assert response.status_code == 403, response.text
    assert response.json()["code"] == "token_not_allowed"


def test_a_token_cannot_be_combined_with_a_session_cookie(admin: TestClient) -> None:
    # The admin client carries the session cookie; adding a token header must not open /me to it.
    admin.headers["Authorization"] = f"Bearer {create_token(admin)['token']}"
    try:
        assert admin.get("/api/v1/me").status_code == 403
    finally:
        del admin.headers["Authorization"]


def test_invalid_expired_and_revoked_tokens_are_refused(
    admin: TestClient, bearer: Callable[[str], TestClient], fake_clock: FakeClock
) -> None:
    assert bearer("tsk_not-a-real-token").get(PROBE).status_code == 401
    assert bearer("garbage").get(PROBE).status_code == 401

    expiring = create_token(admin, expires_in_days=1)
    revoked = create_token(admin)
    assert admin.delete(f"/api/v1/me/tokens/{revoked['id']}").status_code == 204
    assert bearer(revoked["token"]).get(PROBE).status_code == 401
    assert bearer(expiring["token"]).get(PROBE).status_code == 200
    fake_clock.advance(2 * DAY_MS)
    assert bearer(expiring["token"]).get(PROBE).status_code == 401
    assert [t["id"] for t in admin.get("/api/v1/me/tokens").json()] == [expiring["id"]]


def test_a_deactivated_users_tokens_stop_working(
    admin: TestClient, make_user: Callable[..., TestClient], bearer: Callable[[str], TestClient]
) -> None:
    user = make_user("b@example.com")
    token = create_token(user)["token"]
    assert bearer(token).get(PROBE).status_code == 200
    admin.patch(f"/api/v1/admin/users/{user_id(user)}", json={"is_active": False})
    assert bearer(token).get(PROBE).status_code == 401


def test_tokens_records_last_use(admin: TestClient, bearer: Callable[[str], TestClient]) -> None:
    created = create_token(admin)
    assert admin.get("/api/v1/me/tokens").json()[0]["last_used_at"] is None
    bearer(created["token"]).get(PROBE)
    assert admin.get("/api/v1/me/tokens").json()[0]["last_used_at"] is not None


def test_users_cannot_reach_each_others_tokens(
    admin: TestClient, make_user: Callable[..., TestClient], bearer: Callable[[str], TestClient]
) -> None:
    owner_token = create_token(admin, "write")
    intruder = make_user("b@example.com")
    assert intruder.delete(f"/api/v1/me/tokens/{owner_token['id']}").status_code == 404
    assert [t["id"] for t in admin.get("/api/v1/me/tokens").json()] == [owner_token["id"]]
    other = bearer(create_token(intruder, "write")["token"])
    assert other.get(PROBE).json() == {"user_id": user_id(intruder)}
