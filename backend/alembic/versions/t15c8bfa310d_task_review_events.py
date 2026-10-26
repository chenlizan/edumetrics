"""Persist individual growth review snapshots without backfilling old audit logs."""
from alembic import op
import sqlalchemy as sa
revision = 't15c8bfa310d'
down_revision = 's14b7eac209f'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('task_review_events',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('task_id', sa.String(36), sa.ForeignKey('tasks.id', ondelete='CASCADE'), nullable=False),
        sa.Column('submission_id', sa.String(36), sa.ForeignKey('submissions.id', ondelete='CASCADE'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('action', sa.String(30), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('snapshot', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('submission_id', 'version', name='uq_task_review_event_version'))
    op.create_index('ix_task_review_events_task_time', 'task_review_events', ['task_id', 'created_at', 'id'])


def downgrade():
    op.drop_index('ix_task_review_events_task_time', table_name='task_review_events')
    op.drop_table('task_review_events')
