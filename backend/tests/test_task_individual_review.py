from datetime import datetime
import pytest
from sqlalchemy import select, delete, func
from sqlalchemy.orm import Session
from app.models import Student, Submission, Task, TaskReviewEvent, TeacherClass, User, Wave
from test_api import harness
from test_task_batch_review import pending_task, payload, send


def url(task):
    return f"/api/v1/tasks/{task['id']}/reviews/individual"


def review(client, task, row, action='退回修改', version=2):
    return client.post(f"/api/v1/tasks/{task['id']}/transition", json={
        'action':action, 'targetId':row['id'], 'note':'当时的审核说明', 'expectedVersion':version})


def test_single_snapshots_and_resubmission(harness):
    engine,login=harness;teacher,student=login('teacher'),login('student');task,rows=pending_task(engine,teacher)
    row=next(r for r in rows if r['studentId']=='p1')
    assert review(teacher,task,row).status_code==200
    initial=teacher.get(url(task)).json()['items'][0]
    with Session(engine) as db:
        db.get(Student,'p1').name='新姓名';db.get(Student,'p1').student_no='NEW';db.get(User,'teacher').name='新教师名';db.commit()
    assert student.post(f"/api/v1/tasks/{task['id']}/transition",json={'action':'提交记录','note':'重交新正文','expectedVersion':3}).status_code==200
    assert teacher.get(url(task)).json()['items'][0]==initial
    assert initial['name']=='甲同学' and initial['studentNo']=='1001' and initial['actor']=='老师'
    assert initial['submittedNote']=='原学生提交内容' and initial['note']=='当时的审核说明'
    assert initial['submittedVersion']==2 and initial['version']==3 and initial['status']=='已退回'
    assert review(teacher,task,row,'审核通过',4).status_code==200
    listing=teacher.get(url(task)).json();assert listing['total']==2
    assert listing['items'][0]['submittedNote']=='重交新正文' and listing['items'][0]['name']=='新姓名'
    with Session(engine) as db:assert db.get(Submission,row['id']).note=='重交新正文'


def test_conflict_atomicity_batch_separation_and_no_backfill(harness):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    assert teacher.get(url(task)).json()['total']==0
    assert review(teacher,task,rows[0],version=1).status_code==409
    assert teacher.get(url(task)).json()['total']==0
    assert review(teacher,task,rows[0]).status_code==200
    assert review(teacher,task,rows[0]).status_code==409
    assert send(teacher,task,payload(task,[rows[1]])).status_code==200
    assert teacher.get(url(task)).json()['total']==1
    assert teacher.get(f"/api/v1/tasks/{task['id']}/reviews/batches").json()['total']==1
    # Simulates pre-feature audit rows: never invent snapshots from the latest submission.
    with Session(engine) as db:db.execute(delete(TaskReviewEvent));db.commit()
    assert teacher.get(url(task)).json()['total']==0


@pytest.mark.parametrize('closed',['task','wave'])
def test_closed_history_and_role_boundaries(harness,closed):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    assert review(teacher,task,rows[0]).status_code==200
    with Session(engine) as db:
        row=db.get(Task,task['id'])
        if closed=='task':row.status='已关闭'
        else:row.wave_id='w1';db.get(Wave,'w1').status='已关闭'
        db.commit()
    for role in ['teacher','school','bureau']:assert login(role).get(url(task)).json()['total']==1
    assert login('student').get(url(task)).status_code==403
    assert review(teacher,task,rows[1]).status_code==409
    assert teacher.get(url(task)).json()['total']==1


def test_transferred_student_hides_only_own_single_events(harness):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    for row in rows:assert review(teacher,task,row).status_code==200
    with Session(engine) as db:db.get(Student,'p2').class_id='c2';db.get(Student,'p2').school_id='s2';db.commit()
    visible=teacher.get(url(task)).json();assert visible['total']==1 and visible['items'][0]['name']=='甲同学'
    for role in ['school','bureau']:assert login(role).get(url(task)).json()['total']==2


@pytest.mark.parametrize('scope',['revoked','school','region'])
def test_current_teacher_scope(harness,scope):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    assert review(teacher,task,rows[0]).status_code==200
    with Session(engine) as db:
        if scope=='revoked':db.execute(delete(TeacherClass).where(TeacherClass.user_id=='teacher'))
        elif scope=='school':db.get(User,'teacher').school_id='s2'
        else:db.get(User,'teacher').region_id='other'
        db.commit()
    assert teacher.get(url(task)).status_code==404


def test_pagination_filter_and_task_isolation(harness):
    engine,login=harness;teacher=login('teacher');task,rows=pending_task(engine,teacher)
    for i in range(6):
        with Session(engine) as db:
            row=db.get(Submission,rows[0]['id']);row.status='待审核';row.version=2+i*2;db.commit()
        assert review(teacher,task,rows[0],action='审核通过' if i%2 else '退回修改',version=2+i*2).status_code==200
    with Session(engine) as db:
        saved=db.scalars(select(TaskReviewEvent)).all();ids=[r.id for r in saved]
        for row in saved:row.created_at=datetime(2026,10,26)
        db.commit()
    one=teacher.get(url(task)).json();two=teacher.get(url(task),params={'page':2}).json()
    assert one['total']==two['total']==6 and len(one['items'])==5 and len(two['items'])==1
    assert [r['id'] for r in one['items']+two['items']]==sorted(ids,reverse=True)
    filtered=teacher.get(url(task),params={'action':'审核通过'}).json()
    assert filtered['total']==3 and all(r['status']=='已通过' for r in filtered['items'])
    other,_=pending_task(engine,teacher);assert teacher.get(url(other)).json()['total']==0
    for params in [{'page':0},{'action':'删除'}]:assert teacher.get(url(task),params=params).status_code==422
