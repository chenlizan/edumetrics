"""Immutable regional analysis report snapshots."""
from alembic import op
import sqlalchemy as sa
revision = 'h437ed104d52'
down_revision = 'g326dc093c41'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('analysis_reports',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('region_id', sa.String(36), sa.ForeignKey('regions.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('scope_key', sa.String(64), nullable=False),
        sa.Column('title', sa.String(240), nullable=False),
        sa.Column('snapshot', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False))
    op.create_index('ix_analysis_reports_region_id', 'analysis_reports', ['region_id'])
    op.create_index('ix_analysis_reports_scope_key', 'analysis_reports', ['scope_key'])


def downgrade():
    op.drop_table('analysis_reports')
