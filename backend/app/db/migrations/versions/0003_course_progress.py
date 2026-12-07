"""Server-side course progress and server-graded exam attempts (PRD VQ-005).

Revision ID: 0003_course_progress
Revises: 0002_security_foundation
Create Date: 2026-12-07
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_course_progress"
down_revision = "0002_security_foundation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "course_progress",
        sa.Column("player_id", sa.String(length=36), nullable=False),
        sa.Column("course_id", sa.String(length=80), nullable=False),
        sa.Column("course_version", sa.Integer(), nullable=False),
        sa.Column("read_lessons", sa.JSON(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("best_percent", sa.Integer(), nullable=True),
        sa.Column("last_percent", sa.Integer(), nullable=True),
        sa.Column("imported_attempts", sa.Integer(), nullable=False),
        sa.Column("imported_best_percent", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["player_id"], ["players.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("player_id", "course_id", name="pk_course_progress"),
    )
    op.create_table(
        "course_exam_attempts",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("player_id", sa.String(length=36), nullable=False),
        sa.Column("course_id", sa.String(length=80), nullable=False),
        sa.Column("course_version", sa.Integer(), nullable=False),
        sa.Column("percent", sa.Integer(), nullable=False),
        sa.Column("passed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["player_id"], ["players.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_course_exam_attempts_player_course", "course_exam_attempts", ["player_id", "course_id"])


def downgrade() -> None:
    op.drop_index("ix_course_exam_attempts_player_course", table_name="course_exam_attempts")
    op.drop_table("course_exam_attempts")
    op.drop_table("course_progress")
