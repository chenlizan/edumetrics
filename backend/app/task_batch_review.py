"""Atomic, permission-checked review of selected submissions in one growth task."""
from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session
from .collections import lock_for_transition
from .db import get_db
from .growth_review import apply_growth_review, ensure_growth_review
from .models import AuditLog, Student, Submission, TaskReviewBatch, User, utcnow
from .security import current_user, new_id, require_role
from .task_attachments import visible_task
from .waves import guard_write

router = APIRouter(prefix='/api/v1/tasks', tags=['task-batch-review'])


class ReviewTarget(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: str = Field(min_length=1, max_length=36)
    expectedVersion: int = Field(ge=1)


class BatchReviewInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    action: Literal['审核通过', '退回修改']
    note: str = Field(min_length=1, max_length=4000)
    expectedTaskVersion: int = Field(ge=1)
    requestId: UUID
    targets: list[ReviewTarget] = Field(min_length=1, max_length=50)

    @field_validator('targets')
    @classmethod
    def unique_targets(cls, rows):
        if len({r.id for r in rows}) != len(rows):
            raise ValueError('不能重复选择同一条记录')
        return rows


@router.post('/{task_id}/reviews/batch')
def batch_review(task_id: str, body: BatchReviewInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    from .main import submission_query
    require_role(user, 'teacher')
    task, _ = lock_for_transition(db, user, visible_task(db, user, task_id))
    expected = {r.id: r.expectedVersion for r in body.targets}
    rows = db.scalars(submission_query(db, user).where(Submission.task_id == task.id, Submission.id.in_(expected)).order_by(Submission.id).with_for_update().execution_options(populate_existing=True)).all()
    if len(rows) != len(expected):
        raise HTTPException(404, '部分记录不存在或已不在权限范围，本批未处理')
    for row in rows:
        guard_write(db, user, task.wave_id, school_id=task.school_id, student_id=row.student_id)
    payload = {'action': body.action, 'note': body.note, 'expectedTaskVersion': body.expectedTaskVersion,
               'targets': [{'id': ident, 'expectedVersion': expected[ident]} for ident in sorted(expected)]}
    previous = db.scalar(select(TaskReviewBatch).where(TaskReviewBatch.task_id == task.id, TaskReviewBatch.request_id == str(body.requestId)).with_for_update())
    if previous:
        if previous.actor_id != user.id or previous.payload != payload:
            raise HTTPException(409, '此请求编号已用于不同审核，本批未处理')
        return previous.result
    ensure_growth_review(task)
    if task.version != body.expectedTaskVersion:
        raise HTTPException(409, '任务要求或附件已变化，本批未处理；请刷新并重新选择')
    if any(row.status != '待审核' or row.version != expected[row.id] for row in rows):
        raise HTTPException(409, '部分记录状态或版本已变化，本批未处理；请刷新并重新选择')
    now = utcnow()
    for row in rows:
        apply_growth_review(row, body.action, body.note, now)
        db.add(AuditLog(id=new_id(), actor_id=user.id, action='submission.' + body.action, target_id=row.id))
    students = {s.id: s for s in db.scalars(select(Student).where(Student.id.in_([row.student_id for row in rows])))}
    result = {'requestId': str(body.requestId), 'action': body.action, 'count': len(rows), 'actorName': user.name,
              'items': [{'id': row.id, 'status': row.status, 'version': row.version,
                         'studentName': students[row.student_id].name if row.student_id in students else '历史提交对象',
                         'studentNo': students[row.student_id].student_no if row.student_id in students else '',
                         'submittedNote': row.note, 'attachments':(row.snapshot or {}).get('attachments', [])} for row in rows]}
    db.add(TaskReviewBatch(id=new_id(), task_id=task.id, actor_id=user.id, request_id=str(body.requestId), payload=payload, result=result, created_at=now))
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='teacher.tasks.batch-review', target_id=task.id))
    db.commit()
    return result
