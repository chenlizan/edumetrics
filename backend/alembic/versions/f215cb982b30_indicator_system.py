"""Regional indicator catalogue, immutable versions and dynamic assessments."""
from alembic import op
import sqlalchemy as sa
revision = 'f215cb982b30'
down_revision = 'e104bac71a92'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('regions') as b:
        b.add_column(sa.Column('indicator_revision', sa.Integer(), nullable=False, server_default='1'))
    op.create_table('indicator_configs',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('region_id', sa.String(36), sa.ForeignKey('regions.id'), nullable=False),
        sa.Column('entity', sa.String(20), nullable=False),
        sa.Column('code', sa.String(50), nullable=False),
        sa.Column('name', sa.String(120), nullable=False),
        sa.Column('status', sa.String(20), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('payload', sa.JSON(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('region_id', 'entity', 'code'))
    op.create_index('ix_indicator_configs_region_id', 'indicator_configs', ['region_id'])
    op.create_table('indicator_versions',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('region_id', sa.String(36), sa.ForeignKey('regions.id'), nullable=False),
        sa.Column('code', sa.String(50), nullable=False),
        sa.Column('name', sa.String(120), nullable=False),
        sa.Column('revision', sa.Integer(), nullable=False),
        sa.Column('snapshot', sa.JSON(), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('note', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('region_id', 'code'), sa.UniqueConstraint('region_id', 'name'))
    op.create_index('ix_indicator_versions_region_id', 'indicator_versions', ['region_id'])
    with op.batch_alter_table('waves') as b:
        b.add_column(sa.Column('assessment_mode', sa.String(20), nullable=False, server_default='fixed'))
        b.add_column(sa.Column('indicator_version_id', sa.String(36), nullable=True))
        b.create_foreign_key('fk_wave_indicator_version', 'indicator_versions', ['indicator_version_id'], ['id'])
    op.create_table('dynamic_assessments',
        sa.Column('wave_id', sa.String(36), sa.ForeignKey('waves.id'), primary_key=True),
        sa.Column('student_id', sa.String(36), sa.ForeignKey('students.id'), primary_key=True),
        sa.Column('indicator_version_id', sa.String(36), sa.ForeignKey('indicator_versions.id'), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('raw', sa.JSON(), nullable=False),
        sa.Column('calculated', sa.JSON(), nullable=False),
        sa.Column('valid', sa.Boolean(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False))
    with op.batch_alter_table('import_batches') as b:
        b.add_column(sa.Column('context', sa.JSON(), nullable=True))
    op.execute(sa.text("UPDATE import_batches SET context='{}'"))
    with op.batch_alter_table('import_batches') as b:
        b.alter_column('context', existing_type=sa.JSON(), nullable=False)


def downgrade():
    with op.batch_alter_table('import_batches') as b: b.drop_column('context')
    op.drop_table('dynamic_assessments')
    with op.batch_alter_table('waves') as b:
        b.drop_constraint('fk_wave_indicator_version', type_='foreignkey')
        b.drop_column('indicator_version_id')
        b.drop_column('assessment_mode')
    op.drop_table('indicator_versions')
    op.drop_table('indicator_configs')
    with op.batch_alter_table('regions') as b: b.drop_column('indicator_revision')
