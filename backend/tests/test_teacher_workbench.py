from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from app.main import app
from app.models import Assessment, ClassRoom, CollectionTask, DynamicAssessment, IndicatorVersion, InterventionCase, Message, Student, Submission, Task, TeacherClass, Thread, User, Wave, WaveSchool, WaveStudent
from test_api import harness
from test_analysis import fill

ROOT='/api/v1/teacher-workbench'


def test_teacher_scope_and_revocation(harness):
    engine,login=harness;fill(engine);c=login('teacher')
    assert TestClient(app).get(ROOT).status_code==401
    for role in ['school','bureau','student']:
        assert login(role).get(ROOT).status_code==403
        assert login(role).get(ROOT+'/options').status_code==403
    with Session(engine) as db:
        db.add(ClassRoom(id='otherclass',school_id='s1',code='OTHER',name='同校未授权班',grade='高一',stage='高中'))
        db.flush();db.add(Student(id='otherp',school_id='s1',class_id='otherclass',student_no='otherp',name='同校未授权学生'))
        db.add(Assessment(id='othera',student_id='otherp',wave_id='w2',score=100,dimensions=[100]*6,subjects=[100]*6));db.commit()
    options=c.get(ROOT+'/options').json()
    assert [v['id'] for v in options['classes']]==['c1']
    d=c.get(ROOT+'?waveId=w2').json()
    assert d['summary']['students']==8 and d['summary']['count']==6 and d['summary']['average']==70
    assert d['summary']['pairs']==6 and d['summary']['delta']==8.33
    assert c.get(ROOT+'?classId=otherclass').status_code==404
    assert c.get(ROOT+'?classId=c2').status_code==404
    assert c.get(ROOT+'?schoolId=s2').json()['school']['id']=='s1'
    with Session(engine) as db:
        db.execute(delete(TeacherClass).where(TeacherClass.user_id=='teacher'));db.commit()
    empty=c.get(ROOT).json();assert empty['summary']['students']==0 and empty['summary']['average'] is None
    assert empty['attention']==empty['cases']==empty['messages']==empty['work']==[]
    assert c.get(ROOT+'?classId=c1').status_code==404 and c.get(ROOT+'?waveId=w2').status_code==404


def test_messages_assigned_teacher_and_current_student_scope(harness):
    engine,login=harness;c=login('teacher')
    with Session(engine) as db:
        db.add(User(id='t2',account='t2',password_hash='unused',name='他师',role='teacher',school_id='s1',region_id='region'))
        db.flush();db.add(Thread(id='thread2',student_id='p2',teacher_id='t2'));db.add(Thread(id='thread3',student_id='p3',teacher_id='teacher'));db.flush()
        for ident,tid in [('own','thread1'),('foreignTeacher','thread2'),('foreignSchool','thread3')]:
            db.add(Message(id=ident,thread_id=tid,sender_id='student',recipient_id='teacher',body=ident))
        db.commit()
    d=c.get(ROOT).json();assert d['summary']['unread']==1 and [m['id'] for m in d['messages']]==['own']
    c.get(ROOT)
    with Session(engine) as db:
        assert db.get(Message,'own').read_at is None
        db.get(Student,'p1').school_id='s2';db.get(Student,'p1').class_id='c2';db.commit()
    assert c.get(ROOT).json()['messages']==[]


def test_actionable_work_states_and_dates(harness):
    engine,login=harness;c=login('teacher');today=datetime.now(ZoneInfo('Asia/Shanghai')).date();due=today.isoformat()
    with Session(engine) as db:
        db.add(CollectionTask(id='closed-parent',region_id='region',owner_id='bureau',name='终止采集',note='',starts_at=today,ends_at=today,config={},status='已关闭'))
        db.flush()
        for ident,kind,status in [('r','report','已发布'),('g','growth','已发布'),('w','work','待开始'),('finished','work','已完成'),('closed','report','已发布'),('no-review','growth','已发布')]:
            db.add(Task(id=ident,region_id='region',school_id='s1',class_id='c1',kind=kind,name=ident,owner_id='teacher',due_date=due,status=status,collection_id='closed-parent' if ident=='closed' else None))
        db.flush()
        for ident,tid,status,pid in [('r1','r','待提交',None),('r2','r','待审核','p1'),('g1','g','待审核','p1'),('g2','g','已通过','p2'),('cl','closed','待提交',None)]:
            db.add(Submission(id=ident,task_id=tid,class_id='c1',student_id=pid,target_key=ident,status=status))
        db.get(InterventionCase,'case1').due_date=(today-timedelta(days=1)).isoformat();db.commit()
    d=c.get(ROOT).json();items={x['id']:x for x in d['work']}
    assert set(items)=={'submission:r1','task:g','task:w','case:case1'}
    assert d['summary']['todayTodos']==3 and d['summary']['todos']==4 and items['case:case1']['overdue']
    assert '1份待审核' in items['task:g']['title']
    with Session(engine) as db:
        db.get(InterventionCase,'case1').status='待复核';db.get(Task,'w').wave_id='w2';db.get(Wave,'w2').status='已关闭';db.commit()
    assert {x['id'] for x in c.get(ROOT).json()['work']}=={'submission:r1','task:g'}
    assert c.get(ROOT+'?waveId=w2').status_code==404


def test_zero_missing_small_sample_and_dynamic_versions(harness):
    engine,login=harness;fill(engine);c=login('teacher')
    with Session(engine) as db:
        for a in db.scalars(select(Assessment).where(Assessment.wave_id=='w2',Assessment.student_id.like('s1-%'))):a.score=0
        db.commit()
    assert c.get(ROOT).json()['summary']['average']==0
    with Session(engine) as db:
        for vid in ['v1','v2']:db.add(IndicatorVersion(id=vid,region_id='region',code=vid,name=vid,revision=1,snapshot={'themes':[{'id':'t','name':'素养'}]},actor_id='bureau'))
        db.flush()
        for i,version in [(1,'v1'),(2,'v2'),(3,'v2')]:
            wid=f'd{i}';db.add(Wave(id=wid,region_id='region',code=wid,name=wid,starts_at=datetime(2026,i,1),assessment_mode='indicators',indicator_version_id=version,legacy=False));db.flush();db.add(WaveSchool(wave_id=wid,school_id='s1'))
            for k in range(6):
                db.add(WaveStudent(wave_id=wid,student_id=f's1-{k}',school_id='s1',stage='高中'))
                if i!=2:db.add(DynamicAssessment(wave_id=wid,student_id=f's1-{k}',indicator_version_id=version,raw={},calculated={'score':0,'themes':[{'id':'t','score':50}]},valid=k<4))
        db.commit()
    d=c.get(ROOT+'?waveId=d3').json()
    assert d['previousWave']['id']=='d2' and len(d['trend'])==2
    assert d['summary']['count']==4 and d['summary']['average'] is None and d['summary']['delta'] is None
    assert c.get(ROOT+'?waveId=d2').json()['previousWave'] is None
