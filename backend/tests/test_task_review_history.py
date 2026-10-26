from datetime import datetime
import pytest
from sqlalchemy import select, delete
from sqlalchemy.orm import Session
from app.models import Student, Submission, Task, TaskReviewBatch, TeacherClass, User, Wave
from test_api import harness
from test_task_batch_review import pending_task, payload, send


def history(task):
    return f"/api/v1/tasks/{task['id']}/reviews/batches"


def saved_batch(engine, teacher, task, rows, **kw):
    body = payload(task, rows, **kw)
    result = send(teacher, task, body)
    assert result.status_code == 200, result.text
    with Session(engine) as db:
        ident = db.scalar(select(TaskReviewBatch.id).where(TaskReviewBatch.request_id == body['requestId']))
    return ident, body, result.json()


def test_snapshot_survives_resubmit_and_profile_changes(harness):
    engine, login = harness
    teacher, student = login('teacher'), login('student')
    task, rows = pending_task(engine, teacher)
    ident, body, result = saved_batch(engine, teacher, task, rows, action='退回修改')
    initial = teacher.get(history(task) + '/' + ident).json()
    with Session(engine) as db:
        db.get(Student, 'p1').name = '新姓名'
        db.get(Student, 'p1').student_no = '新学号'
        db.get(User, 'teacher').name = '新教师姓名'
        db.commit()
    assert student.post(f"/api/v1/tasks/{task['id']}/transition", json={'action':'提交记录','note':'重新提交的新正文','expectedVersion':3}).status_code == 200
    assert teacher.get(history(task) + '/' + ident).json() == initial
    assert initial['actor'] == '老师' and initial['actorSource'] == 'snapshot'
    assert all(r['submittedNote'] == '原学生提交内容' and r['status'] == '已退回' and r['submittedVersion'] == 2 and r['version'] == 3 for r in initial['items'])
    assert {r['name'] for r in initial['items']} == {'甲同学','乙同学'}
    assert send(teacher, task, body).json() == result
    listing = teacher.get(history(task)).json()
    assert listing['total'] == 1 and listing['items'][0]['actor'] == '老师'
    assert 'items' not in listing['items'][0] and 'submittedNote' not in listing['items'][0]


def test_legacy_never_substitutes_current_submission_text(harness):
    engine, login = harness
    teacher = login('teacher'); task, rows = pending_task(engine, teacher)
    ident, _, _ = saved_batch(engine, teacher, task, rows)
    with Session(engine) as db:
        batch = db.get(TaskReviewBatch, ident)
        batch.result = {k:v for k,v in batch.result.items() if k != 'actorName'}
        batch.result = {**batch.result, 'items':[{k:v for k,v in r.items() if k in ('id','status','version')} for r in batch.result['items']]}
        db.get(Student, 'p1').name = '现在的姓名'
        db.get(Submission, rows[0]['id']).note = '不能作为历史的新正文'
        db.commit()
    listing = teacher.get(history(task)).json()['items'][0]
    detail = teacher.get(history(task)+'/'+ident).json()
    assert listing['actorSource'] == detail['actorSource'] == 'current'
    assert listing['actor'] == '老师'
    assert all(r['nameSource'] == 'current' and r['submittedNote'] is None for r in detail['items'])
    assert '现在的姓名' in {r['name'] for r in detail['items']}


@pytest.mark.parametrize('closed', ['task','wave'])
def test_closed_history_remains_readable_for_authorized_roles(harness, closed):
    engine, login = harness; teacher = login('teacher'); task, rows = pending_task(engine, teacher)
    ident, _, _ = saved_batch(engine, teacher, task, rows)
    with Session(engine) as db:
        row = db.get(Task, task['id'])
        if closed == 'task': row.status = '已关闭'
        else: row.wave_id = 'w1'; db.get(Wave,'w1').status = '已关闭'
        db.commit()
    for role in ['teacher','school','bureau']:
        c = login(role)
        assert c.get(history(task)).json()['total'] == 1
        assert c.get(history(task)+'/'+ident).status_code == 200
    student = login('student')
    assert student.get(history(task)).status_code == 403
    assert student.get(history(task)+'/'+ident).status_code == 403


def test_partial_transfer_hides_whole_batch_and_total(harness):
    engine, login = harness; teacher = login('teacher'); task, rows = pending_task(engine, teacher)
    ident, _, _ = saved_batch(engine, teacher, task, rows)
    with Session(engine) as db:
        db.get(Student,'p2').class_id = 'c2'; db.get(Student,'p2').school_id = 's2'; db.commit()
    assert teacher.get(history(task)).json()['total'] == 0
    assert teacher.get(history(task)+'/'+ident).status_code == 404
    for role in ['school','bureau']:
        c = login(role)
        assert c.get(history(task)).json()['total'] == 1
        assert c.get(history(task)+'/'+ident).status_code == 200


@pytest.mark.parametrize('scope', ['revoked','other-school','other-region'])
def test_scope_never_exposes_batch(harness, scope):
    engine, login = harness; teacher = login('teacher'); task, rows = pending_task(engine, teacher)
    ident, _, _ = saved_batch(engine, teacher, task, rows)
    with Session(engine) as db:
        if scope == 'revoked': db.execute(delete(TeacherClass).where(TeacherClass.user_id=='teacher'))
        elif scope == 'other-school': db.get(User,'teacher').school_id = 's2'
        else: db.get(User,'teacher').region_id = 'unrelated'
        db.commit()
    assert teacher.get(history(task)).status_code == 404
    assert teacher.get(history(task)+'/'+ident).status_code == 404


def test_stable_pagination_filter_and_validation(harness):
    engine, login = harness; teacher = login('teacher'); task, rows = pending_task(engine, teacher)
    assert teacher.get(history(task)).json()['items'] == []
    ids = []
    for i in range(6):
        with Session(engine) as db:
            for r in rows: db.get(Submission,r['id']).status = '待审核'; db.get(Submission,r['id']).version = 2
            db.commit()
        ident, _, _ = saved_batch(engine,teacher,task,rows,action='审核通过' if i%2 else '退回修改')
        ids.append(ident)
    with Session(engine) as db:
        for ident in ids: db.get(TaskReviewBatch,ident).created_at = datetime(2026,10,26)
        db.commit()
    one = teacher.get(history(task)).json(); two = teacher.get(history(task),params={'page':2}).json()
    assert one['total'] == two['total'] == 6 and len(one['items']) == 5 and len(two['items']) == 1
    assert [r['id'] for r in one['items']+two['items']] == sorted(ids,reverse=True)
    filtered = teacher.get(history(task),params={'action':'审核通过'}).json()
    assert filtered['total'] == 3 and all(r['action']=='审核通过' for r in filtered['items'])
    assert teacher.get(history(task),params={'page':3}).json()['items'] == []
    for params in [{'page':0},{'action':'invalid'}]: assert teacher.get(history(task),params=params).status_code == 422
    other, _ = pending_task(engine, teacher)
    assert teacher.get(history(other)+'/'+ids[0]).status_code == 404
