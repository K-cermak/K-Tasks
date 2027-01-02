"""Pages, rows, columns and blocks: the layout rules of SPEC 5.6 and the block kinds of SPEC 7."""

import pytest

from app.services.merge import layout
from tests.sync_helpers import Device, new_id


def _layout(device: Device) -> tuple[str, str, str]:
    page = device.create("page", {"name": "Page", "position": "a0"})
    row = device.create("row", {"page_id": page, "position": "a0"})
    column = device.create("column", {"row_id": row, "width": 12, "position": "a0"})
    return page, row, column


def _block(device: Device, page: str, column: str, **fields: object) -> list[str]:
    op = device.op(
        "block", new_id(), {"page_id": page, "column_id": column, "position": "a0", **fields}, base_seq=0
    )
    return device.push(op)


def test_rows_and_columns_are_purged_only_when_empty(device: Device) -> None:
    page, row, column = _layout(device)
    block = device.create(
        "block", {"page_id": page, "column_id": column, "position": "a0", "kind": "divider"}
    )
    assert device.push(device.op("column", column, kind="purge")) == ["rejected:not_empty"]
    assert device.push(device.op("row", row, kind="purge")) == ["rejected:not_empty"]
    # The client empties them first; purging what is already gone is answered gone.
    assert (
        device.push(
            device.op("block", block, kind="purge"),
            device.op("column", column, kind="purge"),
            device.op("row", row, kind="purge"),
        )
        == ["applied"] * 3
    )
    assert device.push(device.op("column", column, kind="purge")) == ["gone"]


def test_blocks_and_columns_never_land_on_a_tombstoned_parent(device: Device, second_device: Device) -> None:
    page, row, column = _layout(device)
    block = device.create(
        "block", {"page_id": page, "column_id": column, "position": "a0", "kind": "divider"}
    )
    other = device.create("column", {"row_id": row, "width": 6, "position": "a1"})
    second_device.pull()
    # One device empties and removes a column while the other moves a block into it.
    device.push(device.op("column", other, kind="purge"))
    assert second_device.push(second_device.op("block", block, {"column_id": other})) == [
        "rejected:parent_gone"
    ]
    second_device.pull()
    assert second_device.row("blocks", block)["column_id"] == column
    device.push(device.op("block", block, kind="purge"), device.op("column", column, kind="purge"))
    device.push(device.op("row", row, kind="purge"))
    assert second_device.push(
        second_device.op("column", new_id(), {"row_id": row, "width": 6, "position": "a2"}, base_seq=0)
    ) == ["rejected:parent_gone"]
    assert _block(second_device, page, column, kind="divider") == ["rejected:parent_gone"]


def test_a_block_stays_on_its_page(device: Device) -> None:
    page, _, column = _layout(device)
    other_page, _, other_column = _layout(device)
    block = device.create("block", {"page_id": page, "column_id": column, "position": "a0", "kind": "text"})
    assert device.push(device.op("block", block, {"column_id": other_column})) == ["rejected:invalid_parent"]
    assert device.push(device.op("block", block, {"page_id": other_page})) == ["rejected:immutable_field"]
    assert device.push(device.op("block", block, {"kind": "heading"})) == ["rejected:immutable_field"]


def test_block_kinds_check_their_fields(device: Device) -> None:
    from tests.test_blobs import image_bytes, sha, upload

    page, _, column = _layout(device)
    dataset = device.dataset()
    template = device.dataset("Template", kind="template")
    assert _block(device, page, column, kind="dataset", dataset_id=dataset, layout="board") == ["applied"]
    assert _block(device, page, column, kind="dataset", dataset_id=template) == ["rejected:invalid_parent"]
    assert _block(device, page, column, kind="heading", text="x" * 201) == ["rejected:invalid_field"]
    body = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hi"}]}]}
    assert _block(device, page, column, kind="text", body=body) == ["applied"]
    assert _block(
        device, page, column, kind="text", body={"type": "doc", "content": [{"type": "image"}]}
    ) == ["rejected:invalid_content"]
    assert _block(device, page, column, kind="link", target={"url": "https://example.com"}) == ["applied"]
    assert _block(device, page, column, kind="link", target={"url": "javascript:alert(1)"}) == [
        "rejected:invalid_field"
    ]
    assert _block(device, page, column, kind="web", url="http://example.com") == ["rejected:invalid_field"]
    assert _block(device, page, column, kind="web", url="https://ha.example.com/lovelace") == ["applied"]
    assert _block(device, page, column, kind="divider", height=170) == ["rejected:invalid_field"]
    data = image_bytes()
    assert _block(device, page, column, kind="image", blob_hash=sha(data), mime="image/png") == [
        "rejected:blob_missing"
    ]
    upload(device.client, data)
    assert _block(device, page, column, kind="image", blob_hash=sha(data), mime="image/png", height=224) == [
        "applied"
    ]


def test_layout_limits(device: Device, monkeypatch: pytest.MonkeyPatch) -> None:
    page, row, column = _layout(device)
    monkeypatch.setattr(layout, "MAX_BLOCKS_PER_PAGE", 1)
    monkeypatch.setattr(layout, "MAX_COLUMNS_PER_ROW", 1)
    assert _block(device, page, column, kind="divider") == ["applied"]
    assert _block(device, page, column, kind="divider") == ["rejected:too_large"]
    assert device.push(
        device.op("column", new_id(), {"row_id": row, "width": 6, "position": "a1"}, base_seq=0)
    ) == ["rejected:too_large"]


def test_column_widths_are_twelfths_of_at_least_two(device: Device) -> None:
    _, row, column = _layout(device)
    assert device.push(device.op("column", column, {"width": 1})) == ["rejected:invalid_field"]
    assert device.push(device.op("column", column, {"width": 13})) == ["rejected:invalid_field"]
    assert device.push(device.op("column", column, {"width": 4})) == ["applied"]
    del row


def test_a_page_has_a_colour_from_the_palette(device: Device) -> None:
    page = device.create("page", {"name": "Page", "position": "a0"})
    device.pull()
    assert device.row("pages", page)["color"] == "graphite"
    assert device.push(device.op("page", page, {"color": "teal"})) == ["applied"]
    assert device.push(device.op("page", page, {"color": "chartreuse"})) == ["rejected:invalid_field"]
    device.pull()
    assert device.row("pages", page)["color"] == "teal"


def test_headings_have_an_icon_and_dividers_a_style(device: Device) -> None:
    page, _, column = _layout(device)
    heading = device.create(
        "block",
        {
            "page_id": page,
            "column_id": column,
            "position": "a0",
            "kind": "heading",
            "icon": "star",
            "color": "red",
        },
    )
    assert device.push(device.op("block", heading, {"icon": ""})) == ["applied"]
    assert device.push(device.op("block", heading, {"color": "plaid"})) == ["rejected:invalid_field"]
    assert _block(device, page, column, kind="divider", style="space", text="Later") == ["applied"]
    assert _block(device, page, column, kind="divider", style="dots") == ["rejected:invalid_field"]
    device.pull()
    assert device.row("blocks", heading)["icon"] == ""
    assert device.row("blocks", heading)["color"] == "red"


def test_a_screen_block_shows_today_upcoming_or_starred(device: Device) -> None:
    page, _, column = _layout(device)
    block = device.create(
        "block",
        {"page_id": page, "column_id": column, "position": "a0", "kind": "screen", "screen": "upcoming"},
    )
    assert device.push(device.op("block", block, {"screen": "starred"})) == ["applied"]
    assert device.push(device.op("block", block, {"screen": "someday"})) == ["rejected:invalid_field"]
    device.pull()
    assert device.row("blocks", block)["screen"] == "starred"


def test_a_clock_block_has_a_face_seconds_and_a_zone(device: Device) -> None:
    page, _, column = _layout(device)
    block = device.create(
        "block",
        {"page_id": page, "column_id": column, "position": "a0", "kind": "clock", "face": "analog"},
    )
    change = {"seconds": True, "zone": "America/New_York", "show_zone": False}
    assert device.push(device.op("block", block, change)) == ["applied"]
    assert device.push(device.op("block", block, {"zone": "Mars/Olympus"})) == ["rejected:invalid_field"]
    assert device.push(device.op("block", block, {"face": "sundial"})) == ["rejected:invalid_field"]
    device.pull()
    row = device.row("blocks", block)
    assert (row["face"], row["seconds"], row["zone"], row["show_zone"]) == (
        "analog",
        True,
        "America/New_York",
        False,
    )
    # Empty follows the profile's zone again.
    assert device.push(device.op("block", block, {"zone": ""})) == ["applied"]


def test_a_block_shows_its_header_unless_told_otherwise(device: Device) -> None:
    page, _, column = _layout(device)
    block = device.create("block", {"page_id": page, "column_id": column, "position": "a0", "kind": "clock"})
    device.pull()
    assert device.row("blocks", block)["show_header"] is True
    assert device.push(device.op("block", block, {"show_header": False})) == ["applied"]
    assert device.push(device.op("block", block, {"show_header": "no"})) == ["rejected:invalid_field"]
    device.pull()
    assert device.row("blocks", block)["show_header"] is False


def test_a_text_block_has_a_background_and_can_stay_editable(device: Device) -> None:
    page, _, column = _layout(device)
    block = device.create("block", {"page_id": page, "column_id": column, "position": "a0", "kind": "text"})
    change = {"background": "amber", "always_edit": True}
    assert device.push(device.op("block", block, change)) == ["applied"]
    assert device.push(device.op("block", block, {"background": "#ffcc00"})) == ["rejected:invalid_field"]
    device.pull()
    assert {key: device.row("blocks", block)[key] for key in change} == change


def test_a_countdown_block_has_a_date_and_how_it_counts(device: Device) -> None:
    page, _, column = _layout(device)
    block = device.create(
        "block",
        {"page_id": page, "column_id": column, "position": "a0", "kind": "countdown", "date": "2027-06-14"},
    )
    change = {"date": "2028-02-29T09:30", "precision": "seconds", "yearly": True, "show_date": False}
    assert device.push(device.op("block", block, change)) == ["applied"]
    for invalid in (
        {"date": "2027-02-29"},
        {"date": "20270614"},
        {"date": "2027-06-14T25:00"},
        {"date": "0027-06-14"},
        {"precision": "weeks"},
    ):
        assert device.push(device.op("block", block, invalid)) == ["rejected:invalid_field"]
    device.pull()
    row = device.row("blocks", block)
    assert {key: row[key] for key in change} == change


def test_a_calendar_block_has_up_to_five_calendars(device: Device) -> None:
    page, _, column = _layout(device)
    source = {"name": "Family", "url": "https://example.com/a.ics", "color": "green"}
    block = device.create(
        "block",
        {"page_id": page, "column_id": column, "position": "a0", "kind": "calendar", "calendars": [source]},
    )
    device.pull()
    row = device.row("blocks", block)
    assert (row["calendars"], row["days"], row["show_location"]) == ([source], 7, True)
    assert (row["show_tags"], row["only_tags"]) == (True, [])
    change = {
        "calendars": [source] * 5,
        "days": 30,
        "show_location": False,
        "show_tags": False,
        "only_tags": ["school"],
    }
    assert device.push(device.op("block", block, change)) == ["applied"]
    for invalid in (
        {"calendars": [source] * 6},
        {"calendars": [{**source, "url": "file:///etc/passwd"}]},
        {"calendars": [{**source, "color": "plaid"}]},
        {"days": 5},
        {"only_tags": [""]},
        {"only_tags": ["x"] * 21},
    ):
        assert device.push(device.op("block", block, invalid)) == ["rejected:invalid_field"]
    device.pull()
    assert {key: device.row("blocks", block)[key] for key in change} == change


def test_a_weather_block_has_a_place_a_forecast_and_a_unit(device: Device) -> None:
    page, _, column = _layout(device)
    place = {"name": "Brno", "lat": 49.19522, "lon": 16.60796}
    block = device.create(
        "block",
        {"page_id": page, "column_id": column, "position": "a0", "kind": "weather", "place": place},
    )
    assert device.push(device.op("block", block, {"forecast": True, "unit": "f", "colored": True})) == [
        "applied"
    ]
    for invalid in (
        {"unit": "k"},
        {"place": {"name": "Brno", "lat": 91, "lon": 0}},
        {"place": {"name": "", "lat": 0, "lon": 0}},
        {"place": {"name": "Brno", "lat": 0, "lon": 0, "extra": 1}},
    ):
        assert device.push(device.op("block", block, invalid)) == ["rejected:invalid_field"], invalid
    device.pull()
    row = device.row("blocks", block)
    assert (row["place"], row["forecast"], row["unit"], row["colored"]) == (place, True, "f", True)
    assert device.push(device.op("block", block, kind="purge")) == ["applied"]
    device.pull()
    assert device.row("blocks", block)["place"] is None
