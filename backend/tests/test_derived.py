"""The derived changes of SPEC 5.5, through the sync endpoints."""

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.services.merge.names import option_color, option_id
from tests.sync_helpers import Device, new_id

MOVES = json.loads((Path(__file__).resolve().parents[2] / "shared" / "fixtures" / "moves.json").read_text())


def _options_of(device: Device, prop: str) -> list[dict[str, Any]]:
    device.pull()
    rows = [o for o in device.live("options").values() if o["property_id"] == prop]
    return sorted(rows, key=lambda o: (o["position"], o["id"]))


def test_text_to_select_creates_deterministic_options(device: Device) -> None:
    dataset = device.dataset()
    genre = device.prop(dataset, "text", "Genre")
    items = [
        device.new_item(dataset, str(n), {genre: text})
        for n, text in enumerate(["sci-fi", "Drama", "Sci-Fi ", ""])
    ]
    assert device.push(device.op("property", genre, {"type": "select"})) == ["applied"]
    options = _options_of(device, genre)
    # Ordered by folded name; the spelling of "sci-fi" depends on which item has the lower ID.
    assert [(o["name"].lower(), o["group"]) for o in options] == [("drama", None), ("sci-fi", None)]
    by_name = {o["name"].lower(): o for o in options}
    assert by_name["drama"]["id"] == option_id(genre, "drama")
    assert by_name["drama"]["color"] == option_color("Drama")
    values = [device.item(i)["values"].get(genre) for i in items]
    assert values == [by_name["sci-fi"]["id"], by_name["drama"]["id"], by_name["sci-fi"]["id"], None]


def test_the_spelling_comes_from_the_first_item_by_id(device: Device) -> None:
    dataset = device.dataset()
    genre = device.prop(dataset, "text", "Genre")
    low, high = sorted(new_id() for _ in range(2))
    for item_id, text in ((high, "SCI-FI"), (low, "sci-fi")):
        device.push(
            device.op(
                "item", item_id, {"dataset_id": dataset, "position": "a0", f"value:{genre}": text}, base_seq=0
            )
        )
    device.push(device.op("property", genre, {"type": "multi"}))
    assert [o["name"] for o in _options_of(device, genre)] == ["sci-fi"]


def test_converting_away_tombstones_options_and_back_revives_them(device: Device) -> None:
    dataset = device.dataset()
    shop = device.prop(dataset, "text", "Shop")
    item = device.new_item(dataset, "Milk", {shop: "Billa"})
    device.push(device.op("property", shop, {"type": "select"}))
    [billa] = _options_of(device, shop)
    device.push(device.op("property", shop, {"type": "text"}))
    assert device.values_of(item) == {shop: "Billa"}
    assert device.row("options", billa["id"])["deleted"] is True
    device.push(device.op("property", shop, {"type": "status"}))
    device.pull()
    revived = device.row("options", billa["id"])
    assert (revived["deleted"], revived["name"], revived["group"]) == (False, "Billa", "todo")
    assert device.values_of(item) == {shop: billa["id"]}


def test_select_and_status_keep_their_options(device: Device) -> None:
    dataset = device.dataset()
    pick = device.prop(dataset, "select", "Pick")
    a = device.option(pick, "A")
    item = device.new_item(dataset, "x", {pick: a})
    device.push(device.op("property", pick, {"type": "status"}))
    assert [(o["id"], o["group"]) for o in _options_of(device, pick)] == [(a, "todo")]
    device.push(device.op("property", pick, {"type": "multi"}))
    assert device.values_of(item) == {pick: [a]}
    assert [(o["id"], o["group"]) for o in _options_of(device, pick)] == [(a, None)]


def test_a_type_change_resets_the_config_and_clears_a_role_it_breaks(device: Device) -> None:
    dataset = device.dataset()
    due = device.prop(dataset, "date", "Due", config={"range": True})
    done = device.prop(dataset, "checkbox", "Done")
    device.push(device.op("dataset", dataset, {"due_property_id": due, "done_property_id": done}))
    item = device.new_item(dataset, "x", {due: {"start": "2026-01-01", "end": "2026-01-02"}, done: True})
    device.push(device.op("property", due, {"type": "text"}), device.op("property", done, {"type": "status"}))
    device.pull()
    assert device.row("properties", due)["config"] == {}
    dataset_row = device.row("datasets", dataset)
    assert dataset_row["due_property_id"] is None
    assert dataset_row["done_property_id"] == done
    values = device.item(item)["values"]
    assert values[due] == "2026-01-01/2026-01-02"
    assert device.row("options", values[done])["name"] == "Yes"


def test_changing_to_a_read_only_type_drops_the_values_and_back_starts_empty(device: Device) -> None:
    dataset = device.dataset()
    text = device.prop(dataset, "text", "Text")
    item = device.new_item(dataset, "x", {text: "kept until now"})
    assert device.push(device.op("property", text, {"type": "created"})) == ["applied"]
    device.pull()
    assert text not in device.item(item)["values"]
    assert device.push(device.op("property", text, {"type": "date"})) == ["applied"]
    device.pull()
    assert device.row("properties", text)["type"] == "date"
    assert text not in device.item(item)["values"]


def test_purging_a_property_removes_its_values_options_and_role(device: Device) -> None:
    dataset = device.dataset()
    status = device.prop(dataset, "status", "Status")
    keep = device.prop(dataset, "text", "Keep")
    done = device.option(status, "Done", group="done")
    device.push(device.op("dataset", dataset, {"done_property_id": status}))
    item = device.new_item(dataset, "x", {status: done, keep: "kept"})
    assert device.push(device.op("property", status, kind="purge")) == ["applied"]
    device.pull()
    assert device.item(item)["values"] == {keep: "kept"}
    assert device.row("options", done)["deleted"] is True
    assert device.row("datasets", dataset)["done_property_id"] is None


def test_purging_an_option_removes_it_from_values(device: Device) -> None:
    dataset = device.dataset()
    tags = device.prop(dataset, "multi", "Tags")
    pick = device.prop(dataset, "select", "Pick")
    a, b = device.option(tags, "A"), device.option(tags, "B", "a1")
    red = device.option(pick, "Red")
    first = device.new_item(dataset, "1", {tags: [a, b], pick: red})
    second = device.new_item(dataset, "2", {tags: [a]})
    device.push(device.op("option", a, kind="purge"), device.op("option", red, kind="purge"))
    assert device.values_of(first) == {tags: [b]}
    assert device.values_of(second) == {}


def _build(
    device: Device, dataset: str, spec: list[dict[str, Any]]
) -> tuple[dict[str, str], dict[str, dict[str, str]]]:
    props: dict[str, str] = {}
    options: dict[str, dict[str, str]] = {}
    for n, p in enumerate(spec):
        props[p["key"]] = device.prop(dataset, p["type"], p["name"], position=f"a{n}")
        options[p["key"]] = {
            o["name"]: device.option(
                props[p["key"]],
                o["name"],
                f"a{m}",
                color=o["color"],
                **({"group": o["group"]} if o.get("group") else {}),
            )
            for m, o in enumerate(p.get("options", []))
        }
    return props, options


def _values(raw: dict[str, Any], props: dict[str, str], options: dict[str, dict[str, str]]) -> dict[str, Any]:
    def resolve(key: str, value: Any) -> Any:
        if isinstance(value, list):
            return [resolve(key, x) for x in value]  # pyright: ignore[reportUnknownVariableType]
        if isinstance(value, str) and value.startswith("@"):
            name = value[1:]
            return options[key].get(name, option_id(props[key], name))
        return value

    return {props[k]: resolve(k, val) for k, val in raw.items()}


def test_moving_an_item_with_a_subtask_follows_the_shared_vectors(device: Device) -> None:
    for case in MOVES["moves"]:
        source, target = device.dataset("Source"), device.dataset("Target")
        source_props, source_options = _build(device, source, case["source"])
        target_props, target_options = _build(device, target, case["target"])
        device.push(
            device.op("dataset", source, {"done_property_id": source_props[case["done"]["source"]]}),
            device.op("dataset", target, {"done_property_id": target_props[case["done"]["target"]]}),
        )
        item = device.new_item(
            source, "Book", _values(case["item"], source_props, source_options), completed_at=5
        )
        sub = device.new_item(
            source, "Part", _values(case["subtask"], source_props, source_options), parent_id=item
        )

        assert device.push(device.op("item", item, {"dataset_id": target, "position": "a9"})) == ["applied"]
        device.pull()
        for key, created in case["expect_created"].items():
            listed = {
                o["name"]
                for o in case["target"][[p["key"] for p in case["target"]].index(key)].get("options", [])
            }
            rows = [o for o in _options_of(device, target_props[key]) if o["name"] not in listed]
            assert [(o["name"], o["group"], o["color"], o["id"]) for o in rows] == [
                (
                    c["name"],
                    c["group"],
                    option_color(c["name"]) if c["color"] == "fnv" else c["color"],
                    option_id(target_props[key], c["name"]),
                )
                for c in created
            ]
        moved, moved_sub = device.item(item), device.item(sub)
        assert moved["dataset_id"] == target and moved_sub["dataset_id"] == target
        assert moved_sub["parent_id"] == item
        assert moved["values"] == _values(case["expect_item"], target_props, target_options)
        assert moved_sub["values"] == _values(case["expect_subtask"], target_props, target_options)
        assert (moved["completed_at"] is not None) == case["expect_done"]


def test_a_subtask_moved_alone_becomes_a_top_level_item(device: Device) -> None:
    source, target = device.dataset("Source"), device.dataset("Target")
    parent = device.new_item(source, "Parent")
    sub = device.new_item(source, "Sub", parent_id=parent, completed_at=5)
    assert device.push(device.op("item", sub, {"dataset_id": target})) == ["applied"]
    device.pull()
    assert (device.item(sub)["dataset_id"], device.item(sub)["parent_id"]) == (target, None)
    # Not done in a dataset without a done role.
    assert device.item(sub)["completed_at"] is None
    assert device.push(device.op("item", parent, {"dataset_id": device.dataset(kind="template")})) == [
        "rejected:invalid_parent"
    ]


def test_purging_an_item_takes_its_subtasks_and_attachments(device: Device) -> None:
    from tests.test_blobs import image_bytes, sha, upload

    dataset = device.dataset()
    item = device.new_item(dataset, "Parent")
    sub = device.new_item(dataset, "Sub", parent_id=item)
    data = image_bytes()
    upload(device.client, data)
    attachment = device.create(
        "attachment",
        {
            "item_id": item,
            "blob_hash": sha(data),
            "kind": "image",
            "mime": "image/png",
            "size": 1,
            "position": "a0",
        },
    )
    device.push(device.op("item", item, kind="purge"))
    device.pull()
    assert [device.item(i)["deleted"] for i in (item, sub)] == [True, True]
    assert device.row("attachments", attachment)["deleted"] is True
    assert device.item(item)["title"] == ""


def _page_with(device: Device, *blocks: dict[str, Any]) -> tuple[str, list[str], list[str]]:
    """A page with one row, one column per block; returns the page, columns and blocks."""
    page = device.create("page", {"name": "Page", "position": "a0"})
    row = device.create("row", {"page_id": page, "position": "a0"})
    columns: list[str] = []
    ids: list[str] = []
    for n, block in enumerate(blocks):
        column = device.create("column", {"row_id": row, "width": 6, "position": f"a{n}"})
        columns.append(column)
        ids.append(device.create("block", {"page_id": page, "column_id": column, "position": "a0", **block}))
    return page, columns, ids


def test_purging_a_dataset_takes_its_rows_blocks_and_emptied_layout(device: Device) -> None:
    dataset = device.dataset()
    prop = device.prop(dataset, "select", "Pick")
    option = device.option(prop, "A")
    item = device.new_item(dataset, "x")
    page, columns, blocks = _page_with(
        device,
        {"kind": "dataset", "dataset_id": dataset},
        {"kind": "link", "target": {"dataset": dataset}},
        {"kind": "heading", "text": "Stays"},
    )
    device.push(device.op("dataset", dataset, kind="purge"))
    device.pull()
    assert all(
        device.row(t, i)["deleted"] for t, i in (("properties", prop), ("options", option), ("items", item))
    )
    assert [device.row("blocks", b)["deleted"] for b in blocks] == [True, True, False]
    assert [device.row("columns", c)["deleted"] for c in columns] == [True, True, False]
    assert device.row("pages", page)["deleted"] is False


def test_purging_a_page_takes_its_layout_links_to_it_and_the_home_page(
    device: Device, admin: TestClient
) -> None:
    page = device.create("page", {"name": "Target", "position": "a0"})
    row = device.create("row", {"page_id": page, "position": "a0"})
    column = device.create("column", {"row_id": row, "width": 12, "position": "a0"})
    block = device.create(
        "block", {"page_id": page, "column_id": column, "position": "a0", "kind": "divider"}
    )
    other, other_columns, links = _page_with(device, {"kind": "link", "target": {"page": page}})
    assert admin.patch("/api/v1/me", json={"home_page_id": page}).json()["home_page_id"] == page
    device.push(device.op("page", page, kind="purge"))
    device.pull()
    assert all(
        device.row(t, i)["deleted"] for t, i in (("rows", row), ("columns", column), ("blocks", block))
    )
    assert device.row("blocks", links[0])["deleted"] is True
    assert device.row("columns", other_columns[0])["deleted"] is True
    assert device.row("pages", other)["deleted"] is False
    assert admin.get("/api/v1/me").json()["home_page_id"] is None


def test_text_written_offline_survives_a_conversion_to_options(device: Device, second_device: Device) -> None:
    dataset = device.dataset()
    genre = device.prop(dataset, "text", "Genre")
    item = device.new_item(dataset, "Dune")
    second_device.pull()
    device.push(device.op("property", genre, {"type": "select"}))
    # The other device still thinks Genre is text.
    assert second_device.push(second_device.op("item", item, {f"value:{genre}": "Sci-fi"})) == ["applied"]
    assert second_device.values_of(item) == {genre: option_id(genre, "Sci-fi")}
    # And an option ID written to a property that is text again is not kept as text.
    device.push(device.op("property", genre, {"type": "text"}))
    device.push(device.op("item", item, {f"value:{genre}": option_id(genre, "Sci-fi")}))
    assert device.values_of(item) == {genre: "Sci-fi"}
