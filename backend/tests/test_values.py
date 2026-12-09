"""The value rules against shared/fixtures/conversions.json, which the client's twin also reads."""

import json
from pathlib import Path
from typing import Any

import pytest

from app.schemas.views import PALETTE
from app.services.merge import values as v
from app.services.merge.names import deduplicated, fold, option_color, option_id

FIXTURES = json.loads(
    (Path(__file__).resolve().parents[2] / "shared" / "fixtures" / "conversions.json").read_text()
)
PID: str = FIXTURES["property_id"]


class Sink:
    """The options of the converted property, creating missing ones as the merge service does."""

    def __init__(self, listed: dict[str, v.OptionInfo]) -> None:
        self.options = dict(listed)
        self.created: list[dict[str, Any]] = []

    def option_for(self, name: str, group: str | None) -> str:
        for option in self.options.values():
            if fold(option.name) == fold(name):
                return option.id
        new_id = option_id(PID, name)
        self.options[new_id] = v.OptionInfo(new_id, name.strip(), "", group, option_color(name))
        self.created.append({"name": name.strip(), "group": group})
        return new_id


def _resolve(value: Any, ids: dict[str, str]) -> Any:
    """Replaces "@Name" with the ID of the option of that name."""
    if isinstance(value, str) and value.startswith("@"):
        name = value[1:]
        return ids.get(name, option_id(PID, name))
    if isinstance(value, list):
        return [_resolve(i, ids) for i in value]  # pyright: ignore[reportUnknownVariableType]
    return value


def test_palette_order_matches_the_fixtures() -> None:
    assert list(PALETTE) == FIXTURES["palette"]


@pytest.mark.parametrize("case", FIXTURES["names"], ids=lambda c: c["name"])
def test_names_fold_into_deterministic_ids_and_colours(case: dict[str, str]) -> None:
    assert fold(case["name"]) == case["fold"]
    assert option_id(PID, case["name"]) == case["option_id"]
    assert option_color(case["name"]) == case["color"]


@pytest.mark.parametrize(
    "case", FIXTURES["conversions"], ids=lambda c: f"{c['from']}->{c['to']}:{json.dumps(c['value'])}"
)
def test_conversions(case: dict[str, Any]) -> None:
    listed = {
        f"listed-{o['name']}": v.OptionInfo(
            f"listed-{o['name']}", o["name"], o["position"], o["group"], o["color"]
        )
        for o in case.get("options", [])
    }
    ids = {o.name: o.id for o in listed.values()}
    sink = Sink(listed)
    value = _resolve(case["value"], ids)
    converted = v.convert(value, case["from"], case["to"], listed, sink, FIXTURES["yes"])
    if converted is not v.DROP:
        converted = v.normalize(case["to"], {}, converted, sink.options)
    assert (None if converted is v.DROP else converted) == _resolve(case["expect"], ids)
    if "created" in case:
        assert sink.created == case["created"]


def test_validity_rules() -> None:
    options = {"a": v.OptionInfo("a", "A", "a0", None, "red")}
    assert v.normalize("date", {"range": True}, {"start": "2026-01-02", "end": "2026-01-01"}, {}) is v.DROP
    assert (
        v.normalize("date", {"range": True}, {"start": "2026-01-02", "end": "2026-01-02T10:00"}, {}) is v.DROP
    )
    assert v.normalize("date", {}, {"start": "2026-01-02", "end": "2026-01-03"}, {}) is v.DROP
    assert v.normalize("date", {"range": True}, {"start": "2026-01-02", "end": "2026-01-03"}, {}) == {
        "start": "2026-01-02",
        "end": "2026-01-03",
    }
    assert v.normalize("number", {}, 5.0, {}) == 5
    assert isinstance(v.normalize("number", {}, 5.0, {}), int)
    assert v.normalize("rating", {}, 6, {}) is v.DROP
    assert v.normalize("multi", {}, ["a", "gone", "a"], options) == ["a"]
    assert v.normalize("multi", {}, ["gone"], options) is v.DROP
    assert v.normalize("select", {}, "gone", options) is v.DROP
    assert v.normalize("url", {}, "ftp://example.com", {}) is v.DROP
    assert v.normalize("phone", {}, "+-()", {}) is v.DROP


def test_coercion_reads_a_value_as_the_type_its_shape_suggests() -> None:
    sink = Sink({})
    assert v.coerce("number", {}, "1 234,5", sink, "Yes") == 1234.5
    assert v.coerce("text", {}, 12.5, sink, "Yes") == "12.5"
    assert v.coerce("text", {}, True, sink, "Yes") == "true"
    assert v.coerce("text", {}, {"start": "2026-01-01"}, sink, "Yes") == "2026-01-01"
    assert v.coerce("select", {}, True, sink, "Ano") == option_id(PID, "Ano")
    assert v.coerce("number", {}, "nope", sink, "Yes") is v.DROP
    assert v.coerce("checkbox", {}, None, sink, "Yes") is v.DROP


def test_deduplicated_names_stay_within_the_limit() -> None:
    taken = {fold("Status"), fold("Status (2)")}
    assert deduplicated("status", taken, 100) == "status (3)"
    long = "x" * 100
    assert len(deduplicated(long, {fold(long)}, 100)) == 100


@pytest.mark.parametrize("case", FIXTURES["coercions"], ids=lambda c: f"{c['type']}:{json.dumps(c['value'])}")
def test_coercions(case: dict[str, Any]) -> None:
    listed = {
        f"listed-{o['name']}": v.OptionInfo(
            f"listed-{o['name']}", o["name"], o["position"], o["group"], o["color"]
        )
        for o in case.get("options", [])
    }
    ids = {o.name: o.id for o in listed.values()}
    sink = Sink(listed)
    retired = frozenset(case.get("retired", []))
    value = v.coerce(case["type"], {}, case["value"], sink, FIXTURES["yes"], retired)
    assert (None if value is v.DROP else value) == _resolve(case["expect"], ids)
    if "created" in case:
        assert sink.created == case["created"]
