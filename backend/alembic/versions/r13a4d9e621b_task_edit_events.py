"""Track published teacher task edits without rewriting submissions."""
from alembic import op
import sqlalchemy as sa

revision = 'r13a4d9e621b'
down_revision = 'q12f8a31c7e'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('task_edit_events',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('task_id', sa.String(36), sa.ForeignKey('tasks.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('request_id', sa.String(36), nullable=False),
        sa.Column('reason', sa.Text(), nullable=False),
        sa.Column('before', sa.JSON(), nullable=False),
        sa.Column('after', sa.JSON(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('task_id', 'request_id', name='uq_task_edit_request'),
        sa.UniqueConstraint('task_id', 'version', name='uq_task_edit_version'))
    op.create_index('ix_task_edit_events_task_id', 'task_edit_events', ['task_id'])


def downgrade():
    op.drop_index('ix_task_edit_events_task_id', table_name='task_edit_events')
    op.drop_table('task_edit_events')
