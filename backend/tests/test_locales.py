import json
import re
from pathlib import Path
from typing import Any

import pytest

from app.i18n import LOCALES_DIR

FRONTEND_LOCALES = Path(__file__).resolve().parents[2] / "frontend" / "src" / "locales"


def flatten(messages: dict[str, Any], prefix: str = "") -> dict[str, str]:
    flat: dict[str, str] = {}
    for key, value in messages.items():
        if isinstance(value, dict):
            flat.update(flatten(value, f"{prefix}{key}."))  # pyright: ignore[reportUnknownArgumentType]
        else:
            flat[f"{prefix}{key}"] = value
    return flat


def load(code: str) -> dict[str, str]:
    return flatten(json.loads((LOCALES_DIR / f"{code}.json").read_text()))


def placeholders(message: str) -> set[str]:
    return set(re.findall(r"\{(\w+)\}", message))


CODES = sorted(path.stem for path in LOCALES_DIR.glob("*.json"))
ENGLISH = load("en")


def test_every_interface_language_has_server_texts() -> None:
    # The server writes in the language the interface picked, so both sides ship the same set.
    assert sorted(path.stem for path in FRONTEND_LOCALES.glob("*.json")) == CODES


@pytest.mark.parametrize("code", CODES)
def test_locale_matches_english(code: str) -> None:
    messages = load(code)
    assert sorted(messages) == sorted(ENGLISH)
    for key, message in messages.items():
        assert message.strip(), key
        assert placeholders(message) == placeholders(ENGLISH[key]), key
        # str.format would fail on a stray brace when the message is sent.
        message.format(**dict.fromkeys(placeholders(message), "x"))
