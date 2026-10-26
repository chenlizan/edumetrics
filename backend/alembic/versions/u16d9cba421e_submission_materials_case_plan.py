"""Student submission materials and versioned case plan adjustments."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.mysql import MEDIUMBLOB
revision='u16d9cba421e'
down_revision='t15c8bfa310d'
branch_labels=None
depends_on=None


def upgrade():
    op.create_table('submission_attachments',
        sa.Column('id',sa.String(36),primary_key=True),
        sa.Column('submission_id',sa.String(36),sa.ForeignKey('submissions.id',ondelete='CASCADE'),nullable=False),
        sa.Column('uploader_id',sa.String(36),sa.ForeignKey('users.id'),nullable=False),
        sa.Column('request_id',sa.String(36),nullable=False),
        sa.Column('filename',sa.String(160),nullable=False),sa.Column('media_type',sa.String(100),nullable=False),
        sa.Column('size',sa.Integer(),nullable=False),sa.Column('digest',sa.String(64),nullable=False),
        sa.Column('content',sa.LargeBinary().with_variant(MEDIUMBLOB(),'mysql'),nullable=False),
        sa.Column('deleted',sa.Boolean(),nullable=False),sa.Column('retained',sa.Boolean(),nullable=False),
        sa.Column('created_at',sa.DateTime(),nullable=False),
        sa.UniqueConstraint('submission_id','request_id',name='uq_submission_attachment_request'))
    op.create_index('ix_submission_attachments_submission_id','submission_attachments',['submission_id'])
    op.create_table('case_plan_edit_events',
        sa.Column('id',sa.String(36),primary_key=True),
        sa.Column('case_id',sa.String(36),sa.ForeignKey('intervention_cases.id',ondelete='CASCADE'),nullable=False),
        sa.Column('actor_id',sa.String(36),sa.ForeignKey('users.id'),nullable=False),
        sa.Column('actor_name',sa.String(100),nullable=False),sa.Column('request_id',sa.String(36),nullable=False),
        sa.Column('reason',sa.Text(),nullable=False),sa.Column('before',sa.JSON(),nullable=False),sa.Column('after',sa.JSON(),nullable=False),
        sa.Column('version',sa.Integer(),nullable=False),sa.Column('created_at',sa.DateTime(),nullable=False),
        sa.UniqueConstraint('case_id','request_id',name='uq_case_plan_edit_request'),sa.UniqueConstraint('case_id','version',name='uq_case_plan_edit_version'))
    op.create_index('ix_case_plan_edit_events_case_id','case_plan_edit_events',['case_id'])


def downgrade():
    op.drop_table('case_plan_edit_events');op.drop_table('submission_attachments')
