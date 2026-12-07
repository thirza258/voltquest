"""Per-request context shared with services and logs without passing HTTP objects around.

The middleware in ``app/main.py`` sets these for every HTTP request. Services read them for audit
records and rate-limit keys; outside a request they are ``None``.
"""

from __future__ import annotations

import hashlib
import re
import secrets
from contextvars import ContextVar

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)
client_ip_var: ContextVar[str | None] = ContextVar("client_ip", default=None)

_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


def new_request_id(incoming: str | None) -> str:
    """Keep a well-formed incoming ``X-Request-ID`` (for tracing across proxies), else make one."""
    return incoming if incoming and _REQUEST_ID.match(incoming) else secrets.token_hex(8)


def current_request_id() -> str | None:
    return request_id_var.get()


def client_key() -> str:
    """A short, non-reversible key for the caller's address, used only to bucket rate limits."""
    ip = client_ip_var.get() or "unknown"
    return hashlib.sha256(ip.encode("utf-8")).hexdigest()[:16]
