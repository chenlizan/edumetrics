import csv
import io
from datetime import datetime
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import Assessment, AuditLog, CaseEvent, ClassRoom, DynamicAssessment, IndicatorVersion, InterventionCase, Student, User, Wave, WaveSchool
from test_api import harness
from test_analysis import fill

ROOT='/api/v1/school-intervention'


def test_scope_roles_filters_pagination_and_no_wave_leak(harness):
    engine,login=harness;c=login('school')
    with Session(engine) as db:
        db.add(InterventionCase(id='foreign',student_id='p3',kind='外校专属主题'))
        db.add(Wave(id='foreign',region_id='region',code='foreign',name='外校专属波次',starts_at=datetime(2030,1,1),legacy=False));db.flush();db.add(WaveSchool(wave_id='foreign',school_id='s2'));db.commit()
    for role in ['bureau','teacher','student']:
        denied=login(role)
        for path in ['', '/options','/cases/case1','/export.csv','/export.html']:
            assert denied.get(ROOT+path).status_code==403
        assert denied.post(ROOT+'/cases/case1/transition',json={'action':'记录行动','note':'测试','expectedVersion':1}).status_code==403
    data=c.get(ROOT).json();assert data['total']==1 and data['summary']['students']==1
    assert c.get(ROOT+'?page=2&size=1').json()['items']==[]
    opts=c.get(ROOT+'/options').json();assert opts['school']['id']=='s1' and '外校专属主题' not in opts['topics']
    assert 'foreign' not in {w['id'] for w in opts['waves']}
    for path in ['/cases/foreign','?classId=c2','/cases/case1?waveId=foreign','/export.csv?selected=foreign']:
        assert c.get(ROOT+path).status_code==404
    assert c.get(ROOT+'?schoolId=s2').json()['items'][0]['id']=='case1'
    assert c.get(ROOT+'?q=1002').json()['total']==1
    assert c.get(ROOT+'?q=%25').json()['total']==0
    assert c.get(ROOT+'?stage=小学').json()['summary']['closedRate'] is None
    with Session(engine) as db:db.get(User,'school').school_id=None;db.commit()
    assert c.get(ROOT).status_code==403


def test_shared_workflow_roles_conflicts_events_and_audit(harness):
    engine,login=harness;s=login('school');t=login('teacher')
    def school(action,version,note='复核依据'):
        return s.post(ROOT+'/cases/case1/transition',json={'action':action,'expectedVersion':version,'note':note})
    assert school('制定方案',1).status_code==403
    assert school('开始跟踪',1).status_code==403
    assert school('提交复核',1).status_code==403
    for action,version,extra in [('制定方案',1,dict(owner='教师',plan='每周支持',dueDate='2026-12-01')),('开始跟踪',2,{}),('提交复核',3,{})]:
        r=t.post('/api/v1/cases/case1/transition',json=dict(action=action,expectedVersion=version,note='教师记录',**extra));assert r.status_code==200,r.text
    assert school('退回跟踪',4).json()['status']=='跟踪中'
    assert school('复核通过',4).status_code==409
    assert school('结案',5).status_code==409
    assert t.post('/api/v1/cases/case1/transition',json={'action':'提交复核','expectedVersion':5,'note':'补充证据'}).status_code==200
    assert school('记录行动',6,'   ').status_code==409
    assert school('记录行动',6).json()['version']==7
    assert school('复核通过',7).json()['status']=='待结案'
    assert school('结案',8).json()['status']=='已结案'
    assert school('记录行动',9).status_code==409
    detail=s.get(ROOT+'/cases/case1').json()
    assert detail['case']['version']==9 and len(detail['events'])==8
    assert [e['version'] for e in detail['events']]==list(range(2,10))
    assert t.get('/api/v1/cases/case1').json()['status']=='已结案'
    assert s.get(ROOT).json()['summary']['closedRate']==100
    assert s.post(ROOT+'/cases/case1/transition',headers={'X-CSRF-Token':'bad'},json={'action':'记录行动','note':'x','expectedVersion':9}).status_code==403
    with Session(engine) as db:
        assert db.scalar(select(AuditLog.id).where(AuditLog.action=='school.intervention.结案'))


def test_zero_missing_school_cohort_and_accessible_history(harness):
    engine,login=harness;fill(engine);c=login('school')
    with Session(engine) as db:
        db.add(InterventionCase(id='zero',student_id='s1-0'));db.commit()
    d=c.get(ROOT+'/cases/zero?waveId=w2').json()
    assert d['comparison']['metrics'][0]['current']==0
    assert d['comparison']['metrics'][1]['current'] is None
    assert d['comparison']['trend'][-1]['school']=={'score':70,'count':6}
    assert 'region' not in d['comparison']['trend'][-1]
    assert d['comparison']['previousWave']['id']=='w1'
    with Session(engine) as db:
        db.add(Wave(id='empty',region_id='region',code='empty',name='空波次',starts_at=datetime(2025,10,1),legacy=False));db.flush();db.add(WaveSchool(wave_id='empty',school_id='s1'));db.commit()
    assert c.get(ROOT+'/cases/zero?waveId=w2').json()['comparison']['metrics'][0]['before'] is None
    assert c.get(ROOT+'/cases/zero?waveId=w2').json()['comparison']['previousWave']['id']=='empty'
    with Session(engine) as db:
        for a in db.scalars(select(Assessment).where(Assessment.wave_id=='w2',Assessment.student_id.in_(['s1-3','s1-4','s1-5']))):a.score=None
        for w in db.scalars(select(Wave)):w.status='草稿'
        db.commit()
    empty=c.get(ROOT+'/cases/zero').json();assert empty['comparison']['trend']==[] and empty['comparison']['wave'] is None


def test_dynamic_versions_and_safe_exports(harness):
    engine,login=harness;c=login('school')
    with Session(engine) as db:
        for vid in ['v1','v2']:db.add(IndicatorVersion(id=vid,region_id='region',code=vid,name=vid,revision=1,actor_id='bureau',snapshot={'themes':[{'id':'t','name':'能力'}]}))
        db.flush()
        for i,vid in [(1,'v1'),(2,'v2')]:
            wid='d'+str(i);db.add(Wave(id=wid,region_id='region',code=wid,name=wid,starts_at=datetime(2026,i,1),assessment_mode='indicators',indicator_version_id=vid,legacy=False));db.flush();db.add(WaveSchool(wave_id=wid,school_id='s1'))
            db.add(DynamicAssessment(wave_id=wid,student_id='p2',indicator_version_id=vid,valid=True,raw={},calculated={'score':0,'themes':[{'id':'t','score':60}]}))
        db.get(Student,'p2').name='=FORMULA<script>';db.commit()
    d=c.get(ROOT+'/cases/case1?waveId=d2').json()['comparison']
    assert d['previousWave'] is None and d['metrics'][0]['current']==60
    assert d['trend'][-1]['school']['score'] is None
    with Session(engine) as db:
        db.get(DynamicAssessment,('d2','p2')).valid=False;db.commit()
    assert c.get(ROOT+'/cases/case1?waveId=d2').json()['comparison']['metrics'][0]['current'] is None
    rows=list(csv.reader(io.StringIO(c.get(ROOT+'/export.csv?selected=case1').text.lstrip('\ufeff'))))
    assert len(rows)==2 and rows[1][0].startswith("'=FORMULA")
    exported=c.get(ROOT+'/export.html');assert exported.status_code==200 and '<script>' not in exported.text and '&lt;script&gt;' in exported.text
    assert c.get(ROOT+'/export.csv?q=missing&selected=case1').status_code==404


def test_references_use_actual_student_class_not_all_school_classes(harness):
    engine,login=harness;fill(engine);c=login('school')
    with Session(engine) as db:
        db.add(ClassRoom(id='junior',school_id='s1',code='junior',name='初中班',stage='初中',grade='七年级'));db.flush()
        db.get(Student,'s1-0').class_id='junior';db.add(InterventionCase(id='junior-case',student_id='s1-0'));db.commit()
    point=c.get(ROOT+'/cases/junior-case?waveId=w2').json()['comparison']['trend'][-1]
    assert point['school']=={'score':None,'count':1}
    assert point['peers']=={'score':None,'count':1}
    b=login('bureau')
    regional=b.get('/api/v1/intervention/targets/student/s1-0?waveId=w2').json()['comparison']['trend'][-1]
    assert regional['region']=={'score':None,'count':1}
