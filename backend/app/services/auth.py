"""Auth application operations; independent of HTTP transport."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.request_context import client_key
from app.core.security import create_token, decode_token, verify_password
from app.db.models import Player
from app.domain.errors import AuthenticationFailed
from app.schemas.players import Credentials, PlayerOut, TokenOut
from app.services import audit, rate_limits
from app.services.serializers import player_payload


def resolve_player(token: str, db: Session) -> Player:
    """Resolve a valid, unrevoked token to an existing player without HTTP dependencies."""
    decoded = decode_token(token)
    player = db.get(Player, decoded[0]) if decoded else None
    if player is None or decoded[1] != player.token_version:
        raise AuthenticationFailed("Not authenticated")
    return player


def token_for(player: Player) -> str:
    return create_token(player.id, player.token_version)


def login(body: Credentials, db: Session) -> TokenOut:
    """Exchange credentials for a bearer token (401 when they do not match).

    Attempts are limited per username and per client address across all workers, and audited.
    """
    username = body.username.lower()
    rate_limits.LOGIN.spend(db, username)
    rate_limits.LOGIN_CLIENT.spend(db, client_key())
    player = db.scalar(select(Player).where(func.lower(Player.username) == username))
    if player is None or not verify_password(body.password, player.password_hash):
        audit.record(db, "auth.login_failed", actor_id=None, target_type="player", target_id=player.id if player else None)
        db.commit()
        raise AuthenticationFailed("Invalid username or password")
    audit.record(db, "auth.login", actor_id=player.id, target_type="player", target_id=player.id)
    db.commit()
    return TokenOut(token=token_for(player), player=PlayerOut(**player_payload(db, player)))
