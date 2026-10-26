from uuid import uuid4

import pytest
from sqlalchemy import select, update, delete
from sqlalchemy.orm import Session

from app.models import Task, TaskEditEvent, Submission, TeacherClass, Wave
from test_api import harness
from test_task_attachments import create_task, upload


def payload(task, **changes):
    return dict(name='调整后的阅读任务', note='修订要求\n保留原记录', dueDate='2099-12-01', reason='补充说明', expectedVersion=task['version'], requestId=str(uuid4()), **changes)


def test_edit_history_preserves_submissions_and_private_reasons(harness):
    engine, login = harness
    teacher, student, school, bureau = [login(r) for r in ('teacher', 'student', 'school', 'bureau')]
    task = create_task(teacher); url = f"/api/v1/tasks/{task['id']}"
    own = student.get('/api/v1/submissions', params={'taskId': task['id']}).json()['items'][0]
    assert student.post(url+'/transition', json={'action': '提交记录', 'note': '我的阅读记录', 'expectedVersion': 1}).status_code == 200
    assert teacher.post(url+'/transition', json={'action': '审核通过', 'note': '内容充分', 'targetId': own['id'], 'expectedVersion': 2}).status_code == 200
    before = teacher.get('/api/v1/submissions', params={'taskId': task['id']}).json()
    body = payload(task); saved = teacher.patch(url, json=body)
    assert saved.status_code == 200, saved.text
    assert saved.json()['task']['version'] == 2
    assert teacher.get('/api/v1/submissions', params={'taskId': task['id']}).json() == before
    assert student.get(url).json()['note'] == body['note']
    assert student.get(url+'/editing').status_code == 403
    assert student.patch(url, json=body).status_code == 403
    for client in (teacher, school, bureau):
        state = client.get(url+'/editing').json()
        assert state['total'] == 1
        event = state['items'][0]
        assert event['before'] == {k: task[k] for k in ('name', 'note', 'dueDate')}
        assert event['after'] == {k: body[k] for k in ('name', 'note', 'dueDate')}
        assert event['reason'] == '补充说明' and event['actor'] == '老师'
    assert school.patch(url, json=body).status_code == 403
    assert bureau.patch(url, json=body).status_code == 403


def test_edit_idempotency_version_and_attachment_lock(harness):
    engine, login = harness; teacher = login('teacher')
    task = create_task(teacher); url = f"/api/v1/tasks/{task['id']}"; body = payload(task)
    first = teacher.patch(url, json=body)
    assert first.status_code == 200
    assert teacher.patch(url, json=body).json() == first.json()
    assert teacher.patch(url, json={**body, 'note': 'different'}).status_code == 409
    assert teacher.patch(url, json=payload(task)).status_code == 409
    assert upload(teacher, task).status_code == 409
    attached = upload(teacher, first.json()['task']); assert attached.status_code == 201, attached.text
    assert teacher.patch(url, json={**body, 'requestId': str(uuid4()), 'expectedVersion': 2, 'name': 'another'}).status_code == 409
    assert teacher.patch(url, json=body).json()['savedVersion'] == 2
    with Session(engine) as db:
        assert len(db.scalars(select(TaskEditEvent)).all()) == 1
        assert db.get(Task, task['id']).version == 3


@pytest.mark.parametrize('status', ['已完成', '已关闭', '草稿', 'all-approved', 'closed-wave'])
def test_edit_terminal_state_guards(harness, status):
    engine, login = harness; teacher = login('teacher'); task = create_task(teacher)
    with Session(engine) as db:
        row = db.get(Task, task['id'])
        if status == 'all-approved': db.execute(update(Submission).where(Submission.task_id == row.id).values(status='已通过'))
        elif status == 'closed-wave': row.wave_id = 'w1'; db.get(Wave, 'w1').status = '已关闭'
        else: row.status = status
        db.commit()
    url = f"/api/v1/tasks/{task['id']}"
    assert teacher.get(url+'/editing').json()['editable'] is False
    assert teacher.patch(url, json=payload(task)).status_code == 409
    if status == 'closed-wave': assert upload(teacher, task).status_code == 409
    assert teacher.get(url).json()['version'] == 1


def test_edit_validation_and_overdue_text_only(harness):
    engine, login = harness; teacher = login('teacher'); task = create_task(teacher); url=f"/api/v1/tasks/{task['id']}"
    for changes in ({'name': ' '}, {'note': ''}, {'reason': ' '}, {'dueDate': '2026-02-30'}, {'dueDate': '2001-01-01'}, {'classId': 'c2'}, {'kind': 'work'}, {'name': 'n'*181}, {'reason': 'r'*1001}):
        assert teacher.patch(url, json={**payload(task), **changes}).status_code == 422
    assert teacher.patch(url, json={**payload(task), **{k:task[k] for k in ('name','note','dueDate')}}).status_code == 422
    with Session(engine) as db:
        db.get(Task,task['id']).due_date='2001-01-01'; db.commit()
    assert teacher.patch(url, json={**payload(task), 'dueDate': '2001-01-01'}).status_code == 200


def test_edit_scope_revoke_and_non_creator(harness):
    engine, login = harness; teacher=login('teacher'); task=create_task(teacher); url=f"/api/v1/tasks/{task['id']}"
    with Session(engine) as db:
        db.get(Task,task['id']).owner_id='school';db.commit()
    assert teacher.patch(url,json=payload(task)).status_code == 200
    with Session(engine) as db:
        db.execute(delete(TeacherClass).where(TeacherClass.user_id=='teacher'));db.commit()
    assert teacher.patch(url,json=payload(task)).status_code == 404
    assert teacher.get(url+'/editing').status_code == 404


def test_edit_history_pagination_and_work_completion(harness):
    _, login=harness; teacher=login('teacher')
    task=teacher.post('/api/v1/tasks',json={'name':'班会','note':'准备材料','kind':'work','classId':'c1','dueDate':'2099-11-20'}).json()
    url=f"/api/v1/tasks/{task['id']}"
    assert teacher.get(url+'/editing').json()['items'] == []
    for n in range(6):
        saved=teacher.patch(url,json={**payload(task),'name':f'班会{n}'})
        assert saved.status_code == 200, saved.text
        task=saved.json()['task']
    page1=teacher.get(url+'/editing').json(); page2=teacher.get(url+'/editing?page=2').json()
    assert page1['total']==6 and [e['version'] for e in page1['items']]==[7,6,5,4,3]
    assert [e['version'] for e in page2['items']]==[2]
    assert teacher.post(url+'/transition',json={'action':'完成任务','note':'已完成','expectedVersion':task['version']}).status_code==200
    assert teacher.patch(url,json=payload(task)).status_code==409


def test_edit_unavailable_wave_and_cross_school(harness):
    engine, login = harness
    teacher = login('teacher'); task = create_task(teacher); url = f"/api/v1/tasks/{task['id']}"
    with Session(engine) as db:
        db.get(Wave, 'w1').legacy = False
        db.get(Task, task['id']).wave_id = 'w1'
        db.commit()
    assert teacher.get(url+'/editing').json()['editable'] is False
    assert teacher.patch(url, json=payload(task)).status_code == 422
    with Session(engine) as db:
        db.get(Task, task['id']).school_id = 's2'
        db.get(Task, task['id']).class_id = 'c2'
        db.commit()
    assert teacher.get(url+'/editing').status_code == 404
    assert teacher.patch(url, json=payload(task)).status_code == 404
