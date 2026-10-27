from sqlalchemy import select
from sqlalchemy.orm import Session
from fastapi import HTTPException
from fastapi.testclient import TestClient
from datetime import timedelta
from app.main import app
import pytest
from test_api import harness
from app.models import AuditLog, Captcha, ClassRoom, Region, School, SessionToken, User, utcnow
from app.security import hasher, new_id, token_hash
from app.accounts import AccountStatus, change_status


def create(client, account="new-account", role="teacher", **bindings):
    body={"account":account,"password":"SecretPass123!","name":"新账号","role":role}
    if role != "bureau": body["schoolId"]="s1"
    if role == "teacher": body["classIds"]=["c1"]
    if role == "student": body["studentId"]="p2"
    body.update(bindings)
    return client.post('/api/v1/users',json=body)


def password_login(engine, account, password):
    with Session(engine) as db:
        ident=new_id()
        db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)))
        db.commit()
    client=TestClient(app)
    response=client.post('/api/v1/auth/login',json={'account':account,'password':password,'challengeId':ident,'code':'ABCDE'})
    return response


def test_counts_filters_pagination_and_scope(harness):
    engine, login=harness
    bureau,school,teacher,student=[login(r) for r in ("bureau","school","teacher","student")]
    for client in (teacher,student):
        for path in ('users','settings/summary','audit-logs'):
            assert client.get('/api/v1/'+path).status_code==403
    summary=bureau.get('/api/v1/settings/summary').json()
    assert (summary['total'],summary['active'],summary['inactive'],summary['schools'])==(4,4,0,2)
    assert school.get('/api/v1/settings/summary').json()['total']==2
    first=bureau.get('/api/v1/users?size=1').json()
    second=bureau.get('/api/v1/users?size=1&page=2').json()
    assert first['total']==4 and first['items'][0]['id']!=second['items'][0]['id']
    item=bureau.get('/api/v1/users?role=teacher&schoolId=s1&active=true&q=teacher').json()['items'][0]
    assert item['version']==1 and item['classes']==[{'id':'c1','name':'一班'}]
    assert 'password_hash' not in item and 'password' not in item
    assert school.get('/api/v1/users?role=bureau').json()['total']==0
    assert school.get('/api/v1/users?schoolId=s2').json()['total']==0
    assert bureau.get('/api/v1/users?q=%25').json()['total']==0


def test_school_catalog_full_scope_and_role_isolation(harness):
    engine, login = harness
    with Session(engine) as db:
        db.get(School, 's1').stage = '小学/初中'
        db.get(School, 's2').stage = '初中'
        db.add(Region(id='catalog-outside', name='外部区'))
        db.flush()
        db.add(School(id='catalog-outside-school', region_id='catalog-outside', code='CAT-OUT', name='外部学校', stage='大学'))
        db.add_all([School(id=f'catalog-{i}', region_id='region', code=f'CAT-{i}', name=f'高中{i}', stage='高中') for i in range(205)])
        db.commit()
    bureau, school = login('bureau'), login('school')
    result = bureau.get('/api/v1/settings/school-catalog')
    assert result.status_code == 200, result.text
    data = result.json()
    assert data['totalSchools'] == 207
    assert data['regions'] == [{'id': 'region', 'name': '测试区', 'schools': 207, 'students': 3}]
    assert {row['name']: (row['schools'], row['students']) for row in data['stages']} == {
        '小学/初中': (1, 2), '初中': (1, 1), '高中': (205, 0)}
    assert data['schoolTypes'] == {'available': True, 'options': ['公办', '民办', '其他'], 'unclassified': 207,
                                   'items': [{'name': '', 'schools': 207, 'students': 3}]}
    assert bureau.get('/api/v1/schools?size=1').json()['total'] == data['totalSchools']
    own = school.get('/api/v1/settings/school-catalog').json()
    assert own['totalSchools'] == 1
    assert own['regions'][0]['students'] == 2
    assert own['stages'] == [{'name': '小学/初中', 'schools': 1, 'students': 2}]
    for role in ('teacher', 'student'):
        assert login(role).get('/api/v1/settings/school-catalog').status_code == 403
    assert TestClient(app).get('/api/v1/settings/school-catalog').status_code == 401


def test_school_catalog_stage_drilldown_matches_group_and_preserves_legacy_filter(harness):
    engine, login = harness
    with Session(engine) as db:
        db.get(School, 's1').stage = '初中'
        db.get(School, 's2').stage = '初中/高中'
        db.add(School(id='catalog-spaced', region_id='region', code='CAT-SPACED', name='空格学校', stage=' 初中 '))
        db.commit()
    bureau = login('bureau')
    data = bureau.get('/api/v1/settings/school-catalog').json()
    stage = next(row for row in data['stages'] if row['name'] == '初中')
    exact = bureau.get('/api/v1/schools', params={'stage': '初中', 'stageMatch': 'exact'}).json()
    assert exact['total'] == stage['schools'] == 2
    assert {row['id'] for row in exact['items']} == {'s1', 'catalog-spaced'}
    assert sum(row['students'] for row in exact['items']) == stage['students'] == 2
    assert bureau.get('/api/v1/schools', params={'stage': '初中'}).json()['total'] == 3
    assert login('school').get('/api/v1/schools', params={'stage': '初中/高中', 'stageMatch': 'exact'}).json()['total'] == 0


def test_school_catalog_missing_stage_and_empty_region(harness):
    engine, login = harness
    with Session(engine) as db:
        db.add(School(id='catalog-blank', region_id='region', code='CAT-BLANK', name='未录学段学校', stage='  '))
        db.add(Region(id='catalog-empty', name='空区域'))
        db.flush()
        db.add(User(id='catalog-empty-admin', account='empty-region', name='空区域管理员', role='bureau', region_id='catalog-empty', password_hash=hasher.hash('SecretPass123!')))
        db.commit()
    data = login('bureau').get('/api/v1/settings/school-catalog').json()
    assert data['stages'] == [{'name': '', 'schools': 3, 'students': 3}]
    empty = login('empty-region').get('/api/v1/settings/school-catalog').json()
    assert empty == {'totalSchools': 0, 'regions': [{'id': 'catalog-empty', 'name': '空区域', 'schools': 0, 'students': 0}],
                     'stages': [], 'schoolTypes': {'available': True, 'options': ['公办', '民办', '其他'], 'unclassified': 0, 'items': []}}


def test_create_four_roles_unique_and_bindings(harness):
    engine,login=harness
    bureau,school=login('bureau'),login('school')
    for role in ('bureau','school','teacher','student'):
        result=create(bureau,'created-'+role,role)
        assert result.status_code==201,result.text
        assert result.json()['role']==role
    assert create(bureau,'created-bureau','bureau').status_code==409
    assert create(bureau,'student-duplicate','student').status_code==409
    assert create(school,'forbidden','bureau').status_code==403
    assert create(school,'cross-school',schoolId='s2',classIds=['c2']).status_code==403
    assert create(bureau,'wrong-class',classIds=['c2']).status_code==422
    assert create(bureau,'no-class',classIds=[]).status_code==422
    assert create(bureau,'dup-class',classIds=['c1','c1']).status_code==422
    assert create(bureau,'wrong-student','student',studentId='p3').status_code==422
    assert create(bureau,'blank-name',name='   ').status_code==422
    assert create(bureau,'short-password',password='123').status_code==422
    assert create(bureau,'bad-bind','school',classIds=['c1']).status_code==422
    assert bureau.get('/api/v1/settings/summary').json()['total']==8


def test_edit_multiclass_versions_and_immutable_identity(harness):
    engine,login=harness
    with Session(engine) as db:
        db.add(ClassRoom(id='c3',school_id='s1',code='C3',name='三班'));db.commit()
    bureau,school,teacher=login('bureau'),login('school'),login('teacher')
    result=create(school,classIds=['c1','c3'])
    assert result.status_code==201,result.text
    row=result.json()
    body={'name':' 更新姓名 ','classIds':['c3'],'expectedVersion':1}
    result=school.patch('/api/v1/users/'+row['id'],json=body)
    assert result.status_code==200,result.text
    assert result.json()['name']=='更新姓名' and result.json()['version']==2
    assert result.json()['classIds']==['c3']
    assert school.patch('/api/v1/users/'+row['id'],json=body).status_code==409
    assert school.patch('/api/v1/users/'+row['id'],json={**body,'expectedVersion':2,'role':'bureau'}).status_code==422
    assert school.patch('/api/v1/users/'+row['id'],json={**body,'expectedVersion':2,'classIds':['c2']}).status_code==404
    assert teacher.patch('/api/v1/users/'+row['id'],json=body).status_code==403
    assert school.patch('/api/v1/users/bureau',json=body).status_code==404
    assert bureau.get('/api/v1/users?q=new-account').json()['items'][0]['classIds']==['c3']
    assert len(school.get('/api/v1/audit-logs?q=user.update').json()['items'])==1


def test_disable_enable_sessions_and_admin_guard(harness):
    engine,login=harness
    bureau,school,teacher=login('bureau'),login('school'),login('teacher')
    result=school.post('/api/v1/users/teacher/status',json={'active':False,'expectedVersion':1})
    assert result.status_code==200,result.text
    assert result.json()['version']==2 and result.json()['active'] is False
    assert teacher.get('/api/v1/auth/me').status_code==401
    assert password_login(engine,'teacher','SecretPass123!').status_code==401
    with Session(engine) as db:
        assert not db.scalars(select(SessionToken).where(SessionToken.user_id=='teacher')).all()
    assert school.get('/api/v1/users?active=false').json()['total']==1
    assert school.get('/api/v1/settings/summary').json()['inactive']==1
    assert school.post('/api/v1/users/teacher/status',json={'active':True,'expectedVersion':1}).status_code==409
    assert school.post('/api/v1/users/teacher/status',json={'active':True,'expectedVersion':2}).status_code==200
    assert teacher.get('/api/v1/auth/me').status_code==401
    assert login('teacher').get('/api/v1/auth/me').status_code==200
    assert bureau.post('/api/v1/users/bureau/status',json={'active':False,'expectedVersion':1}).status_code==422
    assert school.post('/api/v1/users/bureau/status',json={'active':False,'expectedVersion':1}).status_code==404
    # Simulate a request authenticated before its actor was concurrently disabled.
    with Session(engine) as db:
        actor=User(id='stale-admin',account='stale-admin',name='旧管理员',role='bureau',region_id='region',active=False,password_hash=hasher.hash('SecretPass123!'))
        db.add(actor);db.commit()
        with pytest.raises(HTTPException) as err:
            change_status('bureau',AccountStatus(active=False,expectedVersion=1),actor,db)
        assert err.value.status_code==422 and '最后一个' in err.value.detail


def test_reset_revokes_sessions_and_old_password(harness):
    engine,login=harness
    bureau,teacher=login('bureau'),login('teacher')
    assert bureau.post('/api/v1/users/teacher/reset-password',json={'password':'UpdatedPass123!'}).status_code==200
    assert teacher.get('/api/v1/auth/me').status_code==401
    assert password_login(engine,'teacher','SecretPass123!').status_code==401
    assert bureau.get('/api/v1/users?q=teacher').json()['items'][0]['version']==2
    with Session(engine) as db:
        target=db.get(User,'teacher')
        assert hasher.verify(target.password_hash,'UpdatedPass123!')
        assert not db.scalars(select(SessionToken).where(SessionToken.user_id=='teacher')).all()
    assert password_login(engine,'teacher','UpdatedPass123!').status_code==200
    assert bureau.patch('/api/v1/users/teacher',json={'name':'旧表单','expectedVersion':1}).status_code==409
    logs=bureau.get('/api/v1/audit-logs?q=user.reset_password').json()['items']
    assert len(logs)==1 and 'UpdatedPass123!' not in str(logs)


def test_audit_scope_and_empty_search(harness):
    engine,login=harness
    with Session(engine) as db:
        db.add(Region(id='outside',name='另一区'));db.flush()
        db.add(School(id='outside-school',region_id='outside',code='OUT',name='外校'));db.flush()
        db.add_all([User(id='outside-user',account='outside-user',name='外部账号',role='school',region_id='outside',school_id='outside-school',password_hash='unused'),User(id='other-school-user',account='other-school-user',name='其他学校',role='school',region_id='region',school_id='s2',password_hash='unused')]);db.flush()
        db.add_all([AuditLog(id=new_id(),actor_id='outside-user',action='user.create',target_id='outside'),AuditLog(id=new_id(),actor_id='other-school-user',action='user.create',target_id='other')]);db.commit()
    bureau,school=login('bureau'),login('school')
    assert create(school).status_code==201
    assert bureau.get('/api/v1/audit-logs').json()['total']==2
    logs=school.get('/api/v1/audit-logs').json()
    assert logs['total']==1 and logs['items'][0]['actorName']=='学校管理员'
    assert set(logs['items'][0])=={'id','actorName','action','targetId','createdAt'}
    assert school.get('/api/v1/audit-logs?q=不存在').json()['total']==0
    assert bureau.get('/api/v1/audit-logs?size=1').json()['total']==2


def test_import_commit_audit_is_idempotent(harness):
    _,login=harness
    bureau=login('bureau')
    preview=bureau.post('/api/v1/imports/preview?kind=schools',files={'file':('schools.csv',b'school_code,name,stage\nNEW,New school,High\n','text/csv')}).json()
    assert not preview['errors']
    for _ in range(2):
        assert bureau.post('/api/v1/imports/commit',json={'batchId':preview['batchId']}).status_code==200
    assert bureau.get('/api/v1/audit-logs?q=import.schools').json()['total']==1


def test_paginated_school_class_student_selectors_are_not_capped_to_first_200(harness):
    engine,login=harness
    from app.models import Student
    with Session(engine) as db:
        db.add_all([School(id=f'pick-school-{i}',region_id='region',code=f'P{i:03}',name=f'Picker {i:03}') for i in range(205)])
        db.add_all([ClassRoom(id=f'pick-class-{i}',school_id='s1',code=f'PC{i:03}',name=f'Picker {i:03}') for i in range(205)])
        db.flush()
        db.add_all([Student(id=f'pick-student-{i}',school_id='s1',class_id='c1',student_no=f'PS{i:03}',name=f'Picker {i:03}') for i in range(205)])
        db.commit()
    bureau,school=login('bureau'),login('school')
    for resource in ('schools','classes','students'):
        params={'q':'Picker','size':10,'page':21}
        response=bureau.get('/api/v1/'+resource,params=params).json()
        assert response['total']==205 and len(response['items'])==5
        searched=bureau.get('/api/v1/'+resource,params={'q':'Picker 204'}).json()
        assert searched['total']==1
    assert school.get('/api/v1/classes?q=Picker&size=10&page=21&schoolId=s1').json()['total']==205
    assert school.get('/api/v1/students?q=Picker&size=10&page=21&schoolId=s2').json()['total']==0


def test_school_management_filters_counts_and_detail_scope(harness):
    _, login = harness
    bureau, school, teacher = login('bureau'), login('school'), login('teacher')
    schools = bureau.get('/api/v1/schools').json()
    assert schools['total'] == 2
    rows = {row['id']: row for row in schools['items']}
    assert rows['s1']['district'] == '测试区'
    assert rows['s1']['students'] == 2 and rows['s2']['students'] == 1
    assert rows['s1']['type'] is None
    assert bureau.get('/api/v1/schools?regionId=outside').json()['total'] == 0
    assert bureau.get('/api/v1/schools?q=S1').json()['items'][0]['id'] == 's1'
    assert bureau.get('/api/v1/schools?stage=小学').json()['total'] == 0
    assert school.get('/api/v1/schools').json()['total'] == 1
    detail = school.get('/api/v1/schools/s1').json()
    assert detail['students'] == 2 and detail['district'] == '测试区'
    assert school.get('/api/v1/schools/s2').status_code == 404
    assert teacher.get('/api/v1/schools/s1').json()['students'] == 2
