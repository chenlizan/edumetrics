"""Daily attendance and classroom performance for teacher class management."""
from alembic import op
import sqlalchemy as sa

revision = 'p11ef4871429'
down_revision = 'o10ef4871429'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'class_daily_batches',
        sa.Column('class_id', sa.String(36), sa.ForeignKey('classes.id'), primary_key=True),
        sa.Column('record_date', sa.Date(), primary_key=True),
        sa.Column('school_id', sa.String(36), sa.ForeignKey('schools.id'), nullable=False),
        sa.Column('request_id', sa.String(36), nullable=False),
        sa.Column('request_hash', sa.String(64), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('roster_token', sa.String(64), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('class_id', 'request_id', name='uq_class_daily_request'),
    )
    op.create_index('ix_class_daily_batches_date', 'class_daily_batches', ['class_id', 'record_date'])
    op.create_table(
        'class_daily_records',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('class_id', sa.String(36), sa.ForeignKey('classes.id'), nullable=False),
        sa.Column('school_id', sa.String(36), sa.ForeignKey('schools.id'), nullable=False),
        sa.Column('student_id', sa.String(36), sa.ForeignKey('students.id'), nullable=False),
        sa.Column('record_date', sa.Date(), nullable=False),
        sa.Column('attendance', sa.String(20), nullable=False, server_default='未记录'),
        sa.Column('performance', sa.Integer(), nullable=True),
        sa.Column('note', sa.String(300), nullable=False, server_default=''),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('class_id', 'student_id', 'record_date', name='uq_class_daily_student_date'),
    )
    op.create_index('ix_class_daily_records_lookup', 'class_daily_records', ['class_id', 'record_date'])


def downgrade():
    op.drop_table('class_daily_records')
    op.drop_index('ix_class_daily_batches_date', table_name='class_daily_batches')
    op.drop_table('class_daily_batches')
