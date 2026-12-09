from collections.abc import Callable
from typing import Any

from fastapi.testclient import TestClient

from tests.conftest import user_id
from tests.test_blobs import image_bytes, upload


def storage(client: TestClient) -> dict[str, Any]:
    return client.get("/api/v1/me/storage").json()


def set_limit(admin: TestClient, user: TestClient, limit: Any) -> dict[str, Any]:
    response = admin.patch(f"/api/v1/admin/users/{user_id(user)}", json={"storage_limit": limit})
    assert response.status_code == 200, response.text
    return response.json()


def test_usage_counts_each_image_once(make_user: Callable[..., TestClient]) -> None:
    user = make_user("b@example.com")
    assert storage(user) == {"used_bytes": 0, "limit_bytes": None, "full": False}
    data = image_bytes()
    assert upload(user, data).status_code == 204
    assert upload(user, data).status_code == 204
    assert storage(user)["used_bytes"] == len(data)


def test_limits_default_custom_unlimited_and_admins(
    admin: TestClient, make_user: Callable[..., TestClient]
) -> None:
    user = make_user("b@example.com")
    assert (
        admin.patch("/api/v1/admin/settings", json={"default_storage_limit_bytes": 5000}).status_code == 200
    )
    assert storage(user)["limit_bytes"] == 5000
    assert storage(admin)["limit_bytes"] is None

    assert set_limit(admin, user, 100)["storage_limit"] == 100
    assert storage(user) == {"used_bytes": 0, "limit_bytes": 100, "full": False}
    listed = set_limit(admin, user, "unlimited")
    assert (listed["storage_limit"], listed["storage_limit_bytes"]) == ("unlimited", None)
    assert set_limit(admin, user, "default")["storage_limit_bytes"] == 5000

    # Sent as null, the default becomes unlimited again.
    settings = admin.patch("/api/v1/admin/settings", json={"default_storage_limit_bytes": None}).json()
    assert settings["default_storage_limit_bytes"] is None
    assert storage(user)["limit_bytes"] is None
    assert (
        admin.patch("/api/v1/admin/settings", json={"registration_enabled": True}).json()[
            "default_storage_limit_bytes"
        ]
        is None
    )

    assert admin.patch(f"/api/v1/admin/users/{user_id(user)}", json={"storage_limit": -5}).status_code == 422
    assert (
        user.patch(f"/api/v1/admin/users/{user_id(user)}", json={"storage_limit": "unlimited"}).status_code
        == 403
    )


def test_admins_are_never_limited(admin: TestClient) -> None:
    admin.patch("/api/v1/admin/settings", json={"default_storage_limit_bytes": 0})
    assert storage(admin) == {"used_bytes": 0, "limit_bytes": None, "full": False}
