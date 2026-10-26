"""Regional school/class plans and append-only manual evaluations."""
from alembic import op
import sqlalchemy as sa
revision = 'i548fe215e63'
down_revision = 'h437ed104d52'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('intervention_groups',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('region_id', sa.String(36), sa.ForeignKey('regions.id'), nullable=False),
        sa.Column('kind', sa.String(10), nullable=False), sa.Column('target_id', sa.String(36), nullable=False),
        sa.Column('status', sa.String(30), nullable=False), sa.Column('owner', sa.String(100), nullable=False),
        sa.Column('due_date', sa.String(10), nullable=False), sa.Column('plan', sa.Text(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False), sa.UniqueConstraint('kind', 'target_id', name='uq_intervention_group_target'))
    op.create_index('ix_intervention_groups_region_id', 'intervention_groups', ['region_id'])
    op.create_table('intervention_group_events',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('group_id', sa.String(36), sa.ForeignKey('intervention_groups.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('action', sa.String(30), nullable=False), sa.Column('note', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False))
    op.create_index('ix_intervention_group_events_group_id', 'intervention_group_events', ['group_id'])
    op.create_table('intervention_evaluations',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('region_id', sa.String(36), sa.ForeignKey('regions.id'), nullable=False),
        sa.Column('kind', sa.String(10), nullable=False), sa.Column('target_id', sa.String(36), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False), sa.Column('outcome', sa.String(30), nullable=False), sa.Column('note', sa.Text(), nullable=False),
        sa.Column('snapshot', sa.JSON(), nullable=False), sa.Column('created_at', sa.DateTime(), nullable=False))
    op.create_index('ix_intervention_evaluations_region_id', 'intervention_evaluations', ['region_id'])
    op.create_index('ix_intervention_evaluation_target', 'intervention_evaluations', ['kind', 'target_id', 'created_at'])


def downgrade():
    op.drop_table('intervention_evaluations')
    op.drop_table('intervention_group_events')
    op.drop_table('intervention_groups')
