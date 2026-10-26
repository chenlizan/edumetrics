"""Private record attachments stored transactionally with their metadata."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.mysql import MEDIUMBLOB

revision = 'o10ef4871429'
down_revision = 'n09de3760318'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('personal_growth_entries', sa.Column('attachment_count', sa.Integer(), nullable=False, server_default='0'))
    op.create_table('personal_growth_attachments',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('entry_id', sa.String(36), sa.ForeignKey('personal_growth_entries.id'), nullable=False),
        sa.Column('filename', sa.String(160), nullable=False),
        sa.Column('media_type', sa.String(40), nullable=False),
        sa.Column('size', sa.Integer(), nullable=False),
        sa.Column('digest', sa.String(64), nullable=False),
        sa.Column('content', sa.LargeBinary().with_variant(MEDIUMBLOB(), 'mysql'), nullable=False),
        sa.Column('deleted', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False))
    op.create_index('ix_personal_growth_attachments_entry_id', 'personal_growth_attachments', ['entry_id'])


def downgrade():
    op.drop_table('personal_growth_attachments')
    op.drop_column('personal_growth_entries', 'attachment_count')
