"""Persist idempotent atomic growth review batches."""
from alembic import op
import sqlalchemy as sa
revision = 's14b7eac209f'
down_revision = 'r13a4d9e621b'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('task_review_batches',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('task_id', sa.String(36), sa.ForeignKey('tasks.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('request_id', sa.String(36), nullable=False),
        sa.Column('payload', sa.JSON(), nullable=False),
        sa.Column('result', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('task_id', 'request_id', name='uq_task_review_request'))
    op.create_index('ix_task_review_batches_task_id', 'task_review_batches', ['task_id'])


def downgrade():
    op.drop_index('ix_task_review_batches_task_id', table_name='task_review_batches')
    op.drop_table('task_review_batches')
