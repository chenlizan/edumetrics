from uuid import uuid4
from datetime import date, timedelta
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.main import app
from app.models import PersonalGrowthEntry, Student, User
from test_api import harness

ROOT='/api/v1/student-portal/entries'

def payload(**changes):
    return dict(id=str(uuid4()),kind='reflection',title='我的成长',occurredOn='2025-01-01',category='其他',body='我的私人感悟',**changes)


def test_private_roles_owner_student_binding_and_csrf(harness):
    engine,login=harness
    student=login('student'); data=payload()
    assert TestClient(app).get(ROOT).status_code==401
    assert student.post(ROOT,json=data,headers={'X-CSRF-Token':'bad'}).status_code==403
    created=student.post(ROOT,json=data);assert created.status_code==201,created.text
    ident=created.json()['id']
    for role in ['teacher','school','bureau']:
        c=login(role)
        assert c.get(ROOT).status_code==403
        assert c.get(ROOT+'/'+ident).status_code==403
        assert c.post(ROOT,json=payload()).status_code==403
        assert c.patch(ROOT+'/'+ident,json={k:v for k,v in data.items() if k!='id'}|{'expectedVersion':1}).status_code==403
        assert c.delete(ROOT+'/'+ident+'?expectedVersion=1').status_code==403
    # Same account rebound to another valid student must not retain access.
    with Session(engine) as db:
        db.get(User,'student').student_id='p2';db.commit()
    assert student.get(ROOT).json()['total']==0
    assert student.get(ROOT+'/'+ident).status_code==404
    assert student.delete(ROOT+'/'+ident+'?expectedVersion=1').status_code==404
    assert student.post(ROOT,json=data).status_code==404
    with Session(engine) as db:
        db.get(User,'student').student_id='p1'
        db.get(Student,'p1').school_id='s2';db.get(Student,'p1').class_id='c2';db.commit()
    assert student.get(ROOT).status_code==404
    assert student.get(ROOT+'/'+ident).status_code==404
    assert student.post(ROOT,json=payload()).status_code==404


def test_lifecycle_idempotency_version_and_no_writeback(harness):
    engine,login=harness;student=login('student');data=payload()
    before=student.get('/api/v1/student-portal/overview').json()
    first=student.post(ROOT,json=data).json()
    assert student.post(ROOT,json=data).json()==first
    assert student.post(ROOT,json=data|{'body':'different'}).status_code==409
    edit={k:v for k,v in data.items() if k!='id'}|{'kind':'activity','title':'志愿活动','expectedVersion':1}
    changed=student.patch(ROOT+'/'+first['id'],json=edit)
    assert changed.status_code==200,changed.text
    assert changed.json()['version']==2
    assert student.patch(ROOT+'/'+first['id'],json=edit).status_code==409
    assert student.get(ROOT+'?kind=reflection').json()['total']==0
    assert student.get(ROOT+'?kind=activity').json()['total']==1
    assert student.get(ROOT).json()['counts']=={'activity':1}
    assert student.get('/api/v1/student-portal/overview').json()==before
    assert student.delete(ROOT+'/'+first['id']+'?expectedVersion=1').status_code==409
    assert student.delete(ROOT+'/'+first['id']+'?expectedVersion=2').status_code==200
    assert student.delete(ROOT+'/'+first['id']+'?expectedVersion=2').status_code==200
    assert student.get(ROOT).json()['total']==0
    assert student.get(ROOT+'/'+first['id']).status_code==404
    assert student.post(ROOT,json=data).status_code==409
    assert student.patch(ROOT+'/'+first['id'],json=edit|{'expectedVersion':3}).status_code==404
    with Session(engine) as db:
        tombstone=db.get(PersonalGrowthEntry,first['id'])
        assert tombstone.body=='' and tombstone.title=='' and tombstone.version==3


def test_validation_paging_literal_search_and_plain_text(harness):
    _,login=harness;student=login('student')
    for change in [dict(title=' '),dict(body=' '),dict(title='x'*101),dict(body='x'*4001),dict(kind='reviewed'),dict(category='认证'),dict(occurredOn='2025-02-30'),dict(occurredOn='20250101'),dict(occurredOn=(date.today()+timedelta(days=2)).isoformat()),dict(studentId='p2')]:
        response=student.post(ROOT,json=payload()|change)
        assert response.status_code==422,response.text
    for i in range(10):
        assert student.post(ROOT,json=payload()|dict(title='成长%_'+str(i),occurredOn=f'2025-01-{i+1:02}',body='<script>window.leak=1</script>')).status_code==201
    pages=[student.get(ROOT,params={'page':p,'size':3}).json() for p in range(1,5)]
    assert [len(p['items']) for p in pages]==[3,3,3,1]
    assert len({e['id'] for p in pages for e in p['items']})==10
    assert pages[0]['items'][0]['occurredOn']=='2025-01-10'
    assert pages[0]['items'][0]['body']=='<script>window.leak=1</script>'
    assert student.get(ROOT,params={'q':'%_'}).json()['total']==10
    assert student.get(ROOT,params={'q':'%x'}).json()['total']==0
    for query in ['kind=invalid','size=101','page=0']:
        assert student.get(ROOT+'?'+query).status_code==422


def test_owner_must_match_even_if_student_binding_same(harness):
    engine,login=harness;student=login('student')
    data=payload();student.post(ROOT,json=data)
    with Session(engine) as db:
        db.get(PersonalGrowthEntry,data['id']).owner_id='teacher';db.commit()
    assert student.get(ROOT).json()['total']==0
    assert student.get(ROOT+'/'+data['id']).status_code==404
    assert student.post(ROOT,json=data).status_code==404
