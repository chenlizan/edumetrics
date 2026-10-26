"""Student-owned notes. No management view and no assessment writeback."""
from datetime import date
from hashlib import sha256
import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import PersonalGrowthEntry as Entry, PersonalGrowthAttachment as Attachment, User, utcnow
from .scopes import get_student
from .student_portal import student_user, today

router = APIRouter(prefix="/api/v1/student-portal", tags=["personal-growth"])

Category = Literal['思想品德', '学业能力', '实践创新', '身心健康', '人文素养', '社会责任', '其他']


class EntryFields(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    kind: Literal['reflection', 'activity']
    title: str = Field(min_length=1, max_length=100)
    occurredOn: str
    category: Category
    body: str = Field(min_length=1, max_length=4000)

    @field_validator('occurredOn')
    @classmethod
    def valid_date(cls, value):
        try:
            parsed = date.fromisoformat(value)
        except ValueError:
            raise ValueError('请输入有效日期')
        if parsed.isoformat() != value or value > today():
            raise ValueError('日期须为YYYY-MM-DD且不能晚于今天')
        return value


class CreateEntry(EntryFields):
    id: UUID


class UpdateEntry(EntryFields):
    expectedVersion: int = Field(ge=1)


def scope(user):
    return (Entry.owner_id == user.id, Entry.student_id == user.student_id)


def get_entry(db, user, entry_id, include_deleted=False):
    get_student(db, user, user.student_id)
    stmt = select(Entry).where(Entry.id == entry_id, *scope(user))
    if not include_deleted:
        stmt = stmt.where(Entry.deleted.is_(False))
    entry = db.scalar(stmt)
    if not entry:
        raise HTTPException(404, '记录不存在或无权访问')
    return entry


def serialize(entry):
    return dict(id=entry.id, kind=entry.kind, title=entry.title, occurredOn=entry.occurred_on,
                category=entry.category, body=entry.body, version=entry.version,
                attachmentCount=entry.attachment_count, createdAt=entry.created_at.isoformat()+'Z', updatedAt=entry.updated_at.isoformat()+'Z')


def fields(payload):
    return dict(kind=payload.kind, title=payload.title, occurred_on=payload.occurredOn,
                category=payload.category, body=payload.body)


@router.get('/entries')
def entries(kind: Literal['', 'reflection', 'activity'] = '', q: str = Query('', max_length=100),
            page: int = Query(1, ge=1), size: int = Query(8, ge=1, le=100),
            user: User = Depends(student_user), db: Session = Depends(get_db)):
    get_student(db, user, user.student_id)
    base = select(Entry).where(*scope(user), Entry.deleted.is_(False))
    counts = dict(db.execute(select(Entry.kind, func.count()).where(*scope(user), Entry.deleted.is_(False)).group_by(Entry.kind)).all())
    if kind:
        base = base.where(Entry.kind == kind)
    if q.strip():
        base = base.where(Entry.title.contains(q.strip(), autoescape=True))
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.scalars(base.order_by(Entry.occurred_on.desc(), Entry.created_at.desc(), Entry.id.desc()).offset((page-1)*size).limit(size)).all()
    return dict(items=[serialize(row) for row in rows], total=total, page=page, size=size, counts=counts, today=today())


@router.get('/entries/{entry_id}')
def detail(entry_id: str, user: User = Depends(student_user), db: Session = Depends(get_db)):
    return serialize(get_entry(db, user, entry_id))


@router.post('/entries', status_code=201)
def create(payload: CreateEntry, user: User = Depends(student_user), db: Session = Depends(get_db)):
    get_student(db, user, user.student_id)
    values = fields(payload)
    digest = sha256(json.dumps(values, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    entry_id = str(payload.id)

    def replay():
        old = get_entry(db, user, entry_id, include_deleted=True)
        if old.deleted or old.initial_hash != digest:
            raise HTTPException(409, '该创建请求已使用，请重新新建记录')
        return serialize(old)

    if db.get(Entry, entry_id):
        return replay()
    entry = Entry(id=entry_id, owner_id=user.id, student_id=user.student_id, initial_hash=digest, **values)
    db.add(entry)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return replay()
    db.refresh(entry)
    return serialize(entry)


@router.patch('/entries/{entry_id}')
def edit(entry_id: str, payload: UpdateEntry, user: User = Depends(student_user), db: Session = Depends(get_db)):
    get_entry(db, user, entry_id)
    result = db.execute(update(Entry).where(Entry.id == entry_id, *scope(user), Entry.deleted.is_(False),
        Entry.version == payload.expectedVersion).values(**fields(payload), version=Entry.version+1, updated_at=utcnow()))
    if not result.rowcount:
        db.rollback()
        raise HTTPException(409, '记录已被修改，请载入最新记录后重试')
    db.commit()
    return serialize(get_entry(db, user, entry_id))


@router.delete('/entries/{entry_id}')
def remove(entry_id: str, expectedVersion: int = Query(..., ge=1),
           user: User = Depends(student_user), db: Session = Depends(get_db)):
    entry = get_entry(db, user, entry_id, include_deleted=True)
    if entry.deleted and entry.version == expectedVersion+1:
        return dict(deleted=True)
    result = db.execute(update(Entry).where(Entry.id == entry_id, *scope(user), Entry.deleted.is_(False),
        Entry.version == expectedVersion).values(deleted=True, title='', body='', category='其他', attachment_count=0,
        version=Entry.version+1, updated_at=utcnow()))
    if not result.rowcount:
        db.rollback()
        raise HTTPException(409, '记录已变化，请刷新后重试删除')
    db.execute(update(Attachment).where(Attachment.entry_id == entry_id).values(deleted=True, filename='', media_type='', size=0, content=b''))
    db.commit()
    return dict(deleted=True)
