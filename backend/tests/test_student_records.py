from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from test_api import harness
from app.models import StudentRecord, StudentRecordEvent, Student, User, TeacherClass, ClassRoom, AuditLog
from app.student_records import today

ROOT = '/api/v1/student-records'


def data(**kwargs):
    return dict(kind='followup', occurredOn=today().isoformat(), body='持续观察与支持', requestId=str(uuid4()), **kwargs)


def add_peer(engine):
    with Session(engine) as db:
        author = db.get(User,'teacher')
        db.add(User(id='peer',account='peer',password_hash=author.password_hash,name='协同教师',role='teacher',region_id='region',school_id='s1'))
        db.flush()
        db.add(TeacherClass(user_id='peer',class_id='c1'))
        db.commit()


def test_lifecycle_versions_and_immutable_audit(harness):
    engine, login = harness
    t, s = login('teacher'), login('school')
    before = t.get('/api/v1/students/p1').json()
    payload=data()
    response=t.post(ROOT+'/students/p1',json=payload)
    assert response.status_code==201,response.text
    r=response.json(); rid=r['id']
    assert r['version']==1 and r['canComplete']
    edit={k:v for k,v in payload.items() if k!='requestId'}
    edit.update(body='修订后的支持方案',expectedVersion=1,reason='补充观察')
    assert t.patch(ROOT+'/'+rid,json=edit).json()['version']==2
    assert t.patch(ROOT+'/'+rid,json=edit).status_code==409
    assert t.post(ROOT+'/'+rid+'/complete',json={'expectedVersion':2,'result':'已达成约定目标'}).json()['version']==3
    assert t.patch(ROOT+'/'+rid,json={**edit,'expectedVersion':3}).status_code==409
    assert t.post(ROOT+'/'+rid+'/complete',json={'expectedVersion':3,'result':'重复'}).status_code==409
    assert s.get(ROOT+'/students/p1/summary').json()['done']==1
    assert t.post(ROOT+'/'+rid+'/withdraw',json={'expectedVersion':3,'reason':'更正后另建记录'}).json()['version']==4
    assert t.post(ROOT+'/'+rid+'/withdraw',json={'expectedVersion':4,'reason':'再次撤回'}).status_code==409
    assert t.get(ROOT+'/students/p1/summary').json()['total']==0
    events=s.get(ROOT+'/'+rid+'/history').json()['items']
    assert [e['version'] for e in events]==[4,3,2,1]
    assert events[-1]['snapshot']['body']==payload['body']
    assert events[1]['snapshot']['result']=='已达成约定目标'
    assert events[0]['reason']=='更正后另建记录'
    assert t.get('/api/v1/students/p1').json()==before
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.target_id==rid))==4
        assert db.scalar(select(func.count()).select_from(StudentRecordEvent))==4


def test_role_owner_redaction_and_csrf(harness):
    engine,login=harness
    add_peer(engine)
    t,s,b,student,peer=[login(a) for a in ('teacher','school','bureau','student','peer')]
    r=t.post(ROOT+'/students/p1',json=data()).json();rid=r['id']
    summary=b.get(ROOT+'/students/p1/summary').json()
    assert set(summary)=={'total','comments','followups','open','done','latestDate'}
    for client in (b,student):
        for path in ('/students/p1','/'+rid,'/'+rid+'/history'):
            assert client.get(ROOT+path).status_code==403
        assert client.post(ROOT+'/students/p1',json=data()).status_code==403
        assert client.post(ROOT+'/'+rid+'/complete',json={'expectedVersion':1,'result':'越权'}).status_code==403
    assert student.get(ROOT+'/students/p1/summary').status_code==403
    assert s.post(ROOT+'/students/p1',json=data()).status_code==403
    assert t.post(ROOT+'/students/p3',json=data()).status_code==404
    assert t.get(ROOT+'/students/p3/summary').status_code==404
    for client in (s,peer):
        assert client.post(ROOT+'/'+rid+'/withdraw',json={'expectedVersion':1,'reason':'越权'}).status_code==403
    assert peer.get(ROOT+'/'+rid).json()['body']==r['body']
    assert peer.get(ROOT+'/'+rid+'/history').status_code==403
    assert not peer.get(ROOT+'/'+rid).json()['canEdit']
    assert t.post(ROOT+'/'+rid+'/withdraw',json={'expectedVersion':1,'reason':'不再适用'},headers={'X-CSRF-Token':'wrong'}).status_code==403
    assert t.post(ROOT+'/'+rid+'/withdraw',json={'expectedVersion':1,'reason':'不再适用'}).status_code==200
    for path in ('/'+rid,'/students/p1'):
        body=peer.get(ROOT+path).json()
        body=body['items'][0] if 'items' in body else body
        assert not {'body','result','withdrawalReason'} & set(body)
    assert s.get(ROOT+'/'+rid).json()['withdrawalReason']=='不再适用'


def test_idempotency_and_pagination(harness):
    engine,login=harness;t=login('teacher')
    payload=data()
    first=t.post(ROOT+'/students/p1',json=payload).json()
    assert t.post(ROOT+'/students/p1',json=payload).json()['id']==first['id']
    assert t.post(ROOT+'/students/p1',json={**payload,'body':'不同内容'}).status_code==409
    assert t.post(ROOT+'/students/p2',json=payload).status_code==409
    for i in range(6):
        assert t.post(ROOT+'/students/p1',json=data()).status_code==201
    p1=t.get(ROOT+'/students/p1?page=1').json();p2=t.get(ROOT+'/students/p1?page=2').json()
    assert p1['total']==7 and len(p1['items'])==5 and len(p2['items'])==2
    assert len({r['id'] for r in p1['items']+p2['items']})==7
    assert t.get(ROOT+'/students/p1/summary').json()['total']==7
    assert t.get(ROOT+'/students/p1?page=0').status_code==422
    rid=first['id']
    for v in range(1,7):
        edit={k:val for k,val in payload.items() if k!='requestId'}
        assert t.patch(ROOT+'/'+rid,json={**edit,'expectedVersion':v,'reason':'补充记录'}).status_code==200
    h1=t.get(ROOT+'/'+rid+'/history').json();h2=t.get(ROOT+'/'+rid+'/history?page=2').json()
    assert [e['version'] for e in h1['items']+h2['items']]==[7,6,5,4,3,2,1]


@pytest.mark.parametrize('patch',[
    {'body':'   '},{'body':'a'*4001},{'occurredOn':(today()+timedelta(days=1)).isoformat()},
    {'dueDate':(today()-timedelta(days=1)).isoformat()},
    {'kind':'comment','dueDate':today().isoformat()},{'kind':'unknown'},
    {'requestId':'invalid'},{'visibility':'student'},
])
def test_invalid_creation(harness,patch):
    _,login=harness;t=login('teacher')
    assert t.post(ROOT+'/students/p1',json={**data(),**patch}).status_code==422
    assert t.get(ROOT+'/students/p1/summary').json()['total']==0


def test_comment_rules_and_overdue(harness):
    _,login=harness;t=login('teacher')
    r=t.post(ROOT+'/students/p1',json={**data(),'kind':'comment','body':'  <script>literal</script>  '}).json()
    assert r['body']=='<script>literal</script>' and not r['canComplete']
    assert t.post(ROOT+'/'+r['id']+'/complete',json={'expectedVersion':1,'result':'不能完成评语'}).status_code==422
    assert t.patch(ROOT+'/'+r['id'],json={'kind':'followup','occurredOn':today().isoformat(),'body':'转类型','expectedVersion':1,'reason':'变更'}).status_code==422
    for endpoint,payload in [('withdraw',{'reason':' '}),('complete',{'result':' '})]:
        assert t.post(ROOT+'/'+r['id']+'/'+endpoint,json={'expectedVersion':1,**payload}).status_code==422
    yesterday=(today()-timedelta(days=1)).isoformat()
    follow=t.post(ROOT+'/students/p1',json={**data(),'occurredOn':yesterday,'dueDate':yesterday}).json()
    assert follow['overdue']


def test_current_assignment_and_cross_school_transfer(harness):
    engine,login=harness;add_peer(engine)
    t,s,peer=login('teacher'),login('school'),login('peer')
    rid=t.post(ROOT+'/students/p1',json=data()).json()['id']
    with Session(engine) as db:
        db.add(ClassRoom(id='c3',school_id='s1',code='C3',name='转入班'))
        db.flush();db.add(TeacherClass(user_id='peer',class_id='c3'))
        db.get(Student,'p1').class_id='c3';db.commit()
    assert t.get(ROOT+'/'+rid).status_code==404
    assert t.post(ROOT+'/'+rid+'/withdraw',json={'expectedVersion':1,'reason':'已不负责'}).status_code==404
    assert peer.get(ROOT+'/'+rid).status_code==200
    with Session(engine) as db:
        db.get(Student,'p1').class_id='c2';db.get(Student,'p1').school_id='s2'
        db.get(User,'peer').school_id='s2';db.add(TeacherClass(user_id='peer',class_id='c2'));db.commit()
    assert s.get(ROOT+'/'+rid).status_code==404
    assert peer.get(ROOT+'/'+rid).status_code==404
    assert peer.get(ROOT+'/students/p1').json()['total']==0
    with Session(engine) as db:
        assert db.get(StudentRecord,rid) is not None
