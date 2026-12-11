from collections.abc import Callable
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.db import Database
from app.models import User
from app.services.merge.names import option_id
from tests.sync_helpers import Device, new_id
from tests.test_tokens import create_token


@pytest.fixture
def bearer(app: FastAPI, admin: TestClient) -> Callable[[str], TestClient]:
    del admin

    def make(token: str) -> TestClient:
        client = TestClient(app)
        client.headers["Authorization"] = f"Bearer {token}"
        return client

    return make


class Books:
    """A Books dataset made in the app: Author, Rating, Genre (multi), Status and Read on."""

    def __init__(self, device: Device) -> None:
        self.id = new_id()
        self.author, self.rating, self.genre, self.status, self.read_on = (new_id() for _ in range(5))
        self.reading = option_id(self.status, "Reading")
        self.finished = option_id(self.status, "Read")
        ops = [
            device.op("dataset", self.id, {"name": "Books", "position": "a0"}),
            device.op(
                "property",
                self.author,
                {"dataset_id": self.id, "name": "Author", "type": "text", "position": "a0"},
            ),
            device.op(
                "property",
                self.rating,
                {"dataset_id": self.id, "name": "Rating", "type": "rating", "position": "a1"},
            ),
            device.op(
                "property",
                self.genre,
                {"dataset_id": self.id, "name": "Genre", "type": "multi", "position": "a2"},
            ),
            device.op(
                "property",
                self.status,
                {"dataset_id": self.id, "name": "Status", "type": "status", "position": "a3"},
            ),
            device.op(
                "property",
                self.read_on,
                {"dataset_id": self.id, "name": "Read on", "type": "date", "position": "a4"},
            ),
            device.op(
                "option",
                self.reading,
                {"property_id": self.status, "name": "Reading", "group": "progress", "position": "a0"},
            ),
            device.op(
                "option",
                self.finished,
                {"property_id": self.status, "name": "Read", "group": "done", "position": "a1"},
            ),
        ]
        assert device.push(*ops) == ["applied"] * len(ops)
        roles = {"done_property_id": self.status, "due_property_id": self.read_on}
        assert device.push(device.op("dataset", self.id, roles)) == ["applied"]

    @property
    def items(self) -> str:
        return f"/api/v1/datasets/{self.id}/items"


@pytest.fixture
def books(device: Device) -> Books:
    return Books(device)


def test_a_write_token_adds_a_book_by_names_and_a_read_token_cannot(
    admin: TestClient, device: Device, books: Books, bearer: Callable[[str], TestClient]
) -> None:
    write = bearer(create_token(admin, "write")["token"])
    created = write.post(
        books.items,
        json={
            "title": "Dune",
            "values": {"Author": "Frank Herbert", "rating": 5, "Genre": ["Sci-fi", "Classics"]},
            "notes": "Paperback\nfrom the library",
        },
    )
    assert created.status_code == 201, created.text
    book = created.json()
    assert book["values"] == {"Author": "Frank Herbert", "Rating": 5, "Genre": ["Sci-fi", "Classics"]}
    assert book["notes"] == "Paperback\nfrom the library"
    # A missing option is created with the ID every device derives; names match without case.
    again = write.post(books.items, json={"title": "Emma", "values": {"genre": ["SCI-FI"]}}).json()
    assert again["values"] == {"Genre": ["Sci-fi"]}
    genre = next(p for p in write.get("/api/v1/datasets").json() if p["id"] == books.id)["properties"][2]
    assert [o["name"] for o in genre["options"]] == ["Sci-fi", "Classics"]
    assert genre["options"][0]["id"] == option_id(books.genre, "Sci-fi")

    # The app sees it like any other change.
    device.pull()
    assert device.rows["items"][book["id"]]["values"][books.author] == "Frank Herbert"

    read = bearer(create_token(admin, "read")["token"])
    assert read.get(f"/api/v1/items/{book['id']}").json()["title"] == "Dune"
    for response in (
        read.post(books.items, json={"title": "No"}),
        read.patch(f"/api/v1/items/{book['id']}", json={"title": "No"}),
        read.delete(f"/api/v1/items/{book['id']}"),
    ):
        assert (response.status_code, response.json()["code"]) == (403, "insufficient_scope")
    refused = read.get("/api/v1/me/tokens")
    assert (refused.status_code, refused.json()["code"]) == (403, "token_not_allowed")


def test_values_are_checked_before_anything_is_written(
    admin: TestClient, books: Books, bearer: Callable[[str], TestClient]
) -> None:
    write = bearer(create_token(admin, "write")["token"])

    def code(**body: Any) -> str:
        response = write.post(books.items, json={"title": "x", **body})
        assert response.status_code == 422, response.text
        return response.json()["code"]

    assert code(values={"Publisher": "Ace"}) == "unknown_property"
    assert code(values={"Rating": 7}) == "invalid_value"
    assert code(values={"Status": 3}) == "invalid_value"
    assert code(values={"Read on": "next week"}) == "invalid_value"
    assert code(due="2026-13-40") == "invalid_value"
    assert write.get(books.items).json()["total"] == 0


def test_items_are_listed_with_filters_and_changed_through_the_api(
    admin: TestClient, device: Device, books: Books, bearer: Callable[[str], TestClient]
) -> None:
    write = bearer(create_token(admin, "write")["token"])
    assert device.push(
        device.op("dataset", books.id, {"default_reminders": [{"days": 0, "at": "09:00"}]})
    ) == ["applied"]

    def add(title: str, **body: Any) -> dict[str, Any]:
        response = write.post(books.items, json={"title": title, **body})
        assert response.status_code == 201, response.text
        return response.json()

    dune = add("Dune", due="2026-12-24", starred=True)
    emma = add("Emma", values={"Status": "Read"})
    ulysses = add("Ulysses", due="2027-01-10", notes="Very long")
    chapter = add("Chapter one", parent=dune["id"])
    assert dune["due"] == "2026-12-24"
    assert (emma["done"], emma["completed_at"] is not None) == (True, True)

    def titles(**query: Any) -> list[str]:
        return [i["title"] for i in write.get(books.items, params=query).json()["items"]]

    assert titles() == ["Dune", "Emma", "Ulysses"]
    assert titles(done=True) == ["Emma"]
    assert titles(starred=True) == ["Dune"]
    assert titles(q="LONG") == ["Ulysses"]
    assert titles(due_before="2026-12-31") == ["Dune"]
    assert titles(due_after="2026-12-24") == ["Dune", "Ulysses"]
    assert titles(parent=dune["id"]) == ["Chapter one"]
    page = write.get(books.items, params={"limit": 1, "offset": 1}).json()
    assert ([i["title"] for i in page["items"]], page["total"]) == (["Emma"], 3)

    # The due date given here brings the dataset's default reminders, as in the app.
    device.pull()
    assert device.rows["items"][dune["id"]]["reminders"] == [{"days": 0, "at": "09:00"}]

    changed = write.patch(
        f"/api/v1/items/{ulysses['id']}",
        json={"title": "Ulysses (again)", "due": None, "values": {"Status": "reading"}, "notes": ""},
    ).json()
    assert (changed["title"], changed["due"], changed["notes"]) == ("Ulysses (again)", None, "")
    assert changed["values"]["Status"] == "Reading"
    assert (
        write.patch(f"/api/v1/items/{emma['id']}", json={"values": {"Status": None}}).json()["done"] is False
    )

    trashed = write.delete(f"/api/v1/items/{chapter['id']}").json()
    assert trashed["trashed"] is True
    assert titles(parent=dune["id"]) == []


def test_errors_for_a_dataset_without_due_date_and_for_a_full_storage(
    app: FastAPI, admin: TestClient, device: Device, bearer: Callable[[str], TestClient]
) -> None:
    write = bearer(create_token(admin, "write")["token"])
    plain = new_id()
    assert device.push(device.op("dataset", plain, {"name": "Plain", "position": "a1"})) == ["applied"]
    response = write.post(f"/api/v1/datasets/{plain}/items", json={"due": "2026-12-24"})
    assert response.json()["code"] == "no_due_property"

    db: Database = app.state.db
    with db.writer() as session:
        user = session.query(User).one()
        user.is_admin = False
        user.storage_limit_bytes = 1
        session.commit()
    full = write.post(f"/api/v1/datasets/{plain}/items", json={"title": "x"})
    assert (full.status_code, full.json()["code"]) == (409, "storage_full")


def test_templates_are_not_datasets(
    admin: TestClient, device: Device, bearer: Callable[[str], TestClient]
) -> None:
    template = new_id()
    assert device.push(
        device.op("dataset", template, {"name": "Template", "kind": "template", "position": "a2"})
    ) == ["applied"]
    read = bearer(create_token(admin, "read")["token"])
    assert template not in {d["id"] for d in read.get("/api/v1/datasets").json()}
    assert read.get(f"/api/v1/datasets/{template}/items").status_code == 404


def test_another_users_datasets_and_items_answer_404(
    admin: TestClient,
    books: Books,
    make_user: Callable[..., TestClient],
    bearer: Callable[[str], TestClient],
) -> None:
    owner = bearer(create_token(admin, "write")["token"])
    book = owner.post(books.items, json={"title": "Dune"}).json()
    intruder = make_user("b@example.com")
    for client in (bearer(create_token(intruder, "write")["token"]), intruder):
        assert books.id not in {d["id"] for d in client.get("/api/v1/datasets").json()}
        assert client.get(books.items).status_code == 404
        assert client.post(books.items, json={"title": "Mine"}).status_code == 404
        assert client.get(f"/api/v1/items/{book['id']}").status_code == 404
        assert client.patch(f"/api/v1/items/{book['id']}", json={"title": "Mine"}).status_code == 404
        assert client.delete(f"/api/v1/items/{book['id']}").status_code == 404
        # A parent from someone else's dataset is unknown too.
        own = client.get("/api/v1/datasets").json()[0]["id"]
        response = client.post(f"/api/v1/datasets/{own}/items", json={"parent": book["id"]})
        assert response.status_code == 422
    assert owner.get(f"/api/v1/items/{book['id']}").json()["title"] == "Dune"
