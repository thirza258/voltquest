"""Baseline: the schema VoltQuest created with ``create_all`` before migrations existed.

Every table and index is created only when it is missing, so this revision upgrades an empty
database and adopts an existing ``create_all`` database (keeping its rows) in the same way.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-07
"""
from alembic import op
import sqlalchemy as sa

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None


def _existing_tables() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _table(name, *elements):
    if name not in _existing_tables():
        op.create_table(name, *elements)


def _index(name, table, columns, unique=False):
    if name not in {index["name"] for index in sa.inspect(op.get_bind()).get_indexes(table)}:
        op.create_index(name, table, columns, unique=unique)


def upgrade() -> None:
    _table('players',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('display_name', sa.String(length=48), nullable=False),
    sa.Column('username', sa.String(length=24), nullable=True),
    sa.Column('password_hash', sa.String(length=200), nullable=True),
    sa.Column('xp', sa.Integer(), nullable=False),
    sa.Column('settings', sa.JSON(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('username')
    )
    _table('agent_access',
    sa.Column('player_id', sa.String(length=36), nullable=False),
    sa.Column('token_hash', sa.String(length=64), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('context', sa.JSON(), nullable=True),
    sa.Column('context_updated_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['player_id'], ['players.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('player_id'),
    sa.UniqueConstraint('token_hash')
    )
    _table('course_certificates',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('player_id', sa.String(length=36), nullable=False),
    sa.Column('course_id', sa.String(length=80), nullable=False),
    sa.Column('course_version', sa.Integer(), nullable=False),
    sa.Column('course_title', sa.String(length=240), nullable=False),
    sa.Column('course_path', sa.String(length=160), nullable=False),
    sa.Column('learner_name', sa.String(length=80), nullable=False),
    sa.Column('percent', sa.Integer(), nullable=False),
    sa.Column('issued_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('verification_url', sa.String(length=300), nullable=False),
    sa.Column('pdf_sha256', sa.String(length=64), nullable=False),
    sa.Column('pdf', sa.LargeBinary(), nullable=False),
    sa.ForeignKeyConstraint(['player_id'], ['players.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('player_id', 'course_id', 'course_version', name='uq_certificate_player_course_version')
    )
    _index('ix_course_certificates_player_id', 'course_certificates', ['player_id'], unique=False)

    _table('discussion_threads',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('author_id', sa.String(length=36), nullable=False),
    sa.Column('category', sa.String(length=24), nullable=False),
    sa.Column('title', sa.String(length=120), nullable=False),
    sa.Column('body', sa.Text(), nullable=False),
    sa.Column('board', sa.String(length=16), nullable=True),
    sa.Column('project_slug', sa.String(length=16), nullable=True),
    sa.Column('views', sa.Integer(), nullable=False),
    sa.Column('reply_count', sa.Integer(), nullable=False),
    sa.Column('is_solved', sa.Boolean(), nullable=False),
    sa.Column('is_deleted', sa.Boolean(), nullable=False),
    sa.Column('edited_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('last_activity_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['author_id'], ['players.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    _index('ix_discussion_threads_author_id', 'discussion_threads', ['author_id'], unique=False)
    _index('ix_discussion_threads_category', 'discussion_threads', ['category'], unique=False)
    _index('ix_discussion_threads_last_activity_at', 'discussion_threads', ['last_activity_at'], unique=False)
    _index('ix_discussion_threads_project_slug', 'discussion_threads', ['project_slug'], unique=False)

    _table('progress',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('player_id', sa.String(length=36), nullable=False),
    sa.Column('level_id', sa.String(length=48), nullable=False),
    sa.Column('stars', sa.Integer(), nullable=False),
    sa.Column('xp_earned', sa.Integer(), nullable=False),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('hint_tier_max', sa.Integer(), nullable=False),
    sa.Column('best_code_lines', sa.Integer(), nullable=True),
    sa.Column('solution', sa.JSON(), nullable=True),
    sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['player_id'], ['players.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('player_id', 'level_id', name='uq_progress_player_level')
    )
    _table('projects',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('owner_id', sa.String(length=36), nullable=False),
    sa.Column('name', sa.String(length=80), nullable=False),
    sa.Column('description', sa.Text(), nullable=False),
    sa.Column('board', sa.String(length=16), nullable=False),
    sa.Column('board_mode', sa.String(length=8), nullable=False),
    sa.Column('circuit', sa.JSON(), nullable=False),
    sa.Column('code', sa.Text(), nullable=False),
    sa.Column('blockly_xml', sa.Text(), nullable=True),
    sa.Column('editor_mode', sa.String(length=8), nullable=False),
    sa.Column('thumbnail', sa.Text(), nullable=True),
    sa.Column('is_public', sa.Boolean(), nullable=False),
    sa.Column('share_slug', sa.String(length=16), nullable=True),
    sa.Column('forked_from', sa.String(length=16), nullable=True),
    sa.Column('views', sa.Integer(), nullable=False),
    sa.Column('forks', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['owner_id'], ['players.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('share_slug')
    )
    _table('discussion_posts',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('thread_id', sa.String(length=36), nullable=False),
    sa.Column('author_id', sa.String(length=36), nullable=False),
    sa.Column('body', sa.Text(), nullable=False),
    sa.Column('is_answer', sa.Boolean(), nullable=False),
    sa.Column('is_deleted', sa.Boolean(), nullable=False),
    sa.Column('edited_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['author_id'], ['players.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['thread_id'], ['discussion_threads.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    _index('ix_discussion_posts_author_id', 'discussion_posts', ['author_id'], unique=False)
    _index('ix_discussion_posts_thread_id', 'discussion_posts', ['thread_id'], unique=False)


def downgrade() -> None:
    for name in ("discussion_posts", "discussion_threads", "projects", "progress", "course_certificates", "agent_access", "players"):
        op.drop_table(name)
