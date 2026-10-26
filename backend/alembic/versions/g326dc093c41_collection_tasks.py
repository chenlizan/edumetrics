"""Multi-school collection tasks and frozen targets."""
from datetime import date
from alembic import op
import sqlalchemy as sa
revision = 'g326dc093c41'
down_revision = 'f215cb982b30'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('collection_tasks',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('region_id', sa.String(36), sa.ForeignKey('regions.id'), nullable=False),
        sa.Column('owner_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('wave_id', sa.String(36), sa.ForeignKey('waves.id')),
        sa.Column('name', sa.String(180), nullable=False), sa.Column('note', sa.Text(), nullable=False),
        sa.Column('starts_at', sa.Date(), nullable=False), sa.Column('ends_at', sa.Date(), nullable=False),
        sa.Column('config', sa.JSON(), nullable=False), sa.Column('status', sa.String(20), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False), sa.Column('legacy', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False), sa.Column('published_at', sa.DateTime()),
        sa.Column('closed_at', sa.DateTime()), sa.Column('close_reason', sa.Text(), nullable=False))
    op.create_index('ix_collection_tasks_region_id', 'collection_tasks', ['region_id'])
    op.create_table('collection_students',
        sa.Column('collection_id', sa.String(36), sa.ForeignKey('collection_tasks.id'), primary_key=True),
        sa.Column('student_id', sa.String(36), sa.ForeignKey('students.id'), primary_key=True),
        sa.Column('school_id', sa.String(36), sa.ForeignKey('schools.id'), nullable=False),
        sa.Column('class_id', sa.String(36), sa.ForeignKey('classes.id'), nullable=False),
        sa.Column('stage', sa.String(30), nullable=False))
    op.create_index('ix_collection_students_school_id', 'collection_students', ['school_id'])
    op.create_index('ix_collection_students_class_id', 'collection_students', ['class_id'])
    op.create_table('collection_events',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('collection_id', sa.String(36), sa.ForeignKey('collection_tasks.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('school_id', sa.String(36), sa.ForeignKey('schools.id')),
        sa.Column('class_id', sa.String(36), sa.ForeignKey('classes.id')),
        sa.Column('action', sa.String(50), nullable=False), sa.Column('changes', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False))
    op.create_index('ix_collection_events_collection_id', 'collection_events', ['collection_id'])
    with op.batch_alter_table('tasks') as b:
        b.add_column(sa.Column('collection_id', sa.String(36)))
        b.add_column(sa.Column('submitted_at', sa.DateTime()))
        b.add_column(sa.Column('summary_note', sa.Text(), nullable=True))
        b.create_foreign_key('fk_task_collection', 'collection_tasks', ['collection_id'], ['id'])
        b.create_index('ix_tasks_collection_id', ['collection_id'])
    op.execute(sa.text("UPDATE tasks SET summary_note=''"))
    with op.batch_alter_table('tasks') as b:
        b.alter_column('summary_note', existing_type=sa.Text(), nullable=False)
    with op.batch_alter_table('submissions') as b:
        b.add_column(sa.Column('snapshot', sa.JSON()))
        b.add_column(sa.Column('submitted_at', sa.DateTime()))
        b.add_column(sa.Column('reviewed_at', sa.DateTime()))
    bind = op.get_bind()
    collections = sa.table('collection_tasks', *[sa.column(c, t) for c,t in [('id',sa.String),('region_id',sa.String),('owner_id',sa.String),('wave_id',sa.String),('name',sa.String),('note',sa.Text),('starts_at',sa.Date),('ends_at',sa.Date),('config',sa.JSON),('status',sa.String),('version',sa.Integer),('legacy',sa.Boolean),('created_at',sa.DateTime),('published_at',sa.DateTime),('close_reason',sa.Text)]])
    for row in bind.execute(sa.text("SELECT * FROM tasks WHERE kind='report'")).mappings().all():
        stages = list(bind.execute(sa.text('SELECT DISTINCT c.stage FROM classes c JOIN submissions s ON s.class_id=c.id WHERE s.task_id=:id'), {'id':row['id']}).scalars())
        created = row['created_at']
        if isinstance(created, str):
            from datetime import datetime
            created = datetime.fromisoformat(created)
        bind.execute(collections.insert().values(id=row['id'],region_id=row['region_id'],owner_id=row['owner_id'],wave_id=row['wave_id'],name=row['name'],note=row['note'],starts_at=created.date(),ends_at=date.fromisoformat(row['due_date']),config={'schoolIds':[row['school_id']],'stages':stages},status='已完成' if row['status']=='已完成' else '已发布',version=1,legacy=True,created_at=created,published_at=None,close_reason=''))
        bind.execute(sa.text('UPDATE tasks SET collection_id=:id WHERE id=:id'), {'id':row['id']})
    snapshots = sa.table('submissions', sa.column('id',sa.String),sa.column('snapshot',sa.JSON))
    for row in bind.execute(sa.text("SELECT s.id,c.name,c.grade,c.stage FROM submissions s JOIN classes c ON c.id=s.class_id JOIN tasks t ON t.id=s.task_id WHERE t.kind='report'")).mappings():
        bind.execute(snapshots.update().where(snapshots.c.id==row['id']).values(snapshot={'name':row['name'],'grade':row['grade'],'stage':row['stage'],'studentCount':None}))


def downgrade():
    with op.batch_alter_table('submissions') as b:
        for c in ('snapshot','submitted_at','reviewed_at'): b.drop_column(c)
    with op.batch_alter_table('tasks') as b:
        b.drop_constraint('fk_task_collection', type_='foreignkey')
        b.drop_index('ix_tasks_collection_id')
        for c in ('collection_id','submitted_at','summary_note'): b.drop_column(c)
    op.drop_table('collection_events')
    op.drop_table('collection_students')
    op.drop_table('collection_tasks')
