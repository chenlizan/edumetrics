"""Current class profile, learning groups and seating with immutable events."""
from alembic import op
import sqlalchemy as sa

revision = 'm98cd2659207'
down_revision = 'l87bc1548196'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('class_management',
        sa.Column('class_id', sa.String(36), sa.ForeignKey('classes.id'), primary_key=True),
        sa.Column('school_id', sa.String(36), sa.ForeignKey('schools.id'), nullable=False),
        sa.Column('profile', sa.JSON(), nullable=False),
        sa.Column('groups', sa.JSON(), nullable=False),
        sa.Column('seats', sa.JSON(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False))
    op.create_table('class_management_events',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('class_id', sa.String(36), sa.ForeignKey('classes.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('request_id', sa.String(36), nullable=False),
        sa.Column('request_hash', sa.String(64), nullable=False),
        sa.Column('action', sa.String(20), nullable=False),
        sa.Column('reason', sa.String(300), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('snapshot', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('class_id','version',name='uq_class_management_version'),
        sa.UniqueConstraint('class_id','request_id',name='uq_class_management_request'))


def downgrade():
    op.drop_table('class_management_events')
    op.drop_table('class_management')
