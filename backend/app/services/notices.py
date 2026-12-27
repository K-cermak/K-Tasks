"""The third-party notices: the licences of everything the app ships, served at /third-party-notices.txt.

The web app's part is written by the frontend build (scripts/thirdPartyNotices.ts); the server's part is
read from the installed packages, so it matches the image exactly. In development the virtual environment
also holds the dev tools, which then appear too.
"""

import platform
import sysconfig
from functools import cache
from importlib.metadata import Distribution, distributions
from pathlib import Path

from app.branding import get_branding
from app.version import PACKAGE, VERSION

WEB_NOTICES_FILE = "third-party-notices-web.txt"

# The weather blocks show data the server asks Open-Meteo for (SPEC 7.11), which requires attribution.
DATA_NOTICES = (
    "Weather data by Open-Meteo.com, licensed under CC BY 4.0.\n"
    "https://open-meteo.com/\n"
    "https://creativecommons.org/licenses/by/4.0/\n"
)

_URL_LABELS = ("source", "source code", "repository", "code", "github", "homepage", "home")


def _license(dist: Distribution) -> str:
    meta = dist.metadata
    if expression := meta.get("License-Expression"):
        return expression
    # Older metadata may put the whole licence text in this field, which is shown below anyway.
    license_field = (meta.get("License") or "").strip()
    if license_field and "\n" not in license_field and len(license_field) <= 60:
        return license_field
    classifiers = [
        c.split(" :: ")[-1] for c in meta.get_all("Classifier") or [] if c.startswith("License ::")
    ]
    return " OR ".join(classifiers) or "UNKNOWN"


def _url(dist: Distribution) -> str:
    urls: dict[str, str] = {}
    for entry in dist.metadata.get_all("Project-URL") or []:
        label, _, url = entry.partition(",")
        urls[label.strip().lower()] = url.strip()
    for label in _URL_LABELS:
        if label in urls:
            return urls[label]
    return (
        dist.metadata.get("Home-page")
        or next(iter(urls.values()), "")
        or f"https://pypi.org/project/{dist.name}/"
    )


def _license_texts(dist: Distribution) -> list[str]:
    texts: list[str] = []
    for name in dist.metadata.get_all("License-File") or []:
        # Metadata 2.4 keeps licence files under licenses/ in .dist-info, older versions next to METADATA.
        text = dist.read_text(f"licenses/{name}") or dist.read_text(name)
        if text and text.strip():
            texts.append(text.strip())
    return texts


def _entry(name: str, version: str, license_name: str, url: str, texts: list[str]) -> str:
    body = "\n\n".join(texts) if texts else "The package includes no license file."
    return f"{name} {version} — {license_name}\n{url}\n\n{body}\n"


def _python_entry() -> str | None:
    license_file = Path(sysconfig.get_paths()["stdlib"]) / "LICENSE.txt"
    if not license_file.is_file():
        return None
    texts = [license_file.read_text().strip()]
    return _entry("Python", platform.python_version(), "PSF-2.0", "https://www.python.org/", texts)


def server_notices() -> str:
    entries: dict[str, str] = {}
    for dist in distributions():
        name = dist.metadata["Name"]
        if name == PACKAGE:
            continue
        entries[name.lower()] = _entry(name, dist.version, _license(dist), _url(dist), _license_texts(dist))
    texts = [text for _, text in sorted(entries.items())]
    if python := _python_entry():
        texts.insert(0, python)
    return "\n".join(texts)


@cache
def third_party_notices(static_dir: Path) -> str:
    """The whole notices file; built once, as the installed packages and the frontend build do not change."""
    name = get_branding().name
    web_file = static_dir / WEB_NOTICES_FILE
    web = web_file.read_text().strip() + "\n" if web_file.is_file() else "The web app has not been built.\n"
    sections = [
        f"Third-party notices for {name} {VERSION}\n\n"
        f"{name} includes the following third-party software. Each is listed with\n"
        "its version, license and the full text of its license and copyright notice.",
        f"== In the web app ==\n\n{web}",
        f"== In the server ==\n\n{server_notices()}",
        f"== Data ==\n\n{DATA_NOTICES}",
    ]
    return "\n\n".join(sections)
