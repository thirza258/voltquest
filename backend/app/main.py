"""FastAPI application factory for the VoltQuest backend."""

from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.errors import service_error_response
from app.api.router import api_router
from app.api.mcp import create_mcp
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.core.request_context import client_ip_var, new_request_id, request_id_var
from app.db.session import create_all, session_scope
from app.domain.errors import ServiceError
from app.services import content, showcase

configure_logging(get_settings().log_format)
log = logging.getLogger("voltquest")
access_log = logging.getLogger("voltquest.access")


class RequestContextMiddleware:
    """Request ids, client address for rate limits, and one access log line per HTTP request.

    Pure ASGI (not BaseHTTPMiddleware) so streamed MCP responses pass through untouched.
    """

    def __init__(self, app, trust_proxy_headers: bool) -> None:
        self.app = app
        self.trust_proxy_headers = trust_proxy_headers

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {key.decode("latin-1").lower(): value.decode("latin-1") for key, value in scope.get("headers", [])}
        request_id = new_request_id(headers.get("x-request-id"))
        client = (scope.get("client") or (None, None))[0]
        if self.trust_proxy_headers:
            # X-Real-IP is set by the proxy itself. In X-Forwarded-For only the last entry was added by
            # the trusted proxy; earlier entries come from the client and can be forged.
            forwarded = headers.get("x-real-ip") or headers.get("x-forwarded-for", "").split(",")[-1].strip()
            client = forwarded or client
        id_token, ip_token = request_id_var.set(request_id), client_ip_var.set(client)
        started = time.perf_counter()
        status_holder = {"status": 500, "started": False}

        async def send_with_id(message):
            if message["type"] == "http.response.start":
                status_holder.update(status=message["status"], started=True)
                message = {**message, "headers": [*message.get("headers", []), (b"x-request-id", request_id.encode("latin-1"))]}
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception as exc:
            # Handled here rather than by an app exception handler: Starlette runs those outside this
            # middleware, after the request id is gone and without the X-Request-ID header.
            if status_holder["started"]:
                raise
            log.error("Unhandled error: %s", type(exc).__name__, exc_info=exc)
            response = JSONResponse(status_code=500, content={"detail": "internal_error", "request_id": request_id})
            await response(scope, receive, send_with_id)
        finally:
            access_log.info("%s %s %s", scope.get("method"), scope.get("path"), status_holder["status"], extra={
                "method": scope.get("method"), "path": scope.get("path"), "status": status_holder["status"],
                "duration_ms": round((time.perf_counter() - started) * 1000, 1)})
            request_id_var.reset(id_token)
            client_ip_var.reset(ip_token)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Create the database schema and load quest content before serving."""
    settings = get_settings()
    settings.warn_insecure()
    create_all()
    content.load_content()
    log.info("VoltQuest %s ready (%d levels)", settings.app_version, len(content.get_levels()))
    with session_scope() as db:
        showcase.seed_showcase_projects(db)
    async with _app.state.mcp.session_manager.run():
        yield


def create_app() -> FastAPI:
    """Build the ASGI app with CORS and every ``/api`` router mounted."""
    settings = get_settings()
    app = FastAPI(
        title="VoltQuest API",
        version=settings.app_version,
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID"],
    )
    app.add_middleware(RequestContextMiddleware, trust_proxy_headers=settings.trust_proxy_headers)
    app.add_exception_handler(ServiceError, service_error_response)
    app.include_router(api_router)
    mcp, mcp_app = create_mcp()
    app.state.mcp = mcp
    app.mount("/api/mcp", mcp_app)
    return app


app = create_app()
