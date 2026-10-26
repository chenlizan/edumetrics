"""Internal teacher comments and growth follow-up audit trail."""
from alembic import op
import sqlalchemy as sa

revision = 'l87bc1548196'
down_revision = 'k76ab0437085'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('student_records',
        sa.Column('id', sa.String(36), primary_key=True),
        *[sa.Column(name+'_id', sa.String(36), sa.ForeignKey(table+'.id'), nullable=False) for name, table in [('student','students'),('school','schools'),('region','regions'),('author','users')]],
        sa.Column('request_id', sa.String(36), nullable=False),
        sa.Column('request_hash', sa.String(64), nullable=False),
        sa.Column('kind', sa.String(20), nullable=False),
        sa.Column('occurred_on', sa.Date(), nullable=False),
        sa.Column('due_date', sa.Date(), nullable=True),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('result', sa.Text(), nullable=False),
        sa.Column('state', sa.String(20), nullable=False),
        sa.Column('progress', sa.String(20), nullable=False),
        sa.Column('withdrawal_reason', sa.String(500), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('author_id','request_id',name='uq_record_request'))
    op.create_index('ix_record_student_school_date', 'student_records', ['student_id','school_id','occurred_on','created_at','id'])
    op.create_table('student_record_events',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('record_id', sa.String(36), sa.ForeignKey('student_records.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('action', sa.String(20), nullable=False),
        sa.Column('reason', sa.String(500), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('snapshot', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('record_id','version',name='uq_record_event_version'))


def downgrade():
    op.drop_table('student_record_events')
    op.drop_table('student_records')
