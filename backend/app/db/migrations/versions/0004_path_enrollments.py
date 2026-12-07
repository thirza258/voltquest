"""Learning-path enrollments (PRD VQ-003, VQ-006).

Revision ID: 0004_path_enrollments
Revises: 0003_course_progress
Create Date: 2026-12-07
"""
from alembic import op
import sqlalchemy as sa

revision = "0004_path_enrollments"
down_revision = "0003_course_progress"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "path_enrollments",
        sa.Column("player_id", sa.String(length=36), nullable=False),
        sa.Column("path_id", sa.String(length=80), nullable=False),
        sa.Column("path_version", sa.Integer(), nullable=False),
        sa.Column("enrolled_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["player_id"], ["players.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("player_id", "path_id", name="pk_path_enrollments"),
    )


def downgrade() -> None:
    op.drop_table("path_enrollments")
