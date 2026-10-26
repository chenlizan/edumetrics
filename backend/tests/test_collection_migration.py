"""Exercise the actual migration against an existing pre-collection database."""
import os
from pathlib import Path
import subprocess
import sys
from datetime import datetime
from sqlalchemy import MetaData, create_engine, select


def test_upgrade_preserves_legacy_submissions_and_unknown_roster(tmp_path):
    backend=Path(__file__).resolve().parents[1]
    url='sqlite:///'+str(tmp_path/'migration.db')
    env={**os.environ,'DATABASE_URL':url}
    subprocess.run([sys.executable,'-m','alembic','upgrade','f215cb982b30'],cwd=backend,env=env,check=True,capture_output=True)
    engine=create_engine(url);metadata=MetaData();metadata.reflect(engine);t=metadata.tables
    with engine.begin() as db:
        db.execute(t['regions'].insert().values(id='r',name='区域'))
        db.execute(t['schools'].insert().values(id='s',region_id='r',code='S',name='学校',stage='高中'))
        db.execute(t['classes'].insert().values(id='c',school_id='s',code='C',name='班级',grade='高一',stage='高中'))
        db.execute(t['users'].insert().values(id='u',account='admin',name='管理员',role='bureau',region_id='r',password_hash='test-only',active=True))
        db.execute(t['tasks'].insert().values(id='report',region_id='r',school_id='s',kind='report',name='旧任务',note='旧要求',status='已完成',due_date='2026-11-30',owner_id='u',version=4,created_at=datetime(2026,9,1)))
        db.execute(t['submissions'].insert().values(id='sub',task_id='report',class_id='c',target_key='c',status='已通过',note='旧说明',review_note='旧意见',version=5,updated_at=datetime(2026,9,15)))
        db.execute(t['audit_logs'].insert().values(id='log',actor_id='u',action='task.汇总提交',target_id='report',created_at=datetime(2026,9,15)))
    subprocess.run([sys.executable,'-m','alembic','upgrade','head'],cwd=backend,env=env,check=True,capture_output=True)
    metadata=MetaData();metadata.reflect(engine);t=metadata.tables
    with engine.connect() as db:
        parent=db.execute(select(t['collection_tasks'])).mappings().one()
        assert parent['id']=='report' and parent['legacy'] and parent['status']=='已完成'
        child=db.execute(select(t['tasks'])).mappings().one();assert child['collection_id']=='report' and child['version']==4
        sub=db.execute(select(t['submissions'])).mappings().one()
        assert sub['note']=='旧说明' and sub['review_note']=='旧意见' and sub['version']==5
        assert sub['snapshot']['studentCount'] is None and sub['snapshot']['stage']=='高中'
        assert sub['submitted_at'] is None and sub['reviewed_at'] is None
        assert db.execute(select(t['collection_students'])).first() is None
        assert db.execute(select(t['audit_logs'])).mappings().one()['action']=='task.汇总提交'
    engine.dispose()
