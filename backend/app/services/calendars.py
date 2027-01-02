"""The events of calendar blocks, fetched from .ics addresses by the server (SPEC 7.13).

Fetching addresses that users supply is a server-side request forgery risk. Every hop resolves the
host, refuses internal addresses (unless allowed), and then connects to exactly the address that was
checked, so a second DNS answer cannot point somewhere else. Ported from K-Calendar.
"""

import ipaddress
import logging
import socket
import time
from datetime import datetime, timedelta
from urllib.parse import urljoin, urlsplit, urlunsplit
from zoneinfo import ZoneInfo

import httpx2

from app.branding import get_branding
from app.errors import AppError
from app.schemas.calendar import CalendarEvent, CalendarEvents
from app.services import ics
from app.services.cache import TimedCache
from app.version import VERSION

logger = logging.getLogger(__name__)

MAX_BYTES = 10 * 1024 * 1024
TIMEOUT_S = 30
MAX_REDIRECTS = 5
# Less than the half an hour after which the client asks again.
TTL_S = 15 * 60
# A day more than the longest range of a block, for an answer kept past midnight.
DAYS = 32


class CalendarPrivateError(AppError):
    def __init__(self) -> None:
        super().__init__(422, "calendar_private", "The address leads to an internal network")


class CalendarInvalidError(AppError):
    def __init__(self) -> None:
        super().__init__(422, "calendar_invalid", "The address does not lead to an iCalendar file")


class CalendarUnavailableError(AppError):
    def __init__(self, reason: str) -> None:
        # The address itself stays out of the log: private calendars have their secret in it.
        logger.info("A calendar could not be fetched: %s", reason)
        super().__init__(502, "calendar_unavailable", "The calendar cannot be reached")


def _allowed(address: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    # Not global covers loopback, private, link-local, reserved and carrier-grade NAT addresses.
    return address.is_global and not address.is_multicast and not address.is_reserved


def resolve(host: str, port: int, allow_private: bool) -> str:
    """One address of host that may be fetched; all of them must pass, or none is used."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError, UnicodeError:
        raise CalendarUnavailableError("the host could not be found") from None
    addresses = [ipaddress.ip_address(info[4][0]) for info in infos]
    if not addresses:
        raise CalendarUnavailableError("the host could not be found")
    if not allow_private and not all(_allowed(a) for a in addresses):
        raise CalendarPrivateError()
    return str(addresses[0])


def fetch(url: str, *, allow_private: bool) -> bytes:
    """GET, following redirects one checked hop at a time."""
    deadline = time.monotonic() + TIMEOUT_S
    headers = {
        "User-Agent": f"{get_branding().name}/{VERSION} (calendar block)",
        "Accept": "text/calendar, */*;q=0.5",
    }
    current = url
    with httpx2.Client(timeout=10, follow_redirects=False, trust_env=False) as client:
        for _ in range(MAX_REDIRECTS + 1):
            try:
                parts = urlsplit(current)
                host, port = parts.hostname, parts.port
            except ValueError:
                raise CalendarUnavailableError("the address is not valid") from None
            if parts.scheme not in ("http", "https") or not host:
                raise CalendarUnavailableError("the address is not http or https")
            port = port or (443 if parts.scheme == "https" else 80)
            address = resolve(host, port, allow_private)
            literal = f"[{address}]" if ":" in address else address
            name = f"[{host}]" if ":" in host else host
            pinned = urlunsplit((parts.scheme, f"{literal}:{port}", parts.path or "/", parts.query, ""))
            try:
                request = client.build_request(
                    "GET",
                    pinned,
                    headers={**headers, "Host": name if parts.port is None else f"{name}:{port}"},
                    extensions={"sni_hostname": host},
                )
                response = client.send(request, stream=True)
            except (httpx2.HTTPError, httpx2.InvalidURL, UnicodeError) as exc:
                raise CalendarUnavailableError(type(exc).__name__) from None
            try:
                if response.status_code in (301, 302, 303, 307, 308):
                    current = urljoin(current, response.headers.get("location") or "")
                    if time.monotonic() > deadline:
                        raise CalendarUnavailableError("it took too long")
                    continue
                if response.status_code != 200:
                    raise CalendarUnavailableError(f"the server answered {response.status_code}")
                body = bytearray()
                for chunk in response.iter_bytes():
                    body += chunk
                    if len(body) > MAX_BYTES:
                        raise CalendarUnavailableError("it is larger than 10 MB")
                    if time.monotonic() > deadline:
                        raise CalendarUnavailableError("it took too long")
                return bytes(body)
            except httpx2.HTTPError as exc:
                raise CalendarUnavailableError(type(exc).__name__) from None
            finally:
                response.close()
    raise CalendarUnavailableError("too many redirects")


def _text(value: datetime) -> str:
    return value.isoformat(timespec="minutes")


class CalendarClient:
    """Keeps the answers for a while, so that the devices of a user share them."""

    def __init__(self, *, allow_private: bool) -> None:
        self._allow_private = allow_private
        self._events = TimedCache[tuple[str, str, str], CalendarEvents](TTL_S, max_entries=100)

    def events(self, url: str, zone: str) -> CalendarEvents:
        today = datetime.now(ZoneInfo(zone)).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
        key = (url, zone, _text(today))
        cached = self._events.get(key)
        if cached:
            return cached
        body = fetch(url, allow_private=self._allow_private)
        try:
            found = ics.expand(ics.parse(body, zone), today, today + timedelta(days=DAYS), zone)
        except ics.IcsError as exc:
            logger.info("A calendar could not be read: %s", type(exc).__name__)
            raise CalendarInvalidError() from None
        result = CalendarEvents(
            events=[
                CalendarEvent(
                    title=o.event.title,
                    location=o.event.location,
                    description=o.event.description,
                    tags=o.event.tags,
                    all_day=o.event.all_day,
                    start=_text(o.start),
                    end=_text(o.end),
                )
                for o in found
            ],
            fetched_at=int(time.time() * 1000),
        )
        self._events.put(key, result)
        return result
