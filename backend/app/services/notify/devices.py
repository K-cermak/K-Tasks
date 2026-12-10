"""Devices that receive push notifications (SPEC 10)."""

import ipaddress
import socket
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.errors import InvalidInputError
from app.models import PushSubscription, User
from app.schemas.account import PushSubscriptionIn
from app.services import clock


def _public(address: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    return not (
        address.is_private
        or address.is_loopback
        or address.is_link_local
        or address.is_multicast
        or address.is_reserved
        or address.is_unspecified
    )


def endpoint_allowed(endpoint: str) -> bool:
    """A push endpoint comes from the browser, so the server would post to an address a user chose.
    It must be https and lead to public addresses only, never into the server's own network."""
    parts = urlsplit(endpoint)
    if parts.scheme != "https" or not parts.hostname:
        return False
    try:
        infos = socket.getaddrinfo(parts.hostname, parts.port or 443, type=socket.SOCK_STREAM)
    except socket.gaierror, UnicodeError:
        return False
    addresses = [ipaddress.ip_address(info[4][0]) for info in infos]
    return bool(addresses) and all(_public(a) for a in addresses)


def subscribe(db: Session, user: User, body: PushSubscriptionIn, user_agent: str | None) -> None:
    """Registers this device for push. An endpoint is one browser profile, so it belongs to
    whoever subscribed with it last."""
    if not endpoint_allowed(body.endpoint):
        raise InvalidInputError("invalid_endpoint", "This push address is not allowed")
    existing = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    if existing is None:
        existing = PushSubscription(endpoint=body.endpoint, created_at=clock.now_ms())
        db.add(existing)
    existing.user_id = user.id
    existing.p256dh = body.keys.p256dh
    existing.auth = body.keys.auth
    existing.user_agent = (user_agent or "")[:300] or None
    db.commit()


def unsubscribe(db: Session, user: User, endpoint: str) -> None:
    existing = db.scalar(
        select(PushSubscription).where(
            PushSubscription.endpoint == endpoint, PushSubscription.user_id == user.id
        )
    )
    if existing is not None:
        db.delete(existing)
        db.commit()


def is_subscribed(db: Session, user: User, endpoint: str) -> bool:
    found = db.scalar(
        select(PushSubscription.id).where(
            PushSubscription.endpoint == endpoint, PushSubscription.user_id == user.id
        )
    )
    return found is not None
