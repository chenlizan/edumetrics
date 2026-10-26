"""Personal student views; writes use the existing task and message workflows."""
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import get_db
from .models import ClassRoom, Message, School, Submission, Task, TeacherClass, Thread, User
from .scopes import get_student
from .security import current_user, require_role
from .views import assessment_history, submission_row, task_row

router = APIRouter(prefix='/api/v1/student-portal', tags=['student-portal'])
STATES = ['待开始', '进行中', '待审核', '已退回', '已通过']
ACTIONABLE = ['待开始', '进行中', '已退回']


def student_user(user: User = Depends(current_user)):
    require_role(user, 'student')
    return user


def own_tasks(user):
    return select(Task, Submission).join(Submission, Submission.task_id == Task.id).where(
        Task.region_id == user.region_id, Task.school_id == user.school_id,
        Task.kind == 'growth', Submission.student_id == user.student_id)


def today():
    return datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat()


def task_item(task, sub, current_day):
    return dict(id=task.id, name=task.name, dueDate=task.due_date,
                status=sub.status, version=sub.version,
                overdue=bool(task.due_date and task.due_date < current_day and sub.status in ACTIONABLE))


def contact_data(db, user, student):
    teachers = db.scalars(select(User).join(TeacherClass, TeacherClass.user_id == User.id).where(
        TeacherClass.class_id == student.class_id, User.school_id == student.school_id,
        User.region_id == user.region_id, User.role == 'teacher', User.active.is_(True))).all()
    by_id = {t.id: t for t in teachers}
    thread = db.scalar(select(Thread).where(Thread.student_id == student.id))
    available = bool(thread and thread.teacher_id in by_id)
    unread = db.scalar(select(func.count()).select_from(Message).where(
        Message.thread_id == thread.id, Message.recipient_id == user.id, Message.read_at.is_(None))) if available else 0
    return dict(threadId=thread.id if available else None,
                teacherName=by_id[thread.teacher_id].name if available else None,
                unread=unread or 0, canCreate=len(teachers) == 1,
                reason='' if available else '尚未建立沟通会话' if not thread else '负责教师已变化或账号已停用',
                teacherCount=len(teachers))


@router.get('/contact')
def contact(user: User = Depends(student_user), db: Session = Depends(get_db)):
    student = get_student(db, user, user.student_id)
    return contact_data(db, user, student)


@router.get('/overview')
def overview(user: User = Depends(student_user), db: Session = Depends(get_db)):
    student = get_student(db, user, user.student_id)
    classroom, school = db.get(ClassRoom, student.class_id), db.get(School, student.school_id)
    current_day = today()
    counts = {s: 0 for s in STATES}
    rows = db.execute(own_tasks(user).order_by(Task.due_date, Task.id)).all()
    items = [task_item(t, s, current_day) for t, s in rows]
    for item in items:
        counts[item['status']] = counts.get(item['status'], 0) + 1
    connection = contact_data(db, user, student)
    return dict(student=dict(id=student.id, name=student.name, studentNo=student.student_no,
                             school=school.name, grade=classroom.grade, className=classroom.name),
                history=assessment_history(db, student.id), today=current_day,
                tasks=dict(total=len(items), counts=counts, overdue=sum(i['overdue'] for i in items),
                           recent=[i for i in items if i['status'] in ACTIONABLE][:5]),
                unread=connection['unread'])


@router.get('/tasks')
def tasks(q: str = Query('', max_length=100), status: str = '', overdue: bool = False,
          page: int = Query(1, ge=1), size: int = Query(8, ge=1, le=100),
          user: User = Depends(student_user), db: Session = Depends(get_db)):
    get_student(db, user, user.student_id)
    if status and status not in STATES:
        raise HTTPException(422, '无效任务状态')
    stmt = own_tasks(user)
    if q.strip():
        stmt = stmt.where(Task.name.contains(q.strip(), autoescape=True))
    if status:
        stmt = stmt.where(Submission.status == status)
    if overdue:
        stmt = stmt.where(Task.due_date != '', Task.due_date < today(), Submission.status.in_(ACTIONABLE))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(Task.created_at.desc(), Task.id).offset((page-1)*size).limit(size)).all()
    return dict(items=[task_item(t, s, today()) for t, s in rows], total=total, page=page, size=size)


@router.get('/tasks/{task_id}')
def task_detail(task_id: str, user: User = Depends(student_user), db: Session = Depends(get_db)):
    get_student(db, user, user.student_id)
    row = db.execute(own_tasks(user).where(Task.id == task_id)).first()
    if not row:
        raise HTTPException(404, '任务不存在或无权访问')
    return dict(task=task_row(db, row[0]), submission=submission_row(db, row[1]))
