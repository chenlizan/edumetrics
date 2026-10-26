"""Stable intervention event ordering when timestamps share a second."""
from alembic import op
import sqlalchemy as sa
revision = 'j659af326f74'
down_revision = 'i548fe215e63'
branch_labels = None
depends_on = None


def upgrade():
    for table in ['case_events', 'intervention_group_events']:
        op.add_column(table, sa.Column('version', sa.Integer(), nullable=False, server_default='0'))


def downgrade():
    for table in ['intervention_group_events', 'case_events']:
        op.drop_column(table, 'version')
