"""Regional governance rules, scan evidence and conservative repair workflow."""
from alembic import op
import sqlalchemy as sa
revision = 'k76ab0437085'
down_revision = 'j659af326f74'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('regions', sa.Column('governance_revision', sa.Integer(), nullable=False, server_default='0'))
    def create(name, *columns, actor=True, **kwargs):
        common=[sa.Column('id',sa.String(36),primary_key=True),sa.Column('region_id',sa.String(36),sa.ForeignKey('regions.id'),nullable=False)]
        if actor: common.append(sa.Column('actor_id',sa.String(36),sa.ForeignKey('users.id'),nullable=False))
        op.create_table(name,*common,*columns,**kwargs)
        op.create_index('ix_'+name+'_region_id',name,['region_id'])
    def col(name,kind): return sa.Column(name,kind,nullable=False)
    create('governance_rules',col('name',sa.String(120)),col('field_key',sa.String(80)),col('check_type',sa.String(20)),col('severity',sa.String(10)),col('config',sa.JSON()),col('enabled',sa.Boolean()),col('version',sa.Integer()),col('created_at',sa.DateTime()))
    create('governance_runs',col('domain',sa.String(20)),col('wave_id',sa.String(36)),col('revision',sa.Integer()),col('snapshot',sa.JSON()),col('created_at',sa.DateTime()))
    create('governance_issues',col('fingerprint',sa.String(64)),col('rule_id',sa.String(100)),col('entity',sa.String(20)),col('entity_id',sa.String(80)),col('domain',sa.String(20)),col('wave_id',sa.String(36)),col('field_key',sa.String(80)),col('issue_type',sa.String(20)),col('severity',sa.String(10)),col('label',sa.String(240)),col('description',sa.String(300)),col('observed',sa.JSON()),col('status',sa.String(20)),col('version',sa.Integer()),col('first_seen',sa.DateTime()),col('last_seen',sa.DateTime()),sa.UniqueConstraint('region_id','fingerprint',name='uq_governance_issue'),actor=False)
    create('governance_events',col('revision',sa.Integer()),col('action',sa.String(40)),col('target_id',sa.String(36)),col('note',sa.Text()),col('changes',sa.JSON()),col('created_at',sa.DateTime()))
    create('governance_repairs',col('revision',sa.Integer()),col('changes',sa.JSON()),col('status',sa.String(20)),col('created_at',sa.DateTime()))


def downgrade():
    for table in ['governance_repairs','governance_events','governance_issues','governance_runs','governance_rules']: op.drop_table(table)
    op.drop_column('regions','governance_revision')
