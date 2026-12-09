"""Names compared without case, and the deterministic options derived from them (SPEC 4.9, 5.5)."""

import unicodedata
import uuid

from app.schemas.views import PALETTE

_FNV_OFFSET = 0x811C9DC5
_FNV_PRIME = 0x01000193


def fold(name: str) -> str:
    """NFC and the default Unicode lowercase, which JavaScript's toLowerCase() matches exactly."""
    return unicodedata.normalize("NFC", name.strip()).lower()


def fnv1a(data: bytes) -> int:
    h = _FNV_OFFSET
    for byte in data:
        h = ((h ^ byte) * _FNV_PRIME) & 0xFFFFFFFF
    return h


def option_id(property_id: str, name: str) -> str:
    return str(uuid.uuid5(uuid.UUID(property_id), fold(name)))


def option_color(name: str) -> str:
    return PALETTE[fnv1a(fold(name).encode()) % len(PALETTE)]


def deduplicated(name: str, taken: set[str], max_length: int) -> str:
    """Two devices may create the same name offline; the later one becomes "Name (2)" (SPEC 4.1)."""
    if fold(name) not in taken:
        return name
    n = 2
    while True:
        suffix = f" ({n})"
        candidate = name[: max_length - len(suffix)] + suffix
        if fold(candidate) not in taken:
            return candidate
        n += 1
