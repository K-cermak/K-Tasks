"""The merge rules of SPEC 5.2 to 5.4 for the K-Tasks entities."""

from typing import Any

import pytest

from app.services.merge import items as item_rules
from tests.conftest import FakeClock
from tests.sync_helpers import Device, new_id

MINUTE = 60_000


def _doc(text: str) -> dict[str, Any]:
    return {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": text}]}]}


def test_create_fills_defaults_and_pull_returns_the_row(device: Device) -> None:
    dataset = device.dataset("Books")
    item = device.new_item(dataset, "Dune")
    device.pull()
    row = device.item(item)
    assert row["body"] == {"type": "doc", "content": []}
    assert row["values"] == {} and row["reminders"] == [] and row["starred"] is False
    assert row["parent_id"] is None and row["conflict_of"] is None
    ds = device.row("datasets", dataset)
    assert (ds["kind"], ds["layout"], ds["card"], ds["filter"]) == (
        "dataset",
        "list",
        {"size": "medium", "cover": True},
        None,
    )


def test_concurrent_content_edit_later_incoming_wins(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    item = device.new_item(device.dataset(), "Original")
    second_device.pull()
    first = device.op("item", item, {"title": "From A"})
    fake_clock.advance(MINUTE)
    second = second_device.op("item", item, {"title": "From B"})
    device.push(first)
    second_device.sync(second)
    assert second_device.item(item)["title"] == "From B"
    copies = [i for i in second_device.live("items").values() if i["conflict_of"] == item]
    assert [c["title"] for c in copies] == ["From A"]


def test_concurrent_content_edit_earlier_incoming_loses(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    item = device.new_item(device.dataset(), "Original")
    second_device.pull()
    earlier = second_device.op("item", item, {"title": "Earlier"})
    fake_clock.advance(MINUTE)
    device.push(device.op("item", item, {"title": "Later"}))
    second_device.sync(earlier)
    assert second_device.item(item)["title"] == "Later"
    copies = [i for i in second_device.live("items").values() if i["conflict_of"] == item]
    assert [c["title"] for c in copies] == ["Earlier"]


def test_text_values_are_content_and_other_values_are_settled_silently(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    dataset = device.dataset()
    note, count = device.prop(dataset, "text", "Note"), device.prop(dataset, "number", "Count")
    item = device.new_item(dataset, "x", {note: "base", count: 1})
    second_device.pull()
    a = device.op("item", item, {f"value:{note}": "A", f"value:{count}": 2})
    fake_clock.advance(MINUTE)
    b = second_device.op("item", item, {f"value:{note}": "B", f"value:{count}": 3})
    device.push(a)
    second_device.sync(b)
    assert second_device.item(item)["values"] == {note: "B", count: 3}
    copies = [i for i in second_device.live("items").values() if i["conflict_of"] == item]
    assert [c["values"][note] for c in copies] == ["A"]


def test_values_of_different_properties_merge_without_conflict(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    dataset = device.dataset()
    a_prop, b_prop = device.prop(dataset, "text", "A"), device.prop(dataset, "text", "B")
    item = device.new_item(dataset, "x")
    second_device.pull()
    device.push(device.op("item", item, {f"value:{a_prop}": "from A"}))
    fake_clock.advance(MINUTE)
    second_device.sync(second_device.op("item", item, {f"value:{b_prop}": "from B"}))
    assert second_device.item(item)["values"] == {a_prop: "from A", b_prop: "from B"}
    assert not [i for i in second_device.live("items").values() if i["conflict_of"]]


def test_same_device_follow_up_op_is_not_a_conflict(device: Device) -> None:
    item = device.new_item(device.dataset(), "a")
    device.push(device.op("item", item, {"title": "ab"}, base_seq=0))
    device.sync(device.op("item", item, {"title": "abc"}, base_seq=0))
    assert device.item(item)["title"] == "abc"
    assert not [i for i in device.live("items").values() if i["conflict_of"]]


def test_future_clock_does_not_win_forever(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    item = device.new_item(device.dataset(), "x")
    second_device.pull()
    device.push(device.op("item", item, {"starred": True}, edited_at=fake_clock.now + 10 * 365 * 86_400_000))
    fake_clock.advance(MINUTE)
    second_device.sync(second_device.op("item", item, {"starred": False}))
    assert second_device.item(item)["starred"] is False


def test_trash_on_one_device_and_edit_on_another_both_apply(device: Device, second_device: Device) -> None:
    item = device.new_item(device.dataset(), "x")
    second_device.pull()
    device.push(device.op("item", item, {"trashed_at": 5}))
    second_device.sync(second_device.op("item", item, {"title": "edited"}))
    assert (second_device.item(item)["trashed_at"], second_device.item(item)["title"]) == (5, "edited")


def test_replayed_op_returns_the_stored_result(device: Device) -> None:
    dataset = device.dataset()
    op = device.op("item", new_id(), {"dataset_id": dataset, "position": "a0"}, base_seq=0)
    first = device.push_raw(op)
    second = device.push_raw(op)
    assert first["results"] == second["results"]
    assert first["seq"] == second["seq"]


def test_conflict_copy_keeps_values_and_attachments_and_not_subtasks(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    from tests.test_blobs import image_bytes, sha, upload

    dataset = device.dataset()
    tags = device.prop(dataset, "multi", "Tags")
    tag = device.option(tags, "Tag")
    item = device.new_item(dataset, "Parent", {tags: [tag]}, position="a0", starred=True)
    device.new_item(dataset, "Sub", parent_id=item)
    later = device.new_item(dataset, "Later", position="a5")
    data = image_bytes()
    assert upload(device.client, data).status_code == 204
    attachment = device.create(
        "attachment",
        {
            "item_id": item,
            "blob_hash": sha(data),
            "kind": "image",
            "mime": "image/png",
            "size": 9,
            "position": "a0",
        },
    )
    second_device.pull()
    lost = second_device.op("item", item, {"title": "Lost"})
    fake_clock.advance(MINUTE)
    device.push(device.op("item", item, {"title": "Won"}))
    second_device.sync(lost)
    copies = [i for i in second_device.live("items").values() if i["conflict_of"] == item]
    assert len(copies) == 1
    copy = copies[0]
    assert (copy["title"], copy["values"], copy["starred"], copy["parent_id"]) == (
        "Lost",
        {tags: [tag]},
        False,
        None,
    )
    assert "a0" < copy["position"] < second_device.item(later)["position"]
    attachments = [a for a in second_device.live("attachments").values() if a["item_id"] == copy["id"]]
    assert [a["blob_hash"] for a in attachments] == [sha(data)]
    assert attachments[0]["id"] != attachment
    assert not [i for i in second_device.live("items").values() if i["parent_id"] == copy["id"]]


def test_one_conflict_copy_per_item_per_batch(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    item = device.new_item(device.dataset(), "x")
    second_device.pull()
    ops = [
        second_device.op("item", item, {"title": "B1"}),
        second_device.op("item", item, {"body": _doc("B")}),
    ]
    fake_clock.advance(MINUTE)
    device.push(device.op("item", item, {"title": "A", "body": _doc("A")}, edited_at=fake_clock.now + MINUTE))
    second_device.sync(*ops)
    copies = [i for i in second_device.live("items").values() if i["conflict_of"] == item]
    assert [(c["title"], c["body"]) for c in copies] == [("B1", _doc("B"))]


def test_dismissing_the_conflict_marker(device: Device, second_device: Device, fake_clock: FakeClock) -> None:
    item = device.new_item(device.dataset(), "x")
    second_device.pull()
    lost = second_device.op("item", item, {"title": "B"})
    fake_clock.advance(MINUTE)
    device.push(device.op("item", item, {"title": "A"}))
    second_device.sync(lost)
    copy = next(i for i in second_device.live("items").values() if i["conflict_of"])
    assert second_device.sync(second_device.op("item", copy["id"], {"conflict_of": None})) == ["applied"]
    assert second_device.item(copy["id"])["conflict_of"] is None
    assert second_device.push(second_device.op("item", copy["id"], {"conflict_of": item})) == [
        "rejected:invalid_field"
    ]


def test_multi_select_changes_from_two_devices_both_keep_their_tag(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    dataset = device.dataset()
    tags = device.prop(dataset, "multi", "Tags")
    a, b, c = (device.option(tags, n, p) for n, p in (("A", "a0"), ("B", "a1"), ("C", "a2")))
    item = device.new_item(dataset, "x", {tags: [c]})
    second_device.pull()
    device.push(device.op("item", item, {f"value:{tags}": {"add": [a], "remove": [c]}}))
    fake_clock.advance(MINUTE)
    second_device.sync(second_device.op("item", item, {f"value:{tags}": {"add": [b]}}))
    assert second_device.item(item)["values"][tags] == [a, b]
    # Removing the last one clears the value.
    second_device.sync(second_device.op("item", item, {f"value:{tags}": {"remove": [a, b]}}))
    assert tags not in second_device.item(item)["values"]


def test_coercion_on_write_and_dropped_values(device: Device) -> None:
    dataset = device.dataset()
    count = device.prop(dataset, "number", "Count")
    pick = device.prop(dataset, "select", "Pick")
    rating = device.prop(dataset, "rating", "Rating")
    created = device.prop(dataset, "created", "Created")
    other = device.prop(device.dataset("Other"), "text", "Elsewhere")
    option = device.option(pick, "Red")
    item = device.new_item(
        dataset,
        "x",
        {count: "1 234,5", pick: option, rating: 4.6, created: 5, other: "nope"},
    )
    assert device.values_of(item) == {count: 1234.5, pick: option, rating: 5}
    # A value that cannot be read as the type is dropped and the op still applies.
    assert device.push(device.op("item", item, {f"value:{count}": "many", "title": "kept"})) == ["applied"]
    device.pull()
    assert device.item(item)["values"][count] == 1234.5
    assert device.item(item)["title"] == "kept"
    # An option that does not exist is dropped; null clears.
    device.push(device.op("item", item, {f"value:{pick}": new_id(), f"value:{rating}": None}))
    assert device.values_of(item) == {count: 1234.5, pick: option}


def test_a_checkbox_value_for_a_select_becomes_yes_in_the_account_language(
    device: Device,
) -> None:
    device.client.patch("/api/v1/me", json={"locale": "cs"})
    dataset = device.dataset()
    pick = device.prop(dataset, "select", "Pick")
    item = device.new_item(dataset, "x", {pick: True})
    device.pull()
    option = device.row("options", device.values_of(item)[pick])
    assert (option["name"], option["property_id"]) == ("Ano", pick)


def test_updated_at_moves_on_edits_only(device: Device, fake_clock: FakeClock) -> None:
    dataset = device.dataset()
    note = device.prop(dataset, "text", "Note")
    item = device.new_item(dataset, "x")
    device.pull()
    created = device.item(item)["updated_at"]
    fake_clock.advance(MINUTE)
    device.sync(device.op("item", item, {"position": "a5", "trashed_at": 1}))
    assert device.item(item)["updated_at"] == created
    fake_clock.advance(MINUTE)
    device.sync(device.op("item", item, {f"value:{note}": "edited"}))
    assert device.item(item)["updated_at"] == created + 2 * MINUTE


INVALID: list[tuple[str, dict[str, Any], str]] = [
    ("dataset", {"position": "a0", "color": "purple"}, "invalid_field"),
    ("dataset", {"position": "a0", "layout": "calendar"}, "invalid_field"),
    ("dataset", {"position": "a0", "sorts": [{"prop": "nobody", "dir": "asc"}]}, "invalid_field"),
    ("dataset", {"position": "a0", "default_reminders": [{"days": 99, "at": "09:00"}]}, "invalid_field"),
    ("dataset", {"name": "no position"}, "missing_field"),
    ("dataset", {"position": "a0", "surprise": 1}, "invalid_field"),
    ("page", {"position": "not a key!"}, "invalid_field"),
    ("item", {"position": "a0"}, "missing_field"),
    ("item", {"dataset_id": "x", "position": "a0"}, "invalid_field"),
    ("nothing", {}, "unknown_entity"),
]


@pytest.mark.parametrize(("entity", "fields", "error"), INVALID)
def test_invalid_ops_are_rejected(device: Device, entity: str, fields: dict[str, Any], error: str) -> None:
    assert device.push(device.op(entity, new_id(), fields, base_seq=0)) == [f"rejected:{error}"]


def test_invalid_content_and_limits(device: Device, monkeypatch: pytest.MonkeyPatch) -> None:
    dataset = device.dataset()
    bad_body = {"type": "doc", "content": [{"type": "table"}]}
    assert device.push(
        device.op("item", new_id(), {"dataset_id": dataset, "position": "a0", "body": bad_body})
    ) == ["rejected:invalid_content"]
    big = {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": "x" * 100_001}]}],
    }
    assert device.push(
        device.op("item", new_id(), {"dataset_id": dataset, "position": "a0", "body": big})
    ) == ["rejected:too_large"]
    monkeypatch.setattr(item_rules, "MAX_ITEMS_PER_DATASET", 1)
    device.new_item(dataset)
    assert device.push(device.op("item", new_id(), {"dataset_id": dataset, "position": "a0"})) == [
        "rejected:too_large"
    ]


def test_ids_must_be_uuids(device: Device) -> None:
    assert device.push(device.op("dataset", "not-a-uuid", {"position": "a0"}, base_seq=0)) == [
        "rejected:invalid_id"
    ]
    dataset = device.dataset()
    assert device.push(
        device.op("item", new_id(), {"dataset_id": dataset, "position": "a0", "value:x": 1})
    ) == ["rejected:invalid_id"]


def test_immutable_fields_cannot_change(device: Device) -> None:
    dataset = device.dataset()
    prop = device.prop(dataset, "select", "Pick")
    option = device.option(prop, "A")
    assert device.push(device.op("dataset", dataset, {"kind": "template"})) == ["rejected:immutable_field"]
    assert device.push(device.op("property", prop, {"dataset_id": device.dataset("Other")})) == [
        "rejected:immutable_field"
    ]
    assert device.push(device.op("option", option, {"property_id": device.prop(dataset, "select", "B")})) == [
        "rejected:immutable_field"
    ]


def test_a_rejected_op_does_not_affect_the_rest_of_the_batch(device: Device) -> None:
    dataset = device.dataset()
    item = new_id()
    statuses = device.sync(
        device.op("item", item, {"dataset_id": dataset, "position": "a0"}, base_seq=0),
        device.op("item", item, {"title": "x" * 1001}),
        device.op("item", item, {"title": "fine"}),
    )
    assert statuses == ["applied", "rejected:invalid_field", "applied"]
    assert device.item(item)["title"] == "fine"


def test_names_of_properties_and_options_stay_unique(device: Device, second_device: Device) -> None:
    dataset = device.dataset()
    second_device.pull()
    first = device.prop(dataset, "select", "Status")
    second = second_device.prop(dataset, "text", "status")
    device.pull()
    assert (device.row("properties", first)["name"], device.row("properties", second)["name"]) == (
        "Status",
        "status (2)",
    )
    a = device.option(first, "Red")
    b = device.option(first, " red ")
    device.pull()
    assert (device.row("options", a)["name"], device.row("options", b)["name"]) == ("Red", "red (2)")


def test_options_belong_to_option_properties_and_status_groups(device: Device) -> None:
    dataset = device.dataset()
    text = device.prop(dataset, "text", "Text")
    assert device.push(
        device.op("option", new_id(), {"property_id": text, "position": "a0"}, base_seq=0)
    ) == ["rejected:invalid_parent"]
    status = device.prop(dataset, "status", "Status")
    select = device.prop(dataset, "select", "Select")
    s, p = device.option(status, "Doing"), device.option(select, "Red", group="done")
    device.pull()
    assert (device.row("options", s)["group"], device.row("options", p)["group"]) == ("todo", None)


def test_property_config_is_checked_and_filled(device: Device) -> None:
    dataset = device.dataset()
    price = device.prop(dataset, "number", "Price", config={"format": "currency", "currency": "CZK"})
    device.pull()
    assert device.row("properties", price)["config"] == {
        "format": "currency",
        "decimals": None,
        "currency": "CZK",
        "unit": "",
        "grouping": True,
        "display": "number",
        "max": 100,
        "show_number": True,
        "color": "graphite",
    }
    gauge = {"display": "bar", "max": 5, "show_number": False, "color": "green_red"}
    assert device.push(device.op("property", price, {"config": gauge})) == ["applied"]
    device.pull()
    assert device.row("properties", price)["config"].items() >= gauge.items()
    for wrong in ({"max": 0}, {"display": "pie"}, {"color": "#ff0000"}):
        assert device.push(device.op("property", price, {"config": wrong})) == ["rejected:invalid_field"]
    assert device.push(
        device.op(
            "property",
            new_id(),
            {"dataset_id": dataset, "type": "text", "position": "a0", "config": {"x": 1}},
            base_seq=0,
        )
    ) == ["rejected:invalid_field"]


def test_roles_point_at_a_property_of_the_dataset_and_the_right_type(device: Device) -> None:
    dataset = device.dataset()
    other = device.dataset("Other")
    done = device.prop(dataset, "checkbox", "Done")
    due = device.prop(dataset, "date", "Due")
    text = device.prop(dataset, "text", "Text")
    foreign = device.prop(other, "checkbox", "Done")
    assert device.push(device.op("dataset", dataset, {"done_property_id": done, "due_property_id": due})) == [
        "applied"
    ]
    for fields in ({"done_property_id": text}, {"due_property_id": done}, {"done_property_id": foreign}):
        assert device.push(device.op("dataset", dataset, fields)) == ["rejected:invalid_role"]


def test_subtasks_are_one_level_deep_within_one_dataset(device: Device) -> None:
    dataset = device.dataset()
    parent = device.new_item(dataset, "Parent")
    child = device.new_item(dataset, "Child", parent_id=parent)
    other = device.new_item(device.dataset("Other"), "Elsewhere")

    def make(parent_id: str) -> list[str]:
        return device.push(
            device.op(
                "item",
                new_id(),
                {"dataset_id": dataset, "position": "a0", "parent_id": parent_id},
                base_seq=0,
            )
        )

    assert make(child) == ["rejected:invalid_parent"]
    assert make(other) == ["rejected:invalid_parent"]
    assert make(new_id()) == ["rejected:invalid_parent"]
    # An item with subtasks cannot become a subtask itself.
    sibling = device.new_item(dataset, "Sibling")
    assert device.push(device.op("item", parent, {"parent_id": sibling})) == ["rejected:invalid_parent"]
    assert device.push(device.op("item", child, {"parent_id": child})) == ["rejected:invalid_parent"]


def test_templates_hold_no_items(device: Device) -> None:
    template = device.dataset("Template", kind="template")
    assert device.push(
        device.op("item", new_id(), {"dataset_id": template, "position": "a0"}, base_seq=0)
    ) == ["rejected:invalid_parent"]


def test_ops_on_tombstones_and_their_children_are_gone(device: Device) -> None:
    dataset = device.dataset()
    item = device.new_item(dataset)
    assert device.push(device.op("dataset", dataset, kind="purge")) == ["applied"]
    assert device.push(device.op("item", item, {"title": "late"})) == ["gone"]
    assert device.push(
        device.op("item", new_id(), {"dataset_id": dataset, "position": "a0"}, base_seq=0)
    ) == ["gone"]
    assert device.push(
        device.op("property", new_id(), {"dataset_id": dataset, "type": "text", "position": "a0"}, base_seq=0)
    ) == ["gone"]
    assert device.push(device.op("dataset", dataset, kind="purge")) == ["gone"]


def test_attachment_waits_for_its_blob(device: Device) -> None:
    from tests.test_blobs import image_bytes, sha, upload

    item = device.new_item(device.dataset())
    data = image_bytes()
    op = device.op(
        "attachment",
        new_id(),
        {
            "item_id": item,
            "blob_hash": sha(data),
            "kind": "image",
            "mime": "image/png",
            "size": 9,
            "position": "a0",
        },
        base_seq=0,
    )
    assert device.push(op) == ["rejected:blob_missing"]
    assert upload(device.client, data).status_code == 204
    # The same op again, after the upload: blob_missing was not recorded as its result.
    assert device.push(op) == ["applied"]
