"""Capture and read individual growth review snapshots under existing task scope."""
from typing import Literal
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from .db import get_db
from .models import Student, Submission, TaskReviewEvent, User
from .security import current_user, new_id, require_role
from .task_attachments import visible_task

router = APIRouter(prefix='/api/v1/tasks', tags=['task-individual-review'])


def record_individual_review(db, user, task, row, action):
    # Called only after a successful single-review transition, before its commit.
    student = db.get(Student, row.student_id)
    db.add(TaskReviewEvent(id=new_id(), task_id=task.id, submission_id=row.id,
        actor_id=user.id, action=action, version=row.version, created_at=row.reviewed_at,
        snapshot={'actor':user.name, 'name':student.name if student else '历史提交对象',
                  'studentNo':student.student_no if student else '', 'submittedNote':row.note, 'attachments':(row.snapshot or {}).get('attachments', []),
                  'note':row.review_note, 'status':row.status, 'taskVersion':task.version,
                  'submittedVersion':row.version-1, 'version':row.version}))


@router.get('/{task_id}/reviews/individual')
def history(task_id: str, page: int = Query(1, ge=1), action: Literal['', '审核通过', '退回修改'] = '',
            user: User = Depends(current_user), db: Session = Depends(get_db)):
    from .main import submission_query
    require_role(user, 'teacher', 'school', 'bureau')
    visible_task(db, user, task_id)
    permitted = submission_query(db, user).where(Submission.task_id == task_id).with_only_columns(Submission.id)
    query = select(TaskReviewEvent).where(TaskReviewEvent.task_id == task_id, TaskReviewEvent.submission_id.in_(permitted))
    if action:
        query = query.where(TaskReviewEvent.action == action)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(TaskReviewEvent.created_at.desc(), TaskReviewEvent.id.desc()).offset((page-1)*5).limit(5)).all()
    return {'page':page, 'size':5, 'total':total, 'items':[
        {'id':r.id, 'submissionId':r.submission_id, 'action':r.action, 'createdAt':r.created_at.isoformat()+'Z', **r.snapshot} for r in rows]}
