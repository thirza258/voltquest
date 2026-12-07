"""Security foundation (PRD §3.5, §8.1, §12): shared rate limits, audit records, token revocation,
JWT secret checks, request ids and generic 500 responses."""

from __future__ import annotations

import io
import json
import logging

import pytest

from app.core.config import KNOWN_PUBLIC_SECRETS, Settings
from app.core.logging import JsonFormatter, RequestIdFilter
from app.core.security import create_token, decode_token
from app.db.models import AuditEvent, Player
from app.db.session import session_scope
from app.domain.errors import TooManyRequests
from app.services import audit, rate_limits

CREDENTIALS = {"username": "rate_user", "password": "a-local-test-password"}


def _claimed(client, guest):
    headers, _ = guest
    assert client.post("/api/players/claim", json=CREDENTIALS, headers=headers).status_code == 200
    return headers


def _audit_actions(**filters):
    with session_scope() as db:
        return [event.action for event in audit.events(db, **filters)]


# ---- shared rate limits ---------------------------------------------------------------------


def test_budgets_are_shared_between_sessions_like_separate_workers(database_schema):
    budget = rate_limits.SharedBudget("unit", per_subject=3, overall=5, window_seconds=60)
    for _ in range(3):
        with session_scope() as db:  # a new session per hit, as separate API workers would use
            budget.spend(db, "alice")
    with session_scope() as db, pytest.raises(TooManyRequests):
        budget.spend(db, "alice")
    with session_scope() as db:
        budget.spend(db, "bob")  # 5 hits overall so far, including the refused one
    with session_scope() as db, pytest.raises(TooManyRequests):
        budget.spend(db, "carol")  # the overall budget is exhausted for everyone


def test_budget_windows_roll_over(database_schema, frozen_rate_windows):
    budget = rate_limits.SharedBudget("unit", per_subject=1, overall=10, window_seconds=60)
    with session_scope() as db:
        budget.spend(db, "alice")
        with pytest.raises(TooManyRequests):
            budget.spend(db, "alice")
    frozen_rate_windows[0] += 60
    with session_scope() as db:
        budget.spend(db, "alice")


def test_login_attempts_are_limited_per_username(client, guest):
    _claimed(client, guest)
    wrong = {**CREDENTIALS, "password": "not-the-password"}
    for _ in range(rate_limits.LOGIN.per_subject):
        assert client.post("/api/auth/login", json=wrong).status_code == 401
    blocked = client.post("/api/auth/login", json=CREDENTIALS)
    assert blocked.status_code == 429 and blocked.json()["detail"] == "login_rate_limited"
    # Usernames are case-insensitive, so changing case does not reset the budget.
    upper = {**CREDENTIALS, "username": CREDENTIALS["username"].upper()}
    assert client.post("/api/auth/login", json=upper).status_code in (422, 429)


def test_guest_creation_is_limited_per_client_address(client, monkeypatch):
    monkeypatch.setattr(rate_limits.GUEST_CREATION, "per_subject", 2)
    assert client.post("/api/players/guest").status_code == 201
    assert client.post("/api/players/guest").status_code == 201
    blocked = client.post("/api/players/guest")
    assert blocked.status_code == 429 and blocked.json()["detail"] == "guest_rate_limited"


def test_certificate_attempts_are_limited_per_player(client, guest, monkeypatch):
    monkeypatch.setattr(rate_limits.CERTIFICATES, "per_subject", 2)
    headers, _ = guest
    body = {"course_id": "missing-course", "course_version": 1, "learner_name": "Rate Tester",
            "answers": {f"q{index}": "a" for index in range(5)}, "share_consent": True}
    for _ in range(2):
        assert client.post("/api/certificates", json=body, headers=headers).status_code == 404
    blocked = client.post("/api/certificates", json=body, headers=headers)
    assert blocked.status_code == 429 and blocked.json()["detail"] == "certificate_rate_limited"


def test_proxy_addresses_are_used_only_when_trusted(client, monkeypatch):
    from app.core import request_context
    from app.main import RequestContextMiddleware

    seen = []
    monkeypatch.setattr(rate_limits.GUEST_CREATION, "spend", lambda _db, subject: seen.append(subject))

    def guest_from(trusted, headers):
        app = client.app
        for middleware in app.user_middleware:
            if middleware.cls is RequestContextMiddleware:
                middleware.kwargs["trust_proxy_headers"] = trusted
        app.middleware_stack = None  # rebuild with the changed option
        assert client.post("/api/players/guest", headers=headers).status_code == 201

    forged = {"X-Forwarded-For": "203.0.113.9, 198.51.100.7"}
    guest_from(False, forged)
    guest_from(True, forged)
    guest_from(True, {"X-Real-IP": "192.0.2.44", **forged})

    def key(ip):
        token = request_context.client_ip_var.set(ip)
        try:
            return request_context.client_key()
        finally:
            request_context.client_ip_var.reset(token)

    # Untrusted: the socket address. Trusted: X-Real-IP, else the last X-Forwarded-For hop.
    assert seen == [key("testclient"), key("198.51.100.7"), key("192.0.2.44")]


# ---- audit records --------------------------------------------------------------------------


def test_sensitive_actions_are_audited_without_secrets(client, guest):
    headers = _claimed(client, guest)
    player_id = guest[1]["id"]
    assert client.post("/api/auth/login", json={**CREDENTIALS, "password": "wrong-password"}).status_code == 401
    assert client.post("/api/auth/login", json=CREDENTIALS).status_code == 200
    project = client.post("/api/projects", json={"name": "Audit me", "board": "uno", "board_mode": "half",
                                                 "circuit": {}, "code": ""}, headers=headers).json()
    assert client.post(f"/api/projects/{project['id']}/publish", json={"publish": True}, headers=headers).status_code == 200
    assert client.delete(f"/api/projects/{project['id']}", headers=headers).status_code == 204
    assert client.post("/api/assistant/mcp/token", headers=headers).status_code == 200
    assert client.delete("/api/assistant/mcp/access", headers=headers).status_code == 204

    actions = _audit_actions()
    for expected in ["player.claimed", "auth.login_failed", "auth.login", "project.published", "project.deleted",
                     "mcp.token_created", "mcp.token_revoked"]:
        assert expected in actions, expected
    assert set(actions) <= audit.ACTIONS
    with session_scope() as db:
        events = list(db.query(AuditEvent))
        assert all(event.request_id for event in events)
        failed = next(event for event in events if event.action == "auth.login_failed")
        assert failed.actor_id is None and failed.target_id == player_id
        stored = json.dumps([event.detail for event in events])
    assert CREDENTIALS["password"] not in stored and "wrong-password" not in stored and "vq_mcp_" not in stored


def test_unknown_audit_actions_are_rejected(db_session):
    with pytest.raises(ValueError):
        audit.record(db_session, "made.up", actor_id=None, target_type="player")


def test_audit_events_outlive_their_actor(db_session):
    player = Player(display_name="Short-lived", xp=0, settings={})
    db_session.add(player)
    db_session.commit()
    audit.record(db_session, "player.renamed", actor_id=player.id, target_type="player", target_id=player.id)
    db_session.commit()
    db_session.delete(player)
    db_session.commit()
    event = db_session.query(AuditEvent).one()
    assert event.actor_id is None and event.target_id == player.id


# ---- token revocation -----------------------------------------------------------------------


def test_sign_out_everywhere_revokes_earlier_tokens(client, guest):
    headers, player = guest
    second_device = {"Authorization": headers["Authorization"]}
    renewed = client.post("/api/players/me/sign-out-everywhere", headers=headers)
    assert renewed.status_code == 200 and renewed.json()["player"]["id"] == player["id"]
    assert client.get("/api/players/me", headers=second_device).status_code == 401
    fresh = {"Authorization": f"Bearer {renewed.json()['token']}"}
    assert client.get("/api/players/me", headers=fresh).status_code == 200
    assert "player.signed_out_everywhere" in _audit_actions(target_id=player["id"])


def test_tokens_without_a_version_still_work_until_revoked(client, guest):
    import jwt

    from app.core.config import get_settings

    _, player = guest
    current = jwt.decode(create_token(player["id"]), get_settings().jwt_secret_effective, algorithms=["HS256"])
    legacy = jwt.encode({key: value for key, value in current.items() if key != "ver"},
                        get_settings().jwt_secret_effective, algorithm="HS256")
    assert decode_token(legacy) == (player["id"], 0)
    assert client.get("/api/players/me", headers={"Authorization": f"Bearer {legacy}"}).status_code == 200


# ---- JWT secret checks ----------------------------------------------------------------------


@pytest.mark.parametrize("secret", ["", *sorted(KNOWN_PUBLIC_SECRETS), "short-but-random-1234"])
def test_unsafe_jwt_secrets_are_flagged(secret):
    assert Settings(jwt_secret=secret, _env_file=None).jwt_secret_problem()


def test_production_refuses_unsafe_secret_and_development_warns(caplog):
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        Settings(jwt_secret="dev-secret-change-me", app_env="production", _env_file=None).warn_insecure()
    with caplog.at_level(logging.WARNING):
        Settings(jwt_secret="dev-secret-change-me", app_env="development", _env_file=None).warn_insecure()
    assert "forge" in caplog.text
    safe = Settings(jwt_secret="0123456789abcdef" * 4, app_env="production", _env_file=None)
    assert safe.jwt_secret_problem() is None
    safe.warn_insecure()


# ---- request ids, logs and errors -----------------------------------------------------------


def test_every_response_carries_a_request_id(client):
    generated = client.get("/api/health")
    assert len(generated.headers["x-request-id"]) == 16
    kept = client.get("/api/health", headers={"X-Request-ID": "trace-1234abcd"})
    assert kept.headers["x-request-id"] == "trace-1234abcd"
    replaced = client.get("/api/health", headers={"X-Request-ID": "bad id\twith spaces"})
    assert replaced.headers["x-request-id"] != "bad id\twith spaces"


def test_unexpected_errors_return_a_generic_500_with_the_request_id(client):
    def explode():
        raise RuntimeError("database password is hunter2")

    client.app.add_api_route("/api/_test_explode", explode)
    # The middleware answers the error itself, so the test client sees a response, not an exception.
    response = client.get("/api/_test_explode", headers={"X-Request-ID": "trace-explode-1"})
    assert response.status_code == 500
    assert response.json() == {"detail": "internal_error", "request_id": "trace-explode-1"}
    assert response.headers["x-request-id"] == "trace-explode-1"
    assert "hunter2" not in response.text


def test_json_logs_carry_the_request_id():
    from app.core import request_context

    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.addFilter(RequestIdFilter())
    handler.setFormatter(JsonFormatter())
    logger = logging.getLogger("voltquest.test-json")
    logger.addHandler(handler)
    token = request_context.request_id_var.set("trace-json-1")
    try:
        logger.warning("hello %s", "world", extra={"path": "/api/x"})
    finally:
        request_context.request_id_var.reset(token)
        logger.removeHandler(handler)
    entry = json.loads(stream.getvalue())
    assert entry["message"] == "hello world" and entry["request_id"] == "trace-json-1" and entry["path"] == "/api/x"
