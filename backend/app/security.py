import json
import logging
import re
from typing import Any
from urllib.parse import parse_qs

from starlette.types import ASGIApp, Message, Receive, Scope, Send

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

_DIRECTIVES = {
    "default-src": "'self'",
    "script-src": "'self'",
    "style-src": "'self'",
    "img-src": "'self' blob: data:",
    "font-src": "'self'",
    "connect-src": "'self'",
    "manifest-src": "'self'",
    "worker-src": "'self'",
    # Web blocks (SPEC 7.7). Allowed even while an admin has them turned off: the service worker
    # keeps index.html with the headers it was first fetched with.
    "frame-src": "'self' https:",
    "object-src": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
    "frame-ancestors": "'none'",
}


def _render(directives: dict[str, str]) -> str:
    return "; ".join(f"{name} {value}" for name, value in directives.items())


CSP = _render(_DIRECTIVES)

# The captcha widget runs in this same-origin frame, so the app itself never loosens its policy.
# The policy cannot follow the admin's setting: the service worker keeps index.html with the
# headers it was first fetched with.
CAPTCHA_FRAME_PATH = "/captcha.html"
# From each provider's CSP documentation.
_CAPTCHA_SOURCES = {
    "recaptcha": {
        "script-src": "https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
        "frame-src": "https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
        # Not in Google's list, but api.js also reports to /recaptcha/api2/clr.
        "connect-src": "https://www.google.com/recaptcha/",
    },
    "turnstile": {
        "script-src": "https://challenges.cloudflare.com",
        "frame-src": "https://challenges.cloudflare.com",
    },
    "hcaptcha": {
        "script-src": "https://hcaptcha.com https://*.hcaptcha.com",
        "frame-src": "https://hcaptcha.com https://*.hcaptcha.com",
        "style-src": "https://hcaptcha.com https://*.hcaptcha.com",
        "connect-src": "https://hcaptcha.com https://*.hcaptcha.com",
    },
}


def _captcha_frame_csp(provider: str) -> str:
    directives = {**_DIRECTIVES, "frame-src": "'self'", "frame-ancestors": "'self'"}
    for name, sources in _CAPTCHA_SOURCES.get(provider, {}).items():
        directives[name] = f"{directives[name]} {sources}"
    return _render(directives)


CAPTCHA_FRAME_CSP = {provider: _captcha_frame_csp(provider) for provider in (*_CAPTCHA_SOURCES, "altcha")}

# FastAPI's API docs page loads Swagger UI from a CDN; it is a developer page outside the app itself.
DOCS_CSP = (
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "style-src 'self' https://cdn.jsdelivr.net; img-src 'self' data: https://fastapi.tiangolo.com; "
    "frame-ancestors 'none'"
)

_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"referrer-policy", b"no-referrer"),
    # Beyond SPEC 7: no other window keeps a handle on the app, and it never asks for these.
    (b"cross-origin-opener-policy", b"same-origin"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=(), payment=(), usb=()"),
]


class SecurityMiddleware:
    """Rejects cross-site state-changing API requests and adds security headers to every response.

    Written as plain ASGI middleware because Starlette's BaseHTTPMiddleware buffers streaming
    responses, which would break Server-Sent Events.
    """

    def __init__(self, app: ASGIApp, *, base_url: str, docs_path: str) -> None:
        self.app = app
        self.origin = base_url
        self.docs_path = docs_path

    def _cross_site(self, headers: dict[bytes, bytes]) -> bool:
        if b"authorization" in headers:
            return False
        origin = headers.get(b"origin")
        if origin is not None:
            return origin.decode("latin-1") != self.origin
        return headers.get(b"sec-fetch-site", b"same-origin") not in (b"same-origin", b"none")

    def _csp(self, path: str, query: bytes) -> str:
        if path == self.docs_path:
            return DOCS_CSP
        if path == CAPTCHA_FRAME_PATH:
            # Only the fixed sources of a known provider; the query cannot name others.
            provider = parse_qs(query.decode("latin-1")).get("provider", [""])[0]
            return CAPTCHA_FRAME_CSP.get(provider, CSP)
        return CSP

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path: str = scope["path"]
        headers = dict(scope["headers"])
        if scope["method"] not in _SAFE_METHODS and path.startswith("/api/") and self._cross_site(headers):
            await _reject(send, headers.get(b"origin", b"another site").decode("latin-1"), self.origin)
            return
        csp = self._csp(path, scope.get("query_string", b"")).encode()

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                message["headers"] = [
                    *message.get("headers", []),
                    *_HEADERS,
                    (b"content-security-policy", csp),
                ]
            await send(message)

        await self.app(scope, receive, send_with_headers)


async def _reject(send: Send, came_from: str, expected: str) -> None:
    # Naming both addresses: the usual cause is APP_BASE_URL not matching the address in the browser.
    message = f"Cross-site request refused: it came from {came_from}, but APP_BASE_URL is {expected}"
    body = json.dumps({"code": "cross_origin", "message": message}).encode()
    headers: list[Any] = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(body)).encode()),
        *_HEADERS,
        (b"content-security-policy", CSP.encode()),
    ]
    await send({"type": "http.response.start", "status": 403, "headers": headers})
    await send({"type": "http.response.body", "body": body})


_TOKEN_PATH = re.compile(r"^/(invite|reset)/[^/?#]+")


class RedactTokensFilter(logging.Filter):
    """Keeps invite and reset tokens, which appear in page URLs, out of the access log."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) >= 3 and isinstance(args[2], str):
            record.args = (*args[:2], _TOKEN_PATH.sub(r"/\1/[redacted]", args[2]), *args[3:])
        return True


def install_log_redaction() -> None:
    access = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, RedactTokensFilter) for f in access.filters):
        access.addFilter(RedactTokensFilter())
