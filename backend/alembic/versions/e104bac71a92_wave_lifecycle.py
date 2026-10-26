"""Wave lifecycle, immutable targets and version events."""
from alembic import op
import sqlalchemy as sa
revision = 'e104bac71a92'
down_revision = 'd93fca12bc44'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('waves') as b:
        b.add_column(sa.Column('ends_at', sa.Date(), nullable=True))
        b.add_column(sa.Column('kind', sa.String(20), nullable=False, server_default='常规监测'))
        b.add_column(sa.Column('stages', sa.JSON(), nullable=True))
        b.add_column(sa.Column('note', sa.Text(), nullable=True))
        b.add_column(sa.Column('owner_id', sa.String(36), nullable=True))
        b.create_foreign_key('fk_wave_owner', 'users', ['owner_id'], ['id'])
        b.add_column(sa.Column('version', sa.Integer(), nullable=False, server_default='1'))
        b.add_column(sa.Column('legacy', sa.Boolean(), nullable=False, server_default=sa.true()))
        b.add_column(sa.Column('published_at', sa.DateTime(), nullable=True))
        b.add_column(sa.Column('closed_at', sa.DateTime(), nullable=True))
        b.add_column(sa.Column('close_reason', sa.Text(), nullable=True))
    op.execute(sa.text("UPDATE waves SET stages='[]', note='', close_reason=''"))
    with op.batch_alter_table('waves') as b:
        b.alter_column('stages', existing_type=sa.JSON(), nullable=False)
        b.alter_column('note', existing_type=sa.Text(), nullable=False)
        b.alter_column('close_reason', existing_type=sa.Text(), nullable=False)
    op.create_table('wave_schools',
        sa.Column('wave_id', sa.String(36), sa.ForeignKey('waves.id'), primary_key=True),
        sa.Column('school_id', sa.String(36), sa.ForeignKey('schools.id'), primary_key=True))
    op.create_table('wave_students',
        sa.Column('wave_id', sa.String(36), sa.ForeignKey('waves.id'), primary_key=True),
        sa.Column('student_id', sa.String(36), sa.ForeignKey('students.id'), primary_key=True),
        sa.Column('school_id', sa.String(36), sa.ForeignKey('schools.id'), nullable=False),
        sa.Column('stage', sa.String(30), nullable=False))
    op.create_index('ix_wave_students_school_id', 'wave_students', ['school_id'])
    op.create_table('wave_events',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('wave_id', sa.String(36), sa.ForeignKey('waves.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('action', sa.String(40), nullable=False),
        sa.Column('changes', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False))
    op.create_index('ix_wave_events_wave_id', 'wave_events', ['wave_id'])


def downgrade():
    for name in ['wave_events', 'wave_students', 'wave_schools']:
        op.drop_table(name)
    with op.batch_alter_table('waves') as b:
        b.drop_constraint('fk_wave_owner', type_='foreignkey')
        for name in ['ends_at','kind','stages','note','owner_id','version','legacy','published_at','closed_at','close_reason']:
            b.drop_column(name)
