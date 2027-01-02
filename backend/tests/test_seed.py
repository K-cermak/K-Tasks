"""The first data of a new account (SPEC 7.8) and the profile fields of SPEC 4.2."""

from collections.abc import Callable

from fastapi.testclient import TestClient

from tests.conftest import ADMIN, PASSWORD, invite_url, token_of
from tests.sync_helpers import Device


def _first_data(client: TestClient) -> Device:
    device = Device(client)
    device.pull()
    return device


def test_setup_seeds_my_tasks_on_the_overview_home_page_in_the_device_language(client: TestClient) -> None:
    response = client.post(
        "/api/v1/auth/setup", json={**ADMIN, "timezone": "Europe/Prague", "device_locale": "cs"}
    )
    me = response.json()
    assert (me["timezone"], me["device_locale"], me["week_start"]) == ("Europe/Prague", "cs", "monday")
    device = _first_data(client)
    [dataset] = device.live("datasets").values()
    assert (dataset["name"], dataset["layout"], dataset["kind"]) == ("Moje úkoly", "list", "dataset")
    props = {p["id"]: p for p in device.live("properties").values()}
    assert (props[dataset["done_property_id"]]["name"], props[dataset["done_property_id"]]["type"]) == (
        "Hotovo",
        "checkbox",
    )
    assert (props[dataset["due_property_id"]]["name"], props[dataset["due_property_id"]]["type"]) == (
        "Termín",
        "date",
    )
    [page] = device.live("pages").values()
    assert (page["name"], page["id"]) == ("Přehled", me["home_page_id"])
    [block] = device.live("blocks").values()
    [column] = device.live("columns").values()
    [row] = device.live("rows").values()
    assert (block["kind"], block["dataset_id"], block["layout"]) == ("dataset", dataset["id"], "list")
    assert block["props"] == dataset["props"] == [{"id": dataset["due_property_id"], "width": None}]
    assert (block["column_id"], column["row_id"], row["page_id"], column["width"]) == (
        column["id"],
        row["id"],
        page["id"],
        12,
    )


def test_invited_and_registered_accounts_are_seeded_too(
    admin: TestClient, new_client: Callable[[], TestClient]
) -> None:
    invited = new_client()
    response = invited.post(
        "/api/v1/auth/invite/accept",
        json={
            "token": token_of(invite_url(admin)),
            "email": "de@example.com",
            "display_name": "De",
            "password": PASSWORD,
            "timezone": "Not/AZone",
            "device_locale": "de",
        },
    )
    assert response.json()["timezone"] == "UTC"
    assert [d["name"] for d in _first_data(invited).live("datasets").values()] == ["Meine Aufgaben"]
    admin.patch("/api/v1/admin/settings", json={"registration_enabled": True})
    registered = new_client()
    registered.post(
        "/api/v1/auth/register",
        json={"email": "en@example.com", "display_name": "En", "password": PASSWORD},
    )
    assert [p["name"] for p in _first_data(registered).live("pages").values()] == ["Overview"]


def test_profile_fields(admin: TestClient) -> None:
    before = admin.get("/api/v1/me").json()
    assert (before["start_screen"], before["hidden_screens"]) == ("last", [])
    assert (before["new_dataset_count"], before["new_block_header"]) == (True, True)
    update = {
        "timezone": "America/New_York",
        "week_start": "sunday",
        "email_reminders_enabled": True,
        "start_screen": "upcoming",
        "hidden_screens": ["starred", "today"],
        "new_dataset_count": False,
        "new_block_header": False,
    }
    me = admin.patch("/api/v1/me", json=update).json()
    assert {k: me[k] for k in update} == update
    bad = admin.patch("/api/v1/me", json={"timezone": "Mars/Base"})
    assert (bad.status_code, bad.json()["code"]) == (422, "invalid_timezone")
    assert admin.patch("/api/v1/me", json={"week_start": "friday"}).status_code == 422
    assert admin.patch("/api/v1/me", json={"start_screen": "trash"}).status_code == 422
    assert admin.patch("/api/v1/me", json={"hidden_screens": ["trash"]}).status_code == 422
    assert admin.patch("/api/v1/me", json={"hidden_screens": []}).json()["hidden_screens"] == []
    assert admin.patch("/api/v1/me", json={"device_locale": "fr"}).json()["device_locale"] == "fr"


def test_the_home_page_is_a_live_page_of_the_user(
    admin: TestClient, make_user: Callable[..., TestClient]
) -> None:
    home = admin.get("/api/v1/me").json()["home_page_id"]
    other = make_user("b@example.com")
    foreign = other.patch("/api/v1/me", json={"home_page_id": home})
    assert (foreign.status_code, foreign.json()["code"]) == (422, "invalid_page")
    assert admin.patch("/api/v1/me", json={"home_page_id": None}).json()["home_page_id"] is None
    assert admin.patch("/api/v1/me", json={"home_page_id": home}).json()["home_page_id"] == home
    # Leaving the field out keeps it.
    assert admin.patch("/api/v1/me", json={"theme": "dark"}).json()["home_page_id"] == home
