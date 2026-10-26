import csv
import io
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session
from fastapi.testclient import TestClient

from test_api import harness
from app.main import app
from app.models import ClassManagement, ClassManagementEvent, ClassRoom, Student, TeacherClass, User
from app.student_records import today

ROOT='/api/v1/class-management'


def saved(client,action,content,state=None,class_id='c1',**extra):
    state=state or client.get(ROOT+'/'+class_id).json()
    return client.put(ROOT+'/'+class_id+'/'+action,json={action:content,'expectedVersion':state['version'],'rosterToken':state['rosterToken'],'reason':'日常教学安排','requestId':str(uuid4()),**extra})


def test_profile_groups_seats_filter_export_and_audit(harness):
    engine,login=harness;t=login('teacher')
    initial=t.get(ROOT+'/c1').json()
    assert initial['version']==0 and initial['seats']['rows']==0 and initial['groups']==[]
    profile={'foundedOn':'2020-09-01','motto':'  一起成长  ','description':'<b>纯文本</b>'}
    r=saved(t,'profile',profile);assert r.status_code==200,r.text
    assert r.json()['profile']['motto']=='一起成长' and r.json()['version']==1
    gid=str(uuid4())
    groups=[dict(id=gid,name='探索组',studentIds=['p1'])]
    assert saved(t,'groups',groups).json()['version']==2
    seats=dict(rows=2,columns=3,assignments=[dict(studentId='p1',row=2,column=2)])
    state=saved(t,'seats',seats).json()
    assert state['version']==3 and state['profile']['motto']=='一起成长' and state['groups']==groups
    roster=t.get('/api/v1/teacher-classes/students?classId=c1&groupId='+gid).json()
    assert roster['total']==1 and roster['items'][0]['id']=='p1' and roster['items'][0]['seatNo']==5
    assert roster['items'][0]['groupName']=='探索组'
    assert t.get('/api/v1/teacher-classes/students?classId=c1&groupId=ungrouped').json()['items'][0]['id']=='p2'
    assert t.get('/api/v1/teacher-classes?classId=c1&groupId='+gid).json()['summary']['students']==2
    detail=t.get('/api/v1/teacher-classes/students/p1?classId=c1').json()
    assert detail['seatLabel']=='2排2座'
    rows=list(csv.reader(io.StringIO(t.get('/api/v1/teacher-classes/export.csv?classId=c1&groupId='+gid).text.lstrip('\ufeff'))))
    assert len(rows)==2 and rows[1][-3:]==['探索组','5','2排2座']
    history=t.get(ROOT+'/c1/events').json()
    assert history['total']==3 and [e['version'] for e in history['items']]==[3,2,1]
    assert all('snapshot' not in e for e in history['items'])
    with Session(engine) as db:
        event=db.scalar(select(ClassManagementEvent).where(ClassManagementEvent.class_id=='c1',ClassManagementEvent.version==1))
        assert event.snapshot['groups']==[]
    assert saved(t,'groups',[]).json()['groups']==[]
    assert t.get('/api/v1/teacher-classes/students?classId=c1&groupId=ungrouped').json()['total']==2
    assert saved(t,'profile',{'foundedOn':None,'motto':'','description':''}).json()['profile']['motto']==''


def test_role_scope_revocation_csrf(harness):
    engine,login=harness;t=login('teacher')
    assert TestClient(app).get(ROOT+'/c1').status_code==401
    valid=t.get(ROOT+'/c1').json()
    for role in ('bureau','school','student'):
        c=login(role)
        assert c.get(ROOT+'/c1').status_code==403
        assert c.get(ROOT+'/c1/events').status_code==403
        assert saved(c,'profile',{},valid).status_code==403
    assert t.get(ROOT+'/c2').status_code==404
    assert saved(t,'profile',{},valid,class_id='c2').status_code==404
    bad=dict(profile={},expectedVersion=0,rosterToken=valid['rosterToken'],reason='说明',requestId=str(uuid4()))
    assert t.put(ROOT+'/c1/profile',json=bad,headers={'X-CSRF-Token':'bad'}).status_code==403
    with Session(engine) as db:
        db.execute(delete(TeacherClass).where(TeacherClass.user_id=='teacher'));db.commit()
    assert t.get(ROOT+'/c1').status_code==404
    assert t.get(ROOT+'/c1/events').status_code==404
    assert saved(t,'profile',{},valid).status_code==404


def test_version_idempotency_and_collaborating_teacher(harness):
    engine,login=harness;t=login('teacher')
    state=t.get(ROOT+'/c1').json();request=str(uuid4())
    assert saved(t,'profile',{'motto':'初始'},state,requestId=request).status_code==200
    assert saved(t,'profile',{'motto':'初始'},state,requestId=request).json()['version']==1
    assert saved(t,'profile',{'motto':'不同内容'},state,requestId=request).status_code==409
    assert saved(t,'profile',{},state).status_code==409
    with Session(engine) as db:
        owner=db.get(User,'teacher')
        db.add(User(id='peer',account='peer',password_hash=owner.password_hash,name='协同教师',role='teacher',school_id='s1',region_id='region'));db.flush();db.add(TeacherClass(user_id='peer',class_id='c1'));db.commit()
    peer=login('peer')
    assert saved(peer,'profile',{'motto':'共同维护'}).json()['version']==2
    assert t.get(ROOT+'/c1').json()['profile']['motto']=='共同维护'
    assert t.get(ROOT+'/c1/events').json()['items'][0]['actor']=='协同教师'


@pytest.mark.parametrize('groups',[
    [{'id':str(uuid4()),'name':' ','studentIds':[]}],
    [{'id':str(uuid4()),'name':'A','studentIds':['p1','p1']}],
    [{'id':str(uuid4()),'name':'A','studentIds':['p1']},{'id':str(uuid4()),'name':'B','studentIds':['p1']}],
    [{'id':str(uuid4()),'name':'A','studentIds':[]},{'id':str(uuid4()),'name':' a ','studentIds':[]}],
    [{'id':str(uuid4()),'name':'A','studentIds':['p3']}],
    [{'id':str(uuid4()),'name':str(i),'studentIds':[]} for i in range(21)],
])
def test_invalid_groups(harness,groups):
    _,login=harness;t=login('teacher')
    assert saved(t,'groups',groups).status_code==422
    assert t.get(ROOT+'/c1').json()['version']==0


@pytest.mark.parametrize('seats',[
    dict(rows=1,columns=2,assignments=[dict(studentId='p1',row=1,column=1),dict(studentId='p2',row=1,column=1)]),
    dict(rows=1,columns=2,assignments=[dict(studentId='p1',row=1,column=1),dict(studentId='p1',row=1,column=2)]),
    dict(rows=1,columns=2,assignments=[dict(studentId='p1',row=2,column=1)]),
    dict(rows=1,columns=2,assignments=[dict(studentId='p3',row=1,column=1)]),
    dict(rows=0,columns=1,assignments=[]),dict(rows=1,columns=13,assignments=[]),
    dict(rows=1.5,columns=1,assignments=[]),
])
def test_invalid_seats(harness,seats):
    _,login=harness;t=login('teacher')
    assert saved(t,'seats',seats).status_code==422
    assert t.get(ROOT+'/c1/events').json()['total']==0


def test_dates_limits_and_history_pages(harness):
    _,login=harness;t=login('teacher')
    for content in [{'foundedOn':(today()+timedelta(days=1)).isoformat()},{'motto':'字'*101},{'description':'字'*1001},{'name':'不改班级名'}]:
        assert saved(t,'profile',content).status_code==422
    assert saved(t,'profile',{},reason=' ').status_code==422
    for i in range(12):assert saved(t,'profile',{'motto':str(i)}).status_code==200
    assert [e['version'] for e in t.get(ROOT+'/c1/events').json()['items']]==list(range(12,2,-1))
    assert [e['version'] for e in t.get(ROOT+'/c1/events?page=2').json()['items']]==[2,1]


def test_roster_change_and_departed_students(harness):
    engine,login=harness;t=login('teacher')
    gid=str(uuid4());saved(t,'groups',[dict(id=gid,name='一组',studentIds=['p1'])])
    saved(t,'seats',dict(rows=1,columns=2,assignments=[dict(studentId='p1',row=1,column=1)]))
    stale=t.get(ROOT+'/c1').json()
    with Session(engine) as db:
        db.get(Student,'p1').class_id='c2';db.get(Student,'p1').school_id='s2'
        db.add(Student(id='new',student_no='1003',name='新同学',school_id='s1',class_id='c1'));db.commit()
    current=t.get(ROOT+'/c1').json()
    assert current['groups'][0]['studentIds']==[] and current['seats']['assignments']==[]
    assert current['rosterToken']!=stale['rosterToken']
    assert saved(t,'profile',{},stale).status_code==409
    assert saved(t,'profile',{},current).status_code==200
    with Session(engine) as db:
        config=db.get(ClassManagement,'c1')
        assert config.groups[0]['studentIds']==[] and config.seats['assignments']==[]
        assert db.scalar(select(func.count()).select_from(ClassManagementEvent))==3
