from datetime import date,datetime
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import Assessment,ClassRoom,CollectionTask,DynamicAssessment,IndicatorVersion,School,Student,Submission,Task,User,Wave,WaveSchool
from test_api import harness

ROOT='/api/v1/school-overview'

def expand(engine):
    with Session(engine) as db:
        db.add(ClassRoom(id='empty',school_id='s1',code='empty',name='空班',stage='高中',grade='高二'))
        for i in range(4,9):
            db.add(Student(id=f'p{i}',school_id='s1',class_id='c1',student_no=str(i),name=f'同学{i}'));db.flush()
            for wid,score in [('w1',60),('w2',70)]:
                db.add(Assessment(id=f'{wid}-{i}',student_id=f'p{i}',wave_id=wid,score=score,dimensions=[score]*6,subjects=[score]*6))
        db.commit()

def test_school_scope_roles_and_wave_selection(harness):
    engine,login=harness;c=login('school')
    for role in ['bureau','teacher','student']:
        client=login(role)
        for route in ['', '/options', '/work']:
            assert client.get(ROOT+route).status_code==403
    with Session(engine) as db:
        db.add(Wave(id='other',region_id='region',code='other',name='其他学校专属波次',starts_at=datetime(2026,1,1),legacy=False))
        db.flush();db.add(WaveSchool(wave_id='other',school_id='s2'));db.commit()
    opts=c.get(ROOT+'/options').json();assert opts['school']['id']=='s1'
    assert {w['id'] for w in opts['waves']}=={'w1','w2'}
    assert c.get(ROOT+'?waveId=other').status_code==404
    assert c.get(ROOT+'?schoolId=s2').json()['school']['id']=='s1'
    assert c.get(ROOT+'?theme=invalid').status_code==422
    with Session(engine) as db:
        db.get(User,'school').school_id=None;db.commit()
    assert c.get(ROOT).status_code==403

def test_zero_missing_empty_class_pairing_and_filters(harness):
    engine,login=harness;expand(engine);c=login('school')
    with Session(engine) as db:
        row=db.scalar(select(Assessment).where(Assessment.student_id=='p1',Assessment.wave_id=='w2'))
        row.score=0;row.dimensions=[None,0,101,90,90,90];db.commit()
    d=c.get(ROOT).json()
    assert d['summary']['students']==7 and d['summary']['classes']==2
    assert d['summary']['count']==6 and d['summary']['missing']==1
    assert d['summary']['completed']==6 and d['summary']['completionRate']==85.7
    assert d['summary']['average']==58.33 and d['summary']['pairs']==6 and d['summary']['delta']==-5
    assert d['radar'][0]['current']['count']==5 and d['radar'][1]['current']['count']==6
    assert d['radar'][2]['current']['count']==5
    assert [r['wave']['id'] for r in d['trend']]==['w1','w2']
    assert d['risks']['students'][0]['id']=='p2'
    empty=c.get(ROOT+'?grade=高二').json();assert empty['summary']['students']==0 and empty['summary']['classes']==1 and empty['summary']['completionRate'] is None
    assert c.get(ROOT+'?q=%25').json()['summary']['classes']==0
    assert c.get(ROOT+'?q=一班').json()['summary']['students']==7
    assert c.get(ROOT+'?stage=小学').json()['summary']['average'] is None

def test_class_monitoring_scope_filter_and_detail(harness):
    engine,login=harness;expand(engine);c=login('school')
    detail=c.get(ROOT+'?classId=c1').json()
    assert detail['filters']['classId']=='c1'
    assert detail['summary']['classes']==1 and detail['summary']['students']==7
    assert len(detail['heat'])==1 and detail['heat'][0]['id']=='c1'
    assert c.get(ROOT+'?classId=c2').status_code==404
    assert c.get(ROOT+'?classId=missing').status_code==404

def test_dynamic_version_and_inaccessible_history(harness):
    engine,login=harness;expand(engine);c=login('school')
    with Session(engine) as db:
        for vid in ['v1','v2']:
            db.add(IndicatorVersion(id=vid,region_id='region',code=vid,name=vid,revision=1,actor_id='bureau',snapshot={'themes':[{'id':'t1','name':'主题一'}]}))
        db.flush()
        db.add(Wave(id='dynamic',region_id='region',code='dynamic',name='动态',starts_at=datetime(2026,1,1),legacy=False,assessment_mode='indicators',indicator_version_id='v1'));db.flush()
        db.add(WaveSchool(wave_id='dynamic',school_id='s1'))
        for i in range(4,9):
            db.add(DynamicAssessment(student_id=f'p{i}',wave_id='dynamic',indicator_version_id='v1' if i<8 else 'v2',valid=True,raw={},calculated={'score':0,'themes':[{'id':'t1','score':60}]}))
        db.commit()
    d=c.get(ROOT+'?waveId=dynamic&theme=t1').json()
    assert d['summary']['count']==4 and d['summary']['average'] is None
    assert d['summary']['completed']==4 and len(d['trend'])==1 and d['previousWave'] is None
    assert c.get(ROOT+'?waveId=dynamic&theme=dimension-0').status_code==422

def test_work_paging_and_closed_task_wave_guard(harness):
    engine,login=harness;c=login('school')
    with Session(engine) as db:
        for i in range(6):
            db.add(Task(id=f't{i}',region_id='region',school_id='s1',wave_id='w2',kind='report',name=f'采集{i}',note='核对说明',due_date='2020-01-01',owner_id='bureau'));db.flush()
            db.add(Submission(id=f'sub{i}',task_id=f't{i}',class_id='c1',target_key='c1',status='待审核' if i else '已通过'))
        db.add(Task(id='outside',region_id='region',school_id='s2',wave_id='w2',kind='report',name='其他学校',note='',due_date='2020-01-01',owner_id='bureau'));db.commit()
    first=c.get(ROOT+'/work?view=todo&category=需审核&size=2').json();second=c.get(ROOT+'/work?view=todo&category=需审核&size=2&page=2').json()
    assert first['total']==5 and first['counts']['待汇总']==1 and first['counts']['干预支持']==1
    assert not {r['id'] for r in first['items']} & {r['id'] for r in second['items']}
    assert all(r['overdue'] for r in first['items'])
    assert all(r['href']=='#school/collection' for r in first['items'])
    assert c.get(ROOT+'/work?view=activity&category=数据填报').json()['total']==6
    with Session(engine) as db:db.get(Wave,'w2').status='已关闭';db.commit()
    assert c.get(ROOT+'/work?view=todo').json()['total']==1
    assert c.get(ROOT+'/work?size=500').status_code==422

def test_collection_closure_and_no_unauthorized_student(harness):
    engine,login=harness;c=login('school')
    with Session(engine) as db:
        db.add(CollectionTask(id='parent',region_id='region',owner_id='bureau',name='关闭采集',note='',starts_at=date(2025,1,1),ends_at=date(2025,12,1),config={},status='已关闭'));db.flush()
        db.add(Task(id='child',region_id='region',school_id='s1',collection_id='parent',wave_id='w2',kind='report',name='旧子任务',note='',due_date='2020-01-01',owner_id='bureau'));db.flush()
        db.add(Submission(id='sub',task_id='child',class_id='c1',target_key='c1',status='待审核'));db.commit()
    d=c.get(ROOT+'/work?view=todo').json();assert d['counts'].get('需审核',0)==0
    assert all(r['id']!='p3' for r in c.get(ROOT).json()['risks']['students'])
