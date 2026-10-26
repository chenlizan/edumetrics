"""Versioned edits to published teacher tasks; submissions are never rewritten."""
from datetime import date, datetime
from zoneinfo import ZoneInfo
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .collections import lock_for_transition
from .db import get_db
from .models import AuditLog, Submission, Task, TaskEditEvent, User, Wave
from .security import current_user, new_id, require_role
from .scopes import class_ids
from .waves import wave_scope
from .task_attachments import visible_task
from .views import task_row

router = APIRouter(prefix='/api/v1/tasks', tags=['task-editing'])


class TaskEditInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=180)
    note: str = Field(min_length=1, max_length=4000)
    dueDate: str = Field(pattern=r'^\d{4}-\d{2}-\d{2}$')
    reason: str = Field(min_length=1, max_length=1000)
    expectedVersion: int = Field(ge=1)
    requestId: UUID

    @field_validator('dueDate')
    @classmethod
    def valid_date(cls, value):
        date.fromisoformat(value)
        return value


def snapshot(task):
    return dict(name=task.name, note=task.note, dueDate=task.due_date)


def unavailable(db, task, user, *, locked=False):
    if task.kind not in ('growth', 'work') or task.collection_id:
        return '只有成长任务和班级事务支持发布后编辑'
    if task.status in ('已完成', '已关闭', '草稿'):
        return '当前任务已结束或尚未发布，不能编辑'
    if task.wave_id:
        wave = db.get(Wave, task.wave_id)
        if not wave or wave.status != '已发布':
            return '波次未发布或已关闭，不能编辑'
        if not db.scalar(wave_scope(user).where(Wave.id == task.wave_id)):
            return '波次不在当前权限范围，不能编辑'
    if task.kind == 'growth':
        query = select(Submission.status).where(Submission.task_id == task.id)
        # A current read after the task lock also sees an approval committed by a competing writer.
        statuses = db.scalars(query.with_for_update() if locked else query).all()
        if statuses and all(s == '已通过' for s in statuses):
            return '全部成长记录已通过，任务已完成，不能编辑'
    return ''


@router.get('/{task_id}/editing')
def editing(task_id: str, page: int = Query(1, ge=1), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'teacher', 'school', 'bureau')
    task = visible_task(db, user, task_id)
    if user.role == 'teacher' and task.class_id not in class_ids(db, user):
        raise HTTPException(404, '任务不在当前负责班级范围')
    query = select(TaskEditEvent).where(TaskEditEvent.task_id == task.id)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    events = db.execute(select(TaskEditEvent, User.name).join(User, User.id == TaskEditEvent.actor_id).where(TaskEditEvent.task_id == task.id).order_by(TaskEditEvent.version.desc()).offset((page - 1) * 5).limit(5)).all()
    reason = unavailable(db, task, user) if user.role == 'teacher' else '当前角色仅可查看修改记录'
    return {'task': task_row(db, task), 'editable': not reason, 'disabledReason': reason, 'total': total, 'page': page, 'size': 5,
            'items': [{'id': e.id, 'actor': actor, 'reason': e.reason, 'before': e.before, 'after': e.after, 'version': e.version, 'createdAt': e.created_at.isoformat() + 'Z'} for e, actor in events]}


@router.patch('/{task_id}')
def edit(task_id: str, body: TaskEditInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'teacher')
    task = visible_task(db, user, task_id)
    if user.role == 'teacher' and task.class_id not in class_ids(db, user):
        raise HTTPException(404, '任务不在当前负责班级范围')
    task, _ = lock_for_transition(db, user, task)
    after = dict(name=body.name, note=body.note, dueDate=body.dueDate)
    event = db.scalar(select(TaskEditEvent).where(TaskEditEvent.task_id == task.id, TaskEditEvent.request_id == str(body.requestId)).with_for_update())
    if event:
        if event.actor_id != user.id or event.after != after or event.reason != body.reason or event.version != body.expectedVersion + 1:
            raise HTTPException(409, '相同请求编号已提交不同修改，请核对最新任务')
        return {'task': task_row(db, task), 'savedVersion': event.version}
    reason = unavailable(db, task, user, locked=True)
    if reason:
        raise HTTPException(409, reason)
    if task.version != body.expectedVersion:
        raise HTTPException(409, '任务已变化，草稿已保留，请核对最新任务后重试')
    if body.dueDate != task.due_date and date.fromisoformat(body.dueDate) < datetime.now(ZoneInfo('Asia/Shanghai')).date():
        raise HTTPException(422, '新的截止日期不能早于今天（上海时间）')
    before = snapshot(task)
    if before == after:
        raise HTTPException(422, '任务内容没有变化，无需保存')
    task.name, task.note, task.due_date = body.name, body.note, body.dueDate
    task.version += 1
    db.add(TaskEditEvent(id=new_id(), task_id=task.id, actor_id=user.id, request_id=str(body.requestId), reason=body.reason, before=before, after=after, version=task.version))
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='teacher.tasks.edit', target_id=task.id))
    db.commit()
    return {'task': task_row(db, task), 'savedVersion': task.version}
