"""Internal records; scope and redaction are enforced on every endpoint."""
import hashlib
import json
from datetime import date, datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, StudentRecord, StudentRecordEvent, User, utcnow
from .scopes import get_student
from .security import current_user, new_id, require_role

router = APIRouter(prefix='/api/v1/student-records', tags=['student-records'])


def today():
    return datetime.now(ZoneInfo('Asia/Shanghai')).date()


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Content(Input):
    kind: Literal['comment', 'followup']
    occurredOn: date
    dueDate: date | None = None
    body: str = Field(min_length=1, max_length=4000)

    @model_validator(mode='after')
    def valid_dates(self):
        if self.occurredOn > today():
            raise ValueError('记录日期不能晚于今天')
        if self.dueDate and (self.kind != 'followup' or self.dueDate < self.occurredOn):
            raise ValueError('仅跟进可设截止日，且不得早于记录日期')
        return self


class Create(Content):
    requestId: UUID


class Version(Input):
    expectedVersion: int = Field(ge=1)


class Edit(Content, Version):
    reason: str = Field(min_length=1, max_length=500)


class Complete(Version):
    result: str = Field(min_length=1, max_length=4000)


class Withdraw(Version):
    reason: str = Field(min_length=1, max_length=500)


def reader(user: User = Depends(current_user)):
    require_role(user, 'school', 'teacher')
    return user


def records_for(db, user, student_id):
    student = get_student(db, user, student_id)
    return select(StudentRecord).where(StudentRecord.student_id == student.id, StudentRecord.school_id == student.school_id, StudentRecord.region_id == user.region_id)


def record_for(db, user, record_id):
    r = db.get(StudentRecord, record_id)
    if not r:
        raise HTTPException(404, '记录不存在或无权访问')
    student = get_student(db, user, r.student_id)
    if r.school_id != student.school_id or r.region_id != user.region_id:
        raise HTTPException(404, '记录不存在或无权访问')
    return r


def snapshot(r):
    return dict(id=r.id, studentId=r.student_id, kind=r.kind, occurredOn=r.occurred_on.isoformat(), dueDate=r.due_date.isoformat() if r.due_date else None, body=r.body, result=r.result, state=r.state, progress=r.progress, withdrawalReason=r.withdrawal_reason, version=r.version)


def serialize(r, user, author):
    history = user.role == 'school' or user.id == r.author_id
    mutable = user.role == 'teacher' and user.id == r.author_id and r.state == 'active'
    result = snapshot(r)
    if r.state == 'withdrawn' and not history:
        for key in ('body', 'result', 'withdrawalReason'):
            result.pop(key)
    return dict(result, author=author, authorId=r.author_id, createdAt=r.created_at.isoformat()+'Z', updatedAt=r.updated_at.isoformat()+'Z', overdue=r.kind == 'followup' and r.progress == 'open' and r.state == 'active' and bool(r.due_date and r.due_date < today()), canEdit=mutable and (r.kind == 'comment' or r.progress == 'open'), canComplete=mutable and r.kind == 'followup' and r.progress == 'open', canWithdraw=mutable, canViewHistory=history)


def output(db, r, user):
    return serialize(r, user, db.get(User, r.author_id).name)


def event(db, r, user, action, reason=''):
    db.add(StudentRecordEvent(id=new_id(), record_id=r.id, actor_id=user.id, action=action, reason=reason, version=r.version, snapshot=snapshot(r)))
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='student_record.'+action, target_id=r.id))


@router.get('/students/{student_id}/summary')
def summary(student_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    require_role(user, 'bureau', 'school', 'teacher')
    q = records_for(db, user, student_id).where(StudentRecord.state == 'active')
    groups = db.execute(q.with_only_columns(StudentRecord.kind, StudentRecord.progress, func.count()).group_by(StudentRecord.kind, StudentRecord.progress)).all()
    counts = {(k, p): n for k, p, n in groups}
    latest_date = db.scalar(q.with_only_columns(func.max(StudentRecord.occurred_on)))
    result = dict(total=sum(counts.values()), comments=sum(n for (k, _), n in counts.items() if k == 'comment'), followups=sum(n for (k, _), n in counts.items() if k == 'followup'), open=counts.get(('followup','open'),0), done=counts.get(('followup','done'),0), latestDate=latest_date.isoformat() if latest_date else None)
    if user.role != 'bureau':
        latest = db.scalar(q.order_by(StudentRecord.occurred_on.desc(), StudentRecord.created_at.desc(), StudentRecord.id.desc()).limit(1))
        result['latest'] = output(db, latest, user) if latest else None
    return result


@router.get('/students/{student_id}')
def listing(student_id: str, page: int = Query(1, ge=1), db: Session = Depends(get_db), user: User = Depends(reader)):
    q = records_for(db, user, student_id)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.execute(q.add_columns(User.name).join(User, User.id == StudentRecord.author_id).order_by(StudentRecord.occurred_on.desc(), StudentRecord.created_at.desc(), StudentRecord.id.desc()).offset((page-1)*5).limit(5))
    return dict(items=[serialize(r,user,name) for r,name in rows], total=total, page=page, size=5)


@router.post('/students/{student_id}', status_code=201)
def create(student_id: str, payload: Create, db: Session = Depends(get_db), user: User = Depends(reader)):
    require_role(user, 'teacher')
    student = get_student(db, user, student_id)
    digest = hashlib.sha256(json.dumps(dict(studentId=student_id, **payload.model_dump(mode='json', exclude={'requestId'})), sort_keys=True).encode()).hexdigest()
    def previous():
        r = db.scalar(select(StudentRecord).where(StudentRecord.author_id == user.id, StudentRecord.request_id == str(payload.requestId)))
        if r:
            record_for(db, user, r.id)
            if r.request_hash != digest:
                raise HTTPException(409, '该提交编号已用于其他内容，请重新新建记录')
        return r
    r = previous()
    if r:
        return output(db, r, user)
    r = StudentRecord(id=new_id(), student_id=student.id, school_id=student.school_id, region_id=user.region_id, author_id=user.id, request_id=str(payload.requestId), request_hash=digest, kind=payload.kind, occurred_on=payload.occurredOn, due_date=payload.dueDate, body=payload.body)
    db.add(r)
    try:
        db.flush()
        event(db, r, user, 'create')
        db.commit()
    except IntegrityError:
        db.rollback()
        r = previous()
        if not r:
            raise
    return output(db, r, user)


@router.get('/{record_id}')
def detail(record_id: str, db: Session = Depends(get_db), user: User = Depends(reader)):
    return output(db, record_for(db,user,record_id), user)


@router.get('/{record_id}/history')
def history(record_id: str, page: int = Query(1, ge=1), db: Session = Depends(get_db), user: User = Depends(reader)):
    r = record_for(db,user,record_id)
    if user.role != 'school' and user.id != r.author_id:
        raise HTTPException(403, '仅作者及学校管理员可查看版本历史')
    q = select(StudentRecordEvent).where(StudentRecordEvent.record_id == r.id)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.execute(q.add_columns(User.name).join(User, User.id == StudentRecordEvent.actor_id).order_by(StudentRecordEvent.version.desc()).offset((page-1)*5).limit(5))
    return dict(items=[dict(id=e.id, action=e.action, reason=e.reason, version=e.version, snapshot=e.snapshot, actor=name, createdAt=e.created_at.isoformat()+'Z') for e,name in rows],total=total,page=page,size=5)


def mutate(db, user, record_id, payload, action):
    require_role(user, 'teacher')
    r = record_for(db,user,record_id)
    if r.author_id != user.id:
        raise HTTPException(403, '只能维护本人创建的记录')
    if r.version != payload.expectedVersion or r.state != 'active' or (action != 'withdraw' and r.kind == 'followup' and r.progress == 'done'):
        raise HTTPException(409, '记录已变更或不可执行该操作，请核对最新版本')
    values = dict(version=r.version+1, updated_at=utcnow())
    if action == 'edit':
        if payload.kind != r.kind:
            raise HTTPException(422, '记录类型不可修改')
        values.update(body=payload.body, occurred_on=payload.occurredOn, due_date=payload.dueDate)
    elif action == 'complete':
        if r.kind != 'followup':
            raise HTTPException(422, '只有成长跟进可标记完成')
        values.update(progress='done', result=payload.result)
    else:
        values.update(state='withdrawn', withdrawal_reason=payload.reason)
    # Conditional UPDATE provides an atomic version check on both SQLite and MySQL.
    changed = db.execute(update(StudentRecord).where(StudentRecord.id == r.id, StudentRecord.version == payload.expectedVersion, StudentRecord.state == 'active').values(**values), execution_options={'synchronize_session': False})
    if changed.rowcount != 1:
        db.rollback()
        raise HTTPException(409, '记录已变更，请核对最新版本')
    db.refresh(r)
    event(db,r,user,action,getattr(payload,'reason',''))
    db.commit()
    return output(db,r,user)


@router.patch('/{record_id}')
def edit(record_id: str, payload: Edit, db: Session = Depends(get_db), user: User = Depends(reader)):
    return mutate(db,user,record_id,payload,'edit')


@router.post('/{record_id}/complete')
def complete(record_id: str, payload: Complete, db: Session = Depends(get_db), user: User = Depends(reader)):
    return mutate(db,user,record_id,payload,'complete')


@router.post('/{record_id}/withdraw')
def withdraw(record_id: str, payload: Withdraw, db: Session = Depends(get_db), user: User = Depends(reader)):
    return mutate(db,user,record_id,payload,'withdraw')
