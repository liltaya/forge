"""Request checks that keep the API reachable only from this machine"""

from __future__ import annotations

from urllib.parse import urlsplit

from fastapi import HTTPException, status
from starlette.requests import HTTPConnection

from forge.settings import is_loopback

LOOPBACK_HOSTNAMES = frozenset({"localhost", "127.0.0.1", "::1"})


def refusal(connection: HTTPConnection) -> str | None:
    """Return why a request must be refused, or None.

    There is no authentication. Binding to 127.0.0.1 keeps remote machines out, but a
    web page open in the local browser can still reach the API: the Host check stops
    DNS rebinding and the Origin check stops cross-site requests. Same rules as
    BuildScope, for HTTP and WebSocket alike.
    """
    client = connection.client.host if connection.client else ""
    if not is_loopback(client):
        return "Loopback clients only"

    host = connection.headers.get("host", "")
    try:
        hostname = urlsplit(f"//{host}").hostname
    except ValueError:
        hostname = None
    if hostname not in LOOPBACK_HOSTNAMES:
        return "Untrusted Host header"

    origin = connection.headers.get("origin")
    if origin is not None:
        try:
            scheme, netloc = urlsplit(origin)[:2]
        except ValueError:
            return "Malformed Origin header"
        if scheme not in {"http", "https"} or netloc != host:
            return "Cross-origin requests are not allowed"
    return None


def require_local_request(connection: HTTPConnection) -> None:
    """Dependency for WebSocket routes, which HTTP middleware does not see."""
    reason = refusal(connection)
    if reason:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=reason)
