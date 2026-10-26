from uuid import uuid4
import pytest
from sqlalchemy import select,func
from sqlalchemy.orm import Session
from app.models import Submission,SubmissionAttachment,Task,TaskReviewEvent,CasePlanEditEvent,InterventionCase,TeacherClass,Student,User,Wave
from test_api import harness
from test_task_attachments import create_task
from test_task_batch_review import payload as batch_payload


def setup(login):
    t,s=login('teacher'),login('student');task=create_task(t)
    sub=s.get('/api/v1/submissions',params={'taskId':task['id']}).json()['items'][0]
    return t,s,task,sub


def attach(client,sub,version=1,ident=None,name='作业.pdf',content=b'%PDF-1.4\nwork\n%%EOF'):
    return client.post(f"/api/v1/submissions/{sub['id']}/attachments",data={'expectedVersion':version,'id':ident or str(uuid4())},files={'file':(name,content,'application/pdf')})


def act(client,task,sub,action,version):
    return client.post(f"/api/v1/tasks/{task['id']}/transition",json={'action':action,'note':'完成记录或审核意见','expectedVersion':version,'targetId':sub['id']})


def test_submission_files_freeze_review_return_and_history(harness):
    engine,login=harness;t,s,task,sub=setup(login);school=login('school');bureau=login('bureau')
    path=f"/api/v1/submissions/{sub['id']}/attachments"
    upload=attach(s,sub);assert upload.status_code==201,upload.text
    item=upload.json()['items'][0];download=path+'/'+item['id']+'/download'
    for reader in (t,school,bureau):
        assert reader.get(path).json()['items']==[]
        assert reader.get(download).status_code==404
    assert act(s,task,sub,'提交记录',1).status_code==409
    assert act(s,task,sub,'提交记录',2).status_code==200
    assert attach(s,sub,3).status_code==409
    for reader in (t,school,bureau):
        assert reader.get(path).json()['items'][0]['id']==item['id']
        assert reader.get(download).content.startswith(b'%PDF')
    assert act(t,task,sub,'退回修改',3).status_code==200
    assert s.delete(path+'/'+item['id'],params={'expectedVersion':4}).status_code==200
    with Session(engine) as db:assert db.get(SubmissionAttachment,item['id']).retained
    assert t.get(download).status_code==200
    assert t.get(path).json()['items'][0]['id']==item['id']
    assert act(s,task,sub,'提交记录',5).status_code==200
    assert t.get(path).json()['items']==[]
    history=t.get(f"/api/v1/tasks/{task['id']}/reviews/individual").json()['items'][0]
    assert history['attachments']==[item] and history['submittedVersion']==3
    assert t.get(download).status_code==200


def test_submission_file_idempotency_limits_delete_and_scope(harness):
    engine,login=harness;t,s,task,sub=setup(login);ident=str(uuid4());path=f"/api/v1/submissions/{sub['id']}/attachments"
    saved=attach(s,sub,ident=ident);assert saved.status_code==201
    assert attach(s,sub,ident=ident).json()==saved.json()
    assert attach(s,sub,ident=ident,content=b'different').status_code==409
    assert attach(t,sub).status_code==403
    assert attach(s,sub,version=1).status_code==409
    assert attach(s,sub,version=2,name='bad.exe').status_code==422
    assert attach(s,sub,version=2,content=b'').status_code==422
    assert attach(s,sub,version=2,content=b'x'*(5*1024*1024+1)).status_code==413
    for version in range(2,6):assert attach(s,sub,version).status_code==201
    assert attach(s,sub,6).status_code==422
    removed=s.delete(path+'/'+ident,params={'expectedVersion':6});assert removed.status_code==200
    assert s.get(path+'/'+ident+'/download').status_code==404
    with Session(engine) as db:assert db.get(SubmissionAttachment,ident).content==b''
    other=t.get('/api/v1/submissions',params={'taskId':task['id']}).json()['items']
    other=next(r for r in other if r['id']!=sub['id'])
    assert s.get(f"/api/v1/submissions/{other['id']}/attachments").status_code==404
    with Session(engine) as db:db.get(Student,'p1').class_id='c2';db.get(Student,'p1').school_id='s2';db.commit()
    for client in (s,t,login('school')):assert client.get(path).status_code==404


@pytest.mark.parametrize('status',['已关闭','已完成','草稿'])
def test_closed_task_blocks_student_material_and_submission(harness,status):
    engine,login=harness;t,s,task,sub=setup(login)
    with Session(engine) as db:db.get(Task,task['id']).status=status;db.commit()
    assert attach(s,sub).status_code==409
    assert act(s,task,sub,'提交记录',1).status_code==409


def test_batch_review_keeps_attachment_snapshot(harness):
    _,login=harness;t,s,task,sub=setup(login);item=attach(s,sub).json()['items'][0]
    assert act(s,task,sub,'提交记录',2).status_code==200
    body={'action':'退回修改','note':'补充证据','expectedTaskVersion':task['version'],'requestId':str(uuid4()),'targets':[{'id':sub['id'],'expectedVersion':3}]}
    result=t.post(f"/api/v1/tasks/{task['id']}/reviews/batch",json=body);assert result.status_code==200,result.text
    assert result.json()['items'][0]['attachments']==[item]
    batch=login('school').get(f"/api/v1/tasks/{task['id']}/reviews/batches").json()['items'][0]
    detail=login('school').get(f"/api/v1/tasks/{task['id']}/reviews/batches/{batch['id']}").json()
    assert detail['items'][0]['attachments']==[item]


def test_management_history_scope_filters_and_pagination(harness):
    engine,login=harness;t=login('teacher');school=login('school');bureau=login('bureau')
    for _ in range(12):create_task(t)
    root='/api/v1/management-task-history'
    first=school.get(root).json();assert first['total']==12 and len(first['items'])==10
    assert len(school.get(root,params={'page':2}).json()['items'])==2
    assert school.get(root,params={'q':'不存在'}).json()['total']==0
    assert school.get(root,params={'kind':'work'}).json()['total']==0
    assert len(school.get(root+'/options').json()['schools'])==1
    assert len(bureau.get(root+'/options').json()['schools'])==2
    assert school.get(root,params={'schoolId':'s2'}).json()['total']==0
    assert school.get(root,params={'classId':'c2'}).status_code==404
    for role in ('student','teacher'):assert login(role).get(root).status_code==403
    with Session(engine) as db:db.get(User,'school').region_id='unrelated';db.commit()
    assert school.get(root).json()['total']==0


def plan_body(version=1,**change):
    return dict(owner='新负责人',dueDate='2099-11-20',plan='调整后的支持措施',reason='依据本周行动调整',expectedVersion=version,requestId=str(uuid4()),**change)


def test_case_plan_edit_history_and_idempotency(harness):
    engine,login=harness;t=login('teacher');school=login('school');bureau=login('bureau');root='/api/v1/cases/case1'
    with Session(engine) as db:
        row=db.get(InterventionCase,'case1');row.status='跟踪中';row.owner='原负责人';row.plan='原方案';row.due_date='2020-01-01';db.commit()
    body=plan_body();saved=t.patch(root+'/plan',json=body);assert saved.status_code==200,saved.text
    assert t.patch(root+'/plan',json=body).json()==saved.json()
    assert t.patch(root+'/plan',json={**body,'reason':'changed'}).status_code==409
    assert t.patch(root+'/plan',json=plan_body()).status_code==409
    for reader in (t,school,bureau):
        data=reader.get(root+'/plan-history').json();assert data['current']['status']=='跟踪中' and data['total']==1
        assert data['items'][0]['before']['plan']=='原方案' and data['items'][0]['after']['plan']==body['plan']
        assert data['items'][0]['actor']=='老师'
    for client in (school,bureau,login('student')):assert client.patch(root+'/plan',json=plan_body(2)).status_code==403
    assert login('student').get(root+'/plan-history').status_code==403
    with Session(engine) as db:assert db.scalar(select(func.count()).select_from(CasePlanEditEvent))==1
    assert t.patch(root+'/plan',json=plan_body(2)).status_code==422
    changed={**plan_body(2),'plan':'new','dueDate':'2000-01-01'}
    assert t.patch(root+'/plan',json=changed).status_code==422
    for version in range(2,8):assert t.patch(root+'/plan',json={**plan_body(version),'plan':f'方案{version}'}).status_code==200
    assert len(t.get(root+'/plan-history',params={'page':2}).json()['items'])==2
    with Session(engine) as db:db.get(TeacherClass,('teacher','c1'));db.query(TeacherClass).delete();db.commit()
    assert t.get(root+'/plan-history').status_code==404


@pytest.mark.parametrize('status',['未制定','待复核','待结案','已结案'])
def test_case_plan_review_and_terminal_states_are_frozen(harness,status):
    engine,login=harness
    with Session(engine) as db:db.get(InterventionCase,'case1').status=status;db.commit()
    t=login('teacher');assert t.patch('/api/v1/cases/case1/plan',json=plan_body()).status_code==409
    assert t.get('/api/v1/cases/case1/plan-history').json()['editable'] is False
    with Session(engine) as db:assert db.scalar(select(func.count()).select_from(CasePlanEditEvent))==0
