"""Application settings loaded from the environment (see docs/API.md)."""

from __future__ import annotations

import logging
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import AliasChoices, Field, SecretStr

log = logging.getLogger("voltquest.config")

#: The ``backend/`` directory — CONTENT_DIR is resolved relative to it.
BACKEND_DIR = Path(__file__).resolve().parents[2]

#: Fallback signing secret used only when JWT_SECRET is unset (dev convenience).
DEV_JWT_SECRET = "voltquest-development-secret-change-me-before-deploy"
#: Secrets published in this repository's examples; anyone could forge tokens signed with them.
KNOWN_PUBLIC_SECRETS = frozenset({DEV_JWT_SECRET, "dev-secret-change-me", "change-me", "changeme", "secret"})
MIN_JWT_SECRET_BYTES = 32


class Settings(BaseSettings):
    """Environment-driven configuration.

    ``CORS_ORIGINS`` is a comma-separated string (not JSON) so it can be set
    straight from docker-compose; read the parsed form via
    :attr:`cors_origin_list`.
    """

    model_config = SettingsConfigDict(env_file=".env", extra="ignore", case_sensitive=False)

    database_url: str = "sqlite:///./voltquest.db"
    jwt_secret: str = ""
    content_dir: str = "../content"
    cors_origins: str = "http://localhost:5173,http://localhost:8080"
    app_version: str = "1.0.0"
    public_app_url: str = "http://localhost:5173"
    jwt_algorithm: str = "HS256"
    jwt_expiry_days: int = 30
    ai_api_key: SecretStr = Field(default="", validation_alias=AliasChoices("OPENROUTER_API_KEY", "AI_API_KEY"))
    ai_base_url: str = "https://openrouter.ai/api/v1"
    ai_model: str = "openai/gpt-4.1-mini"
    mcp_allowed_hosts: str = "pcb.nevatal.id,localhost,localhost:*,127.0.0.1,127.0.0.1:*,backend:8000,testserver"
    #: ``production`` refuses to start with a missing, published or short JWT secret.
    app_env: str = "development"
    #: ``text`` (default) or ``json`` (one object per line, with request ids).
    log_format: str = "text"
    #: Read the client address from X-Real-IP / X-Forwarded-For (only behind the bundled nginx).
    trust_proxy_headers: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        """Allowed CORS origins as a list (``["*"]`` allows every origin)."""
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def content_path(self) -> Path:
        """CONTENT_DIR resolved against the backend directory when relative."""
        raw = Path(self.content_dir).expanduser()
        return raw if raw.is_absolute() else (BACKEND_DIR / raw).resolve()

    @property
    def jwt_secret_effective(self) -> str:
        """The signing secret, falling back to the insecure dev default."""
        return self.jwt_secret or DEV_JWT_SECRET

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def is_memory_sqlite(self) -> bool:
        """True for in-memory SQLite URLs, which need a shared static pool."""
        return self.is_sqlite and (
            ":memory:" in self.database_url or self.database_url in ("sqlite://", "sqlite:///")
        )

    def jwt_secret_problem(self) -> str | None:
        """Why the signing secret is unsafe for a deployment, or None when it is acceptable."""
        if not self.jwt_secret:
            return "JWT_SECRET is not set, so tokens are signed with the built-in development secret"
        if self.jwt_secret in KNOWN_PUBLIC_SECRETS:
            return "JWT_SECRET is an example value published in this repository"
        if len(self.jwt_secret.encode("utf-8")) < MIN_JWT_SECRET_BYTES:
            return f"JWT_SECRET is shorter than {MIN_JWT_SECRET_BYTES} bytes"
        return None

    def warn_insecure(self) -> None:
        """Warn about an unsafe JWT secret; refuse to start in production.

        With a published secret anyone can sign a token for any player id.
        """
        problem = self.jwt_secret_problem()
        if problem is None:
            return
        if self.app_env.lower() == "production":
            raise RuntimeError(f"{problem}. Set a random JWT_SECRET (for example `openssl rand -hex 32`).")
        log.warning("%s - anyone could forge sign-in tokens. Set a random JWT_SECRET "
                    "(openssl rand -hex 32) before deploying VoltQuest.", problem)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Cached settings singleton. Tests call ``get_settings.cache_clear()``."""
    return Settings()
