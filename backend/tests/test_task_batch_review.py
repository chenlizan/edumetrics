from uuid import uuid4
import pytest
from sqlalchemy import select, update, delete, func
from sqlalchemy.orm import Session
from app.models import Submission, Task, TaskReviewBatch, AuditLog, TeacherClass, Wave, Student
from test_api import harness
from test_task_attachments import create_task, upload


def pending_task(engine, teacher):
    task=create_task(teacher)
    with Session(engine) as db:
        db.execute(update(Submission).where(Submission.task_id==task['id']).values(status='待审核',note='原学生提交内容',version=2))
        db.commit()
    rows=teacher.get('/api/v1/submissions',params={'taskId':task['id']}).json()['items']
    return task,rows


def payload(task, rows, **kw):
    return {'action':'审核通过','note':'共同满足任务要求','expectedTaskVersion':task['version'],'requestId':str(uuid4()),'targets':[{'id':r['id'],'expectedVersion':r['version']} for r in rows],**kw}


def send(client,task,body):
    return client.post(f"/api/v1/tasks/{task['id']}/reviews/batch",json=body)


def test_batch_selected_only_and_student_feedback(harness):
    engine,login=harness; teacher,student=login('teacher'),login('student'); task,rows=pending_task(engine,teacher)
    own=[r for r in rows if r['studentId']=='p1']; other=[r for r in rows if r['studentId']=='p2'][0]
    before=student.get('/api/v1/students/p1').json()['score']
    saved=send(teacher,task,payload(task,own));assert saved.status_code==200,saved.text
    assert saved.json()['count']==1 and saved.json()['items'][0]['status']=='已通过'
    after=teacher.get('/api/v1/submissions',params={'taskId':task['id']}).json()['items']
    assert next(r for r in after if r['id']==other['id'])==other
    mine=student.get('/api/v1/submissions',params={'taskId':task['id']}).json()['items'][0]
    assert mine['note']=='原学生提交内容' and mine['reviewNote']=='共同满足任务要求' and mine['version']==3
    assert student.get('/api/v1/students/p1').json()['score']==before
    with Session(engine) as db:
        assert db.get(Submission,own[0]['id']).reviewed_at is not None
        assert db.get(Task,task['id']).version==task['version']


def test_batch_atomic_version_conflict(harness):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    body=payload(task,rows);body['targets'][1]['expectedVersion']=1
    assert send(teacher,task,body).status_code==409
    after=teacher.get('/api/v1/submissions',params={'taskId':task['id']}).json()['items'];assert after==rows
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(TaskReviewBatch))==0
        assert db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action=='submission.审核通过'))==0


def test_batch_idempotency_and_return_resubmit(harness):
    engine,login=harness;teacher,student=login('teacher'),login('student');task,rows=pending_task(engine,teacher)
    body=payload(task,rows,action='退回修改',note='请补充阅读依据')
    first=send(teacher,task,body);assert first.status_code==200,first.text
    assert send(teacher,task,{**body,'targets':list(reversed(body['targets']))}).json()==first.json()
    assert send(teacher,task,{**body,'note':'different'}).status_code==409
    assert student.post(f"/api/v1/tasks/{task['id']}/transition",json={'action':'提交记录','note':'已补充阅读依据','expectedVersion':3}).status_code==200
    assert send(teacher,task,body).json()==first.json()
    mine=student.get('/api/v1/submissions',params={'taskId':task['id']}).json()['items'][0]
    assert mine['status']=='待审核' and mine['version']==4 and mine['note']=='已补充阅读依据'
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(TaskReviewBatch))==1
        assert db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action=='submission.退回修改'))==2


@pytest.mark.parametrize('status',['已完成','已关闭','草稿','closed-wave'])
def test_batch_and_single_closed_guards(harness,status):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    with Session(engine) as db:
        row=db.get(Task,task['id'])
        if status=='closed-wave':row.wave_id='w1';db.get(Wave,'w1').status='已关闭'
        else:row.status=status
        db.commit()
    assert send(teacher,task,payload(task,rows)).status_code==409
    assert teacher.post(f"/api/v1/tasks/{task['id']}/transition",json={'action':'审核通过','note':'审核依据','targetId':rows[0]['id'],'expectedVersion':2}).status_code==409
    with Session(engine) as db:assert all(r.status=='待审核' for r in db.scalars(select(Submission).where(Submission.task_id==task['id'])))


def test_batch_task_version_and_nonpending(harness):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    assert upload(teacher,task).status_code==201
    assert send(teacher,task,payload(task,rows)).status_code==409
    with Session(engine) as db:
        db.get(Submission,rows[1]['id']).status='已通过';db.commit()
    assert send(teacher,task,payload(task,rows,expectedTaskVersion=2)).status_code==409
    with Session(engine) as db:assert db.get(Submission,rows[0]['id']).status=='待审核'


def test_batch_role_cross_task_and_revoke(harness):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher);other,otherrows=pending_task(engine,teacher)
    for role in ['student','school','bureau']:assert send(login(role),task,payload(task,rows)).status_code==403
    assert send(teacher,task,payload(task,[rows[0],otherrows[0]])).status_code==404
    with Session(engine) as db:
        db.execute(delete(TeacherClass).where(TeacherClass.user_id=='teacher'));db.commit()
    assert send(teacher,task,payload(task,rows)).status_code==404


def test_batch_transferred_target_rejects_whole_batch(harness):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    with Session(engine) as db:
        db.get(Student,'p2').school_id='s2';db.get(Student,'p2').class_id='c2';db.commit()
    assert send(teacher,task,payload(task,rows)).status_code==404
    with Session(engine) as db:assert all(r.status=='待审核' for r in db.scalars(select(Submission).where(Submission.task_id==task['id'])))


def test_batch_validation(harness):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher);valid=payload(task,rows)
    invalid=[{'targets':[]},{'targets':[valid['targets'][0]]*2},{'targets':[{'id':str(uuid4()),'expectedVersion':2} for _ in range(51)]},{'note':' '},{'note':'x'*4001},{'action':'完成任务'},{'expectedTaskVersion':0},{'targets':[{'id':rows[0]['id'],'expectedVersion':0}]}]
    for fields in invalid:assert send(teacher,task,{**valid,**fields}).status_code==422
    with Session(engine) as db:assert db.scalar(select(func.count()).select_from(TaskReviewBatch))==0
