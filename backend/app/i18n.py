"""Texts the server writes for people: e-mails, push notifications, default names (SPEC 10, 12).

A language is a JSON file in locales/ with the same keys as en.json; missing keys fall back to English.
"""

import json
from functools import cache
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from app.models import User

LOCALES_DIR = Path(__file__).resolve().parent / "locales"
# The files are looked up by name rather than built from the locale, which comes from the user.
_FILES = {path.stem: path for path in LOCALES_DIR.glob("*.json")}


@cache
def _messages(locale: str) -> dict[str, Any]:
    path = _FILES.get(locale)
    return json.loads(path.read_text()) if path else {}


def _lookup(messages: dict[str, Any], key: str) -> str | None:
    node: Any = messages
    for part in key.split("."):
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]  # pyright: ignore[reportUnknownVariableType]
    return node if isinstance(node, str) else None


def message_locale(user: User) -> str:
    """The language to write to a user in: their choice, else what their device picked (SPEC 10)."""
    if user.locale != "system":
        return user.locale
    return user.device_locale or "en"


def t(locale: str, key: str, **values: object) -> str:
    text = _lookup(_messages(locale), key) or _lookup(_messages("en"), key) or key
    return text.format(**values) if values else text
