from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.main import app
from app.models import Assessment, Message, Student, Submission, TeacherClass, User
from test_api import harness

ROOT = '/api/v1/student-portal'


def growth(teacher, name='阅读任务'):
    r = teacher.post('/api/v1/tasks', json=dict(name=name, note='完成读书记录', kind='growth', classId='c1', dueDate='2025-01-01'))
    assert r.status_code == 201, r.text
    return r.json()['id']


def test_role_and_personal_scope(harness):
    _, login = harness
    assert TestClient(app).get(ROOT+'/overview').status_code == 401
    for role in ['bureau', 'school', 'teacher']:
        client = login(role)
        for path in ['/overview', '/tasks', '/tasks/unknown', '/contact']:
            assert client.get(ROOT+path).status_code == 403
    student = login('student')
    data = student.get(ROOT+'/overview').json()
    assert data['student']['id'] == 'p1'
    assert data['student']['studentNo'] == '1001'
    assert 'risk' not in data['student'] and 'cases' not in data and 'records' not in data
    assert len(data['history']) == 2
    assert data['tasks']['total'] == 0 and data['unread'] == 1
    assert student.get(ROOT+'/tasks/unknown').status_code == 404
    assert student.get('/api/v1/student-records/students/p1').status_code == 403


def test_student_submission_counts_pagination_and_literal_search(harness):
    engine, login = harness
    teacher, student = login('teacher'), login('student')
    for i in range(10):
        growth(teacher, '阅读%_'+str(i))
    with Session(engine) as db:
        own = db.scalars(select(Submission).where(Submission.student_id=='p1').order_by(Submission.id)).all()
        own[0].status='已通过';own[1].status='待审核';own[2].status='已退回'
        for row in db.scalars(select(Submission).where(Submission.student_id=='p2')):
            row.status='已通过'
        db.commit()
    overview = student.get(ROOT+'/overview').json()
    assert overview['tasks']['total'] == 10
    assert overview['tasks']['counts'] == {'待开始':7,'进行中':0,'待审核':1,'已退回':1,'已通过':1}
    assert overview['tasks']['overdue'] == 8
    assert len(overview['tasks']['recent']) == 5
    pages=[student.get(ROOT+'/tasks',params=dict(page=p,size=3)).json() for p in range(1,5)]
    assert len({r['id'] for page in pages for r in page['items']}) == 10
    assert [len(p['items']) for p in pages] == [3,3,3,1]
    assert student.get(ROOT+'/tasks',params={'q':'%_'}).json()['total'] == 10
    assert student.get(ROOT+'/tasks',params={'q':'_missing'}).json()['total'] == 0
    assert student.get(ROOT+'/tasks?status=已通过').json()['total'] == 1
    assert student.get(ROOT+'/tasks?overdue=true').json()['total'] == 8
    assert student.get(ROOT+'/tasks?status=invalid').status_code == 422
    assert student.get(ROOT+'/tasks?page=0').status_code == 422


def test_task_workflow_review_conflict_and_no_score_write(harness):
    _, login = harness
    teacher, student = login('teacher'), login('student')
    task = growth(teacher)
    path = '/api/v1/tasks/'+task+'/transition'
    before=student.get(ROOT+'/overview').json()['history']
    detail=student.get(ROOT+'/tasks/'+task).json()
    sub=detail['submission']
    assert sub['studentId']=='p1'
    assert student.post(path,json=dict(action='开始任务',note='',expectedVersion=1)).status_code == 200
    assert student.post(path,json=dict(action='提交记录',note='过时版本',expectedVersion=1)).status_code == 409
    assert student.post(path,json=dict(action='提交记录',note='完成第一稿',expectedVersion=2)).status_code == 200
    assert teacher.post(path,json=dict(action='退回修改',note='请补充读后感',targetId=sub['id'],expectedVersion=3)).status_code == 200
    detail=student.get(ROOT+'/tasks/'+task).json()
    assert detail['submission']['reviewNote']=='请补充读后感'
    assert detail['submission']['status']=='已退回'
    assert student.post(path,json=dict(action='提交记录',note='补充完成',expectedVersion=4)).status_code == 200
    assert teacher.post(path,json=dict(action='审核通过',note='记录完整',targetId=sub['id'],expectedVersion=5)).status_code == 200
    assert student.get(ROOT+'/overview').json()['history']==before
    assert student.get(ROOT+'/tasks?status=已通过').json()['total']==1


def test_zero_missing_empty_and_binding_revoked(harness):
    engine,login=harness
    student=login('student')
    with Session(engine) as db:
        row=db.scalar(select(Assessment).where(Assessment.student_id=='p1',Assessment.wave_id=='w2'))
        row.score=0;row.subjects=[0,None,20,30,40,50]
        db.commit()
    history=student.get(ROOT+'/overview').json()['history']
    assert history[-1]['score']==0 and history[-1]['subjects'][:2]==[0,None]
    with Session(engine) as db:
        db.execute(delete(Assessment).where(Assessment.student_id=='p1'));db.commit()
    assert student.get(ROOT+'/overview').json()['history']==[]
    with Session(engine) as db:
        db.get(Student,'p1').school_id='s2';db.get(Student,'p1').class_id='c2';db.commit()
    for path in ['/overview','/tasks','/contact']:
        assert student.get(ROOT+path).status_code==404


def test_contact_read_status_disabled_teacher_and_multi_teacher(harness):
    engine,login=harness
    student=login('student')
    contact=student.get(ROOT+'/contact').json()
    assert contact['threadId']=='thread1' and contact['teacherName']=='老师' and contact['unread']==1
    with Session(engine) as db:
        assert db.get(Message,'message1').read_at is None
    assert student.post('/api/v1/threads/thread1/read').status_code==200
    assert student.get(ROOT+'/overview').json()['unread']==0
    with Session(engine) as db:
        db.get(User,'teacher').active=False;db.commit()
    contact=student.get(ROOT+'/contact').json()
    assert contact['threadId'] is None and contact['canCreate'] is False
    for method,path in [('get','/messages'),('post','/read')]:
        assert getattr(student,method)('/api/v1/threads/thread1'+path).status_code==409
    with Session(engine) as db:
        teacher=db.get(User,'teacher');teacher.active=True
        db.add(User(id='second',account='second',password_hash=teacher.password_hash,name='另一教师',role='teacher',school_id='s1',region_id='region'))
        db.flush();db.add(TeacherClass(user_id='second',class_id='c1'))
        db.execute(delete(Message));from app.models import Thread
        db.execute(delete(Thread));db.commit()
    contact=student.get(ROOT+'/contact').json()
    assert contact['teacherCount']==2 and contact['canCreate'] is False
    assert student.post('/api/v1/threads?studentId=p1').status_code==422
