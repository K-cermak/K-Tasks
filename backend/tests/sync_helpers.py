"""A minimal sync client for tests: pushes ops and keeps a local copy of what it pulled."""

import uuid
from typing import Any

from fastapi.testclient import TestClient

from app.services import clock

TABLES = ("datasets", "properties", "options", "items", "attachments", "pages", "rows", "columns", "blocks")
TABLE_OF = {
    "dataset": "datasets",
    "property": "properties",
    "option": "options",
    "item": "items",
    "attachment": "attachments",
    "page": "pages",
    "row": "rows",
    "column": "columns",
    "block": "blocks",
}


def new_id() -> str:
    return str(uuid.uuid4())


class Device:
    def __init__(self, client: TestClient, device_id: str | None = None) -> None:
        self.client = client
        self.id = device_id or new_id()
        self.cursor = 0
        self.rows: dict[str, dict[str, dict[str, Any]]] = {table: {} for table in TABLES}

    def seq_of(self, table: str, row_id: str) -> int:
        row = self.rows[table].get(row_id)
        return row["seq"] if row else 0

    def op(
        self,
        entity: str,
        row_id: str,
        fields: dict[str, Any] | None = None,
        *,
        kind: str = "upsert",
        base_seq: int | None = None,
        edited_at: int | None = None,
    ) -> dict[str, Any]:
        return {
            "op_id": new_id(),
            "entity": entity,
            "id": row_id,
            "kind": kind,
            "fields": fields or {},
            "base_seq": self.seq_of(TABLE_OF.get(entity, entity), row_id) if base_seq is None else base_seq,
            "edited_at": clock.now_ms() if edited_at is None else edited_at,
        }

    def push_raw(self, *ops: dict[str, Any]) -> dict[str, Any]:
        response = self.client.post("/api/v1/sync/push", json={"device_id": self.id, "ops": list(ops)})
        assert response.status_code == 200, response.text
        return response.json()

    def push(self, *ops: dict[str, Any]) -> list[str]:
        """Push and return each op's status, with the error code for rejections."""
        results = self.push_raw(*ops)["results"]
        return [r["status"] if r["status"] != "rejected" else f"rejected:{r['error']}" for r in results]

    def pull(self) -> None:
        while True:
            response = self.client.get("/api/v1/sync/pull", params={"since": self.cursor})
            assert response.status_code == 200, response.text
            body = response.json()
            for table in TABLES:
                for row in body["changes"][table]:
                    self.rows[table][row["id"]] = row
            self.cursor = body["seq"]
            if not body["has_more"]:
                return

    def sync(self, *ops: dict[str, Any]) -> list[str]:
        statuses = self.push(*ops) if ops else []
        self.pull()
        return statuses

    def live(self, table: str) -> dict[str, dict[str, Any]]:
        return {k: v for k, v in self.rows[table].items() if not v["deleted"]}

    def row(self, table: str, row_id: str) -> dict[str, Any]:
        return self.rows[table][row_id]

    def item(self, item_id: str) -> dict[str, Any]:
        return self.rows["items"][item_id]

    # Builders: each pushes one create op, checks it applied and returns the new ID.

    def create(self, entity: str, fields: dict[str, Any]) -> str:
        row_id = new_id()
        assert self.push(self.op(entity, row_id, fields, base_seq=0)) == ["applied"]
        return row_id

    def dataset(self, name: str = "Things", **fields: Any) -> str:
        return self.create("dataset", {"name": name, "position": "a0", **fields})

    def prop(self, dataset_id: str, type_: str, name: str, **fields: Any) -> str:
        return self.create(
            "property", {"dataset_id": dataset_id, "type": type_, "name": name, "position": "a0", **fields}
        )

    def option(self, property_id: str, name: str, position: str = "a0", **fields: Any) -> str:
        return self.create(
            "option", {"property_id": property_id, "name": name, "position": position, **fields}
        )

    def new_item(
        self, dataset_id: str, title: str = "", values: dict[str, Any] | None = None, **fields: Any
    ) -> str:
        extra = {f"value:{k}": val for k, val in (values or {}).items()}
        return self.create(
            "item", {"dataset_id": dataset_id, "title": title, "position": "a0", **fields, **extra}
        )

    def values_of(self, item_id: str) -> dict[str, Any]:
        self.pull()
        return self.item(item_id)["values"]
