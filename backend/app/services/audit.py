"""Audit records for sensitive actions (PRD §3.5, §12).

``record`` adds an ``AuditEvent`` to the caller's session, so it commits or rolls back together with
the action it describes. Details hold identifiers and outcomes only: never passwords, tokens,
message bodies or exam answers.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.request_context import current_request_id
from app.db.models import AuditEvent

#: Every action name in use; tests check that recorded actions come from this list.
ACTIONS = frozenset({
    "auth.login", "auth.login_failed", "player.created", "player.claimed", "player.renamed", "player.signed_out_everywhere",
    "certificate.issued", "certificate.revoked", "certificate.reinstated",
    "project.published", "project.unpublished", "project.deleted",
    "community.thread_deleted", "community.reply_deleted", "community.answer_marked",
    "mcp.token_created", "mcp.token_revoked",
    "role.granted", "role.revoked",
    "progress.imported", "path.enrolled", "path.left",
    "classroom.created", "classroom.member_added", "classroom.member_removed", "classroom.invite_created",
    "assignment.created", "assignment.updated", "submission.graded", "submission.grade_changed",
    "moderation.report_resolved", "moderation.content_hidden", "moderation.content_restored", "moderation.user_blocked",
    "assessment.attempted",
})


def record(db: Session, action: str, *, actor_id: str | None, target_type: str, target_id: str | None = None,
           detail: dict | None = None) -> AuditEvent:
    if action not in ACTIONS:
        raise ValueError(f"Unknown audit action {action!r}")
    event = AuditEvent(actor_id=actor_id, action=action, target_type=target_type, target_id=target_id,
                       detail=detail or {}, request_id=current_request_id())
    db.add(event)
    return event


def events(db: Session, *, target_type: str | None = None, target_id: str | None = None, actor_id: str | None = None,
           action: str | None = None, limit: int = 100) -> list[AuditEvent]:
    query = select(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(min(max(limit, 1), 500))
    if target_type:
        query = query.where(AuditEvent.target_type == target_type)
    if target_id:
        query = query.where(AuditEvent.target_id == target_id)
    if actor_id:
        query = query.where(AuditEvent.actor_id == actor_id)
    if action:
        query = query.where(AuditEvent.action == action)
    return list(db.scalars(query))
