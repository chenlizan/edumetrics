"""Shared current class configuration, scoped to each teacher's assignments."""
import hashlib
import json
from datetime import date, datetime
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, ClassManagement, ClassManagementEvent, ClassRoom, Student, User, utcnow
from .scopes import get_class, students_query
from .security import new_id
from .teacher_scope import teacher_user

router = APIRouter(prefix='/api/v1/class-management', tags=['class-management'])


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Version(Input):
    expectedVersion: int = Field(ge=0)
    rosterToken: str = Field(min_length=64, max_length=64)
    requestId: UUID
    reason: str = Field(min_length=1, max_length=300)


class Profile(Input):
    foundedOn: date | None = None
    motto: str = Field(default='', max_length=100)
    description: str = Field(default='', max_length=1000)

    @model_validator(mode='after')
    def dates(self):
        if self.foundedOn and self.foundedOn > datetime.now(ZoneInfo('Asia/Shanghai')).date():
            raise ValueError('建班日期不能晚于今天')
        return self


class ProfileSave(Version):
    profile: Profile


class Group(Input):
    id: UUID
    name: str = Field(min_length=1, max_length=30)
    studentIds: list[str] = Field(max_length=2000)


class GroupsSave(Version):
    groups: list[Group] = Field(max_length=20)

    @model_validator(mode='after')
    def unique(self):
        names = [g.name.casefold() for g in self.groups]
        ids = [g.id for g in self.groups]
        students = [s for g in self.groups for s in g.studentIds]
        if len(names) != len(set(names)) or len(ids) != len(set(ids)):
            raise ValueError('小组名称和编号不可重复')
        if len(students) != len(set(students)):
            raise ValueError('每名学生最多加入一个学习小组')
        return self


class Seat(Input):
    studentId: str = Field(min_length=1, max_length=36)
    row: int = Field(ge=1, le=12, strict=True)
    column: int = Field(ge=1, le=12, strict=True)


class Seats(Input):
    rows: int = Field(ge=1, le=12, strict=True)
    columns: int = Field(ge=1, le=12, strict=True)
    assignments: list[Seat] = Field(max_length=144)

    @model_validator(mode='after')
    def unique(self):
        positions = [(a.row,a.column) for a in self.assignments]
        students = [a.studentId for a in self.assignments]
        if len(positions) != len(set(positions)) or len(students) != len(set(students)):
            raise ValueError('一人一座，每个座位只能安排一人')
        if any(a.row > self.rows or a.column > self.columns for a in self.assignments):
            raise ValueError('座位超出当前排数或列数')
        return self


class SeatsSave(Version):
    seats: Seats


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def roster(db, user, classroom, lock=False):
    query = students_query(db,user).where(Student.class_id == classroom.id, Student.school_id == classroom.school_id).order_by(Student.student_no, Student.id)
    return list(db.scalars(query.with_for_update() if lock else query))


def roster_token(rows):
    return digest(sorted(r.id for r in rows))


def effective(config, ids):
    profile = config.profile if config else dict(foundedOn=None, motto='', description='')
    groups = [dict(g, studentIds=[s for s in g['studentIds'] if s in ids]) for g in (config.groups if config else [])]
    seats = config.seats if config else {}
    seats = dict(rows=seats.get('rows',0), columns=seats.get('columns',0), assignments=[a for a in seats.get('assignments',[]) if a['studentId'] in ids])
    return dict(profile=profile, groups=groups, seats=seats)


def result(db, user, classroom, rows=None):
    config = db.get(ClassManagement,classroom.id)
    if config and config.school_id != classroom.school_id:
        raise HTTPException(404,'班级配置不属于当前学校')
    rows = roster(db,user,classroom) if rows is None else rows
    return dict(classId=classroom.id, className=classroom.name, version=config.version if config else 0, rosterToken=roster_token(rows), updatedAt=config.updated_at.isoformat()+'Z' if config else None,
        students=[dict(id=r.id,name=r.name,studentNo=r.student_no,risk=r.risk) for r in rows], **effective(config,{r.id for r in rows}))


def assignments(db, class_id):
    """Caller must already have scoped the class and student query."""
    config = db.get(ClassManagement,class_id) if class_id else None
    if config and config.school_id != db.get(ClassRoom,class_id).school_id:
        config = None
    groups = config.groups if config else []
    seats = config.seats if config else {}
    group_map = {sid:dict(groupId=g['id'],groupName=g['name']) for g in groups for sid in g['studentIds']}
    seat_map = {a['studentId']:dict(seatNo=(a['row']-1)*seats['columns']+a['column'],seatLabel=f"{a['row']}排{a['column']}座") for a in seats.get('assignments',[])}
    return groups, group_map, seat_map


@router.get('/{class_id}')
def get_management(class_id: str, db: Session = Depends(get_db), user: User = Depends(teacher_user)):
    return result(db,user,get_class(db,user,class_id))


@router.get('/{class_id}/events')
def events(class_id: str, page: int = Query(1,ge=1), db: Session = Depends(get_db), user: User = Depends(teacher_user)):
    return events_for_class(db, user, class_id, page)


def events_for_class(db, user, class_id, page):
    classroom=get_class(db,user,class_id)
    result(db,user,classroom)  # Includes origin-school check; snapshots are never returned.
    query=select(ClassManagementEvent).where(ClassManagementEvent.class_id==class_id)
    total=db.scalar(select(func.count()).select_from(query.subquery()))
    rows=db.execute(query.add_columns(User.name).join(User,User.id==ClassManagementEvent.actor_id).order_by(ClassManagementEvent.version.desc()).offset((page-1)*10).limit(10))
    return dict(items=[dict(id=e.id,action=e.action,reason=e.reason,version=e.version,actor=name,createdAt=e.created_at.isoformat()+'Z') for e,name in rows],page=page,size=10,total=total)


def save(db,user,class_id,payload,action):
    classroom=get_class(db,user,class_id)
    # Serialize writers, including first-time configuration creation, on the existing class.
    db.scalar(select(ClassRoom).where(ClassRoom.id==class_id).with_for_update())
    rows=roster(db,user,classroom,lock=True)
    hashed=digest(dict(action=action,**payload.model_dump(mode='json')))
    previous=db.scalar(select(ClassManagementEvent).where(ClassManagementEvent.class_id==class_id,ClassManagementEvent.request_id==str(payload.requestId)).with_for_update())
    db.scalar(select(ClassManagement).where(ClassManagement.class_id==class_id).with_for_update().execution_options(populate_existing=True))
    if previous:
        if previous.actor_id!=user.id or previous.request_hash!=hashed:
            raise HTTPException(409,'该提交编号已用于其他内容，请核对已保存配置')
        return result(db,user,classroom,rows)
    current=result(db,user,classroom,rows)
    if current['version']!=payload.expectedVersion or current['rosterToken']!=payload.rosterToken:
        raise HTTPException(409,'班级配置或学生名册已变化，请核对最新数据后重新提交')
    valid_ids={r.id for r in rows}
    values={k:current[k] for k in ('profile','groups','seats')}
    if action=='profile':
        values['profile']=payload.profile.model_dump(mode='json')
    elif action=='groups':
        values['groups']=[g.model_dump(mode='json') for g in payload.groups]
        if any(s not in valid_ids for g in payload.groups for s in g.studentIds):
            raise HTTPException(422,'小组成员必须属于当前班级名册')
    else:
        values['seats']=payload.seats.model_dump(mode='json')
        if any(a.studentId not in valid_ids for a in payload.seats.assignments):
            raise HTTPException(422,'座位只能安排当前班级学生')
    version=current['version']+1
    try:
        if current['version']==0:
            db.add(ClassManagement(class_id=class_id,school_id=classroom.school_id,version=version,**values))
            db.flush()
        else:
            changed=db.execute(update(ClassManagement).where(ClassManagement.class_id==class_id,ClassManagement.version==payload.expectedVersion).values(**values,version=version,updated_at=utcnow()),execution_options={'synchronize_session':False})
            if changed.rowcount!=1:
                raise HTTPException(409,'班级配置已变化，请核对最新数据')
        db.add(ClassManagementEvent(id=new_id(),class_id=class_id,actor_id=user.id,request_id=str(payload.requestId),request_hash=hashed,action=action,reason=payload.reason,version=version,snapshot=values))
        db.add(AuditLog(id=new_id(),actor_id=user.id,action='class_management.'+action,target_id=class_id))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409,'班级配置已变化，请核对最新数据')
    db.expire_all()
    return result(db,user,classroom)


@router.put('/{class_id}/profile')
def save_profile(class_id: str, payload: ProfileSave, db: Session = Depends(get_db), user: User = Depends(teacher_user)):
    return save(db,user,class_id,payload,'profile')


@router.put('/{class_id}/groups')
def save_groups(class_id: str, payload: GroupsSave, db: Session = Depends(get_db), user: User = Depends(teacher_user)):
    return save(db,user,class_id,payload,'groups')


@router.put('/{class_id}/seats')
def save_seats(class_id: str, payload: SeatsSave, db: Session = Depends(get_db), user: User = Depends(teacher_user)):
    return save(db,user,class_id,payload,'seats')
