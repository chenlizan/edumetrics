from datetime import date

import pytest
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import Session, sessionmaker

from app.db import Base
from app import models as m, seed_demo
from app.curate_demo import read_rows, plan_cleanup, delete_planned, plan_manifest
from app.demo_scenario import seed_scenario


@pytest.fixture
def demo_db(monkeypatch):
    engine=create_engine('sqlite://')
    Base.metadata.create_all(engine)
    monkeypatch.setattr(seed_demo,'SessionLocal',sessionmaker(bind=engine))
    monkeypatch.setattr(seed_demo.settings,'demo_seed',True)
    seed_demo.main()
    with Session(engine) as db:
        yield db
    engine.dispose()


def test_cleanup_preserves_unknown_business_data_and_uses_fk_closure(demo_db):
    db=demo_db
    db.add(m.School(id='fixture-school',region_id='westlake',code='E2EC123-S001',name='分页学校'))
    db.add(m.School(id='real-school',region_id='westlake',code='NORMAL',name='新建学校'))
    db.flush()
    db.add(m.ClassRoom(id='fixture-class',school_id='fixture-school',code='C',name='一班'))
    db.flush()
    db.add(m.Student(id='fixture-student',school_id='fixture-school',class_id='fixture-class',student_no='S1',name='保留原文的测试学生'))
    db.flush()
    data=read_rows(db);plan=plan_cleanup(data)
    assert ('real-school',) not in plan['schools']
    assert ('fixture-student',) in plan['students']
    assert ('u-bureau',) not in plan['users']
    assert ('student-6-0',) not in plan['students']
    assert len(plan_manifest(data,plan)['fingerprint'])==64
    delete_planned(db,plan)
    assert db.get(m.School,'real-school') is not None
    assert db.get(m.School,'fixture-school') is None
    assert db.get(m.Student,'fixture-student') is None


def test_scenario_referential_temporal_and_numeric_consistency(demo_db):
    db=demo_db
    delete_planned(db,plan_cleanup(read_rows(db)))
    result=seed_scenario(db)
    assert result['students']==96
    count=lambda cls: db.scalar(select(func.count()).select_from(cls))
    assert (count(m.School),count(m.ClassRoom),count(m.Student),count(m.User))==(2,4,96,6)
    assert (count(m.Assessment),count(m.WaveStudent),count(m.AnalysisReport))==(188,192,3)
    # Check every declared foreign key independently of database enforcement.
    for table in Base.metadata.sorted_tables:
        for fk in table.foreign_keys:
            value=table.c[fk.parent.name]
            bad=db.scalar(select(func.count()).select_from(table).where(value.is_not(None),~value.in_(select(fk.column))))
            assert bad==0,(table.name,value.name)
    for s in db.scalars(select(m.Student)):
        assert db.get(m.ClassRoom,s.class_id).school_id==s.school_id
    for report in db.scalars(select(m.AnalysisReport)):
        expected=96 if report.actor_id=='u-bureau' else 48
        assert report.snapshot['summary']['students']==expected
        assert report.snapshot['summary']['count']==expected-(4 if expected==96 else 2)
    rows=db.scalars(select(m.Assessment)).all()
    assert all(abs(r.score-round(sum(r.dimensions)/6,1))<0.0001 for r in rows)
    assert all(0<=v<=100 for r in rows for v in [r.score,*r.dimensions,*r.subjects])
    assert all(len(set(r.dimensions))>1 for r in rows)
    assert len({r.score for r in rows})>50
    for s in db.scalars(select(m.Submission)):
        task=db.get(m.Task,s.task_id)
        assert s.submitted_at is None or s.submitted_at>=task.created_at
        assert s.reviewed_at is None or s.submitted_at<=s.reviewed_at
        if s.status in ('已通过','已退回'):assert s.reviewed_at and s.review_note
        if s.status in ('待开始','待提交','进行中'):assert s.reviewed_at is None
    daily=list(db.scalars(select(m.ClassDailyRecord)))
    assert len(daily)==768
    assert all(r.record_date<=date(2026,10,28) for r in daily)
    assert all(r.performance is None for r in daily if r.attendance=='请假')
    assert any(r.attendance=='迟到' for r in daily)
    assert any(r.performance is None and r.attendance=='出勤' for r in daily)
    assert not any(plan_cleanup(read_rows(db)).values())
    with pytest.raises(ValueError,match='already exists'):seed_scenario(db)


def test_region_and_class_aggregates_reconcile(demo_db):
    db=demo_db;delete_planned(db,plan_cleanup(read_rows(db)));seed_scenario(db)
    from app.bureau_dashboard import aggregate, Filters
    from app.school_analysis import aggregate as school_aggregate, Filters as SchoolFilters
    from app.class_daily import state
    region=aggregate(db,db.get(m.User,'u-bureau'),Filters())
    school=school_aggregate(db,db.get(m.User,'u-school'),SchoolFilters())
    assert region['wave']['id']=='demo-2026-october'
    assert (region['summary']['students'],region['summary']['completed'])==(96,92)
    assert sum(r['students'] for r in region['schools'])==96
    assert sum(r['students'] for r in school['classes'])==48
    assert sum(r['count'] for r in school['classes'])==46
    from app.waves import events
    history=events('demo-2026-october',page=1,size=20,user=db.get(m.User,'u-school'),db=db)
    assert len(history['items'])==1
    for cid in ('class-6','demo-class-7'):
        day=state(db,db.get(m.User,'u-teacher'),db.get(m.ClassRoom,cid),date(2026,10,28))
        assert day['summary']['total']==24
        assert day['summary']['recorded']==24
        assert len(day['items'])==24
