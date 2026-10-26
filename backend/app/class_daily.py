"""Teacher-maintained daily attendance and classroom performance records."""
import hashlib
import json
import csv
import io
from datetime import date, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .class_management import roster_token
from .db import get_db
from .exports import safe_cell
from .models import AuditLog, ClassDailyBatch, ClassDailyRecord, ClassRoom, Student, User, utcnow
from .scopes import get_class, students_query
from .security import new_id
from .teacher_scope import teacher_user

router = APIRouter(prefix='/api/v1/class-management', tags=['class-daily'])
ATTENDANCE = ('出勤', '迟到', '请假', '缺勤', '未记录')


def shanghai_today() -> date:
    from datetime import datetime
    return datetime.now(ZoneInfo('Asia/Shanghai')).date()


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class DailyItem(Input):
    studentId: str = Field(min_length=1, max_length=36)
    attendance: Literal['出勤', '迟到', '请假', '缺勤', '未记录'] = '未记录'
    performance: int | None = Field(default=None, ge=1, le=5)
    note: str = Field(default='', max_length=300)


class DailySave(Input):
    recordDate: date
    expectedVersion: int = Field(ge=0)
    rosterToken: str = Field(min_length=64, max_length=64)
    requestId: UUID
    records: list[DailyItem] = Field(max_length=2000)

    @model_validator(mode='after')
    def validate_date_and_students(self):
        if self.recordDate > shanghai_today():
            raise ValueError('不能记录未来日期')
        ids = [item.studentId for item in self.records]
        if len(ids) != len(set(ids)):
            raise ValueError('每名学生只能有一条记录')
        return self


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def scoped_roster(db: Session, user: User, classroom: ClassRoom, lock=False):
    q = students_query(db, user).where(Student.class_id == classroom.id, Student.school_id == classroom.school_id).order_by(Student.student_no, Student.id)
    return list(db.scalars(q.with_for_update() if lock else q))


def state(db: Session, user: User, classroom: ClassRoom, record_date: date, rows=None):
    rows = scoped_roster(db, user, classroom) if rows is None else rows
    batch = db.get(ClassDailyBatch, (classroom.id, record_date))
    if batch and batch.school_id != classroom.school_id:
        raise HTTPException(404, '日常记录不属于当前学校')
    saved = {r.student_id: r for r in db.scalars(select(ClassDailyRecord).where(ClassDailyRecord.class_id == classroom.id, ClassDailyRecord.school_id == classroom.school_id, ClassDailyRecord.record_date == record_date))}
    items = []
    for student in rows:
        record = saved.get(student.id)
        items.append(dict(studentId=student.id, name=student.name, studentNo=student.student_no,
                          attendance=record.attendance if record else '未记录',
                          performance=record.performance if record else None,
                          note=record.note if record else ''))
    return dict(classId=classroom.id, recordDate=record_date.isoformat(), version=batch.version if batch else 0,
                rosterToken=roster_token(rows), items=items, summary=summarize(items))


def summarize(items):
    recorded = [x for x in items if x['attendance'] != '未记录']
    present = sum(x['attendance'] in ('出勤', '迟到') for x in recorded)
    performance = [x['performance'] for x in items if x['performance'] is not None]
    return dict(total=len(items), recorded=len(recorded), present=present,
                attendanceRate=round(present * 100 / len(recorded), 1) if recorded else None,
                performanceAverage=round(sum(performance) / len(performance), 2) if performance else None,
                performanceCount=len(performance))


def summary_for_class(db: Session, user: User, classroom: ClassRoom, days=7):
    end = shanghai_today()
    start = end - timedelta(days=max(1, days) - 1)
    ids = select(Student.id).where(Student.class_id == classroom.id, Student.school_id == classroom.school_id)
    rows = db.scalars(select(ClassDailyRecord).where(ClassDailyRecord.class_id == classroom.id, ClassDailyRecord.school_id == classroom.school_id,
                                                       ClassDailyRecord.student_id.in_(ids),
                                                       ClassDailyRecord.record_date.between(start, end))).all()
    recorded = [r for r in rows if r.attendance != '未记录']
    present = sum(r.attendance in ('出勤', '迟到') for r in recorded)
    performance = [r.performance for r in rows if r.performance is not None]
    return dict(startDate=start.isoformat(), endDate=end.isoformat(), days=days,
                recordedDays=len({r.record_date for r in rows if r.attendance != '未记录' or r.performance is not None}),
                recorded=len(recorded), present=present,
                attendanceRate=round(present * 100 / len(recorded), 1) if recorded else None,
                performanceAverage=round(sum(performance) / len(performance), 2) if performance else None,
                performanceCount=len(performance))


def trend_for_class(db: Session, user: User, classroom: ClassRoom, days=14, end_date=None):
    end = end_date or shanghai_today()
    start = end - timedelta(days=max(1, days) - 1)
    ids = select(Student.id).where(Student.class_id == classroom.id, Student.school_id == classroom.school_id)
    records = db.scalars(select(ClassDailyRecord).where(ClassDailyRecord.class_id == classroom.id, ClassDailyRecord.school_id == classroom.school_id,
                                                          ClassDailyRecord.student_id.in_(ids),
                                                          ClassDailyRecord.record_date.between(start, end))).all()
    grouped = {}
    for record in records:
        grouped.setdefault(record.record_date, []).append(record)
    items = []
    for offset in range(max(1, days)):
        current = start + timedelta(days=offset)
        rows = grouped.get(current, [])
        recorded = [row for row in rows if row.attendance != '未记录']
        present = sum(row.attendance in ('出勤', '迟到') for row in recorded)
        performance = [row.performance for row in rows if row.performance is not None]
        items.append(dict(recordDate=current.isoformat(), recorded=len(recorded),
                          attendanceRate=round(present * 100 / len(recorded), 1) if recorded else None,
                          performanceAverage=round(sum(performance) / len(performance), 2) if performance else None,
                          performanceCount=len(performance)))
    return dict(startDate=start.isoformat(), endDate=end.isoformat(), days=max(1, days), items=items)


@router.get('/{class_id}/daily')
def get_daily(class_id: str, recordDate: date = Query(...), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    if recordDate > shanghai_today():
        raise HTTPException(422, '不能查看未来日期')
    return state(db, user, get_class(db, user, class_id), recordDate)


@router.get('/{class_id}/daily/summary')
def get_daily_summary(class_id: str, days: int = Query(7, ge=1, le=31), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    return summary_for_class(db, user, get_class(db, user, class_id), days)


@router.get('/{class_id}/daily/trend')
def get_daily_trend(class_id: str, days: int = Query(14, ge=1, le=31), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    return trend_for_class(db, user, get_class(db, user, class_id), days)


@router.get('/{class_id}/daily/export.csv')
def export_daily(class_id: str, days: int = Query(31, ge=1, le=31), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    classroom = get_class(db, user, class_id)
    trend = trend_for_class(db, user, classroom, days)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(['日期', '已记录出勤人数', '出勤率', '课堂表现均分', '课堂表现评分数'])
    for row in trend['items']:
        writer.writerow([safe_cell(row['recordDate']), safe_cell(row['recorded']), safe_cell(row['attendanceRate']),
                         safe_cell(row['performanceAverage']), safe_cell(row['performanceCount'])])
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='class_management.daily.export', target_id=class_id))
    db.commit()
    return Response('\ufeff' + output.getvalue(), media_type='text/csv; charset=utf-8',
                    headers={'Content-Disposition': 'attachment; filename="class-daily-trend.csv"'})


@router.put('/{class_id}/daily')
def save_daily(class_id: str, payload: DailySave, user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    classroom = get_class(db, user, class_id)
    db.scalar(select(ClassRoom).where(ClassRoom.id == class_id).with_for_update())
    rows = scoped_roster(db, user, classroom, lock=True)
    valid_ids = {r.id for r in rows}
    if {item.studentId for item in payload.records} != valid_ids:
        raise HTTPException(422, '记录必须覆盖当前班级全部学生')
    hashed = digest(payload.model_dump(mode='json'))
    existing_request = db.scalar(select(ClassDailyBatch).where(ClassDailyBatch.class_id == class_id,
                                                                ClassDailyBatch.request_id == str(payload.requestId)).with_for_update())
    if existing_request:
        if existing_request.actor_id != user.id or existing_request.request_hash != hashed:
            raise HTTPException(409, '该提交编号已用于其他内容，请核对已保存记录')
        return state(db, user, classroom, payload.recordDate, rows)
    batch = db.get(ClassDailyBatch, (class_id, payload.recordDate))
    if batch and (batch.version != payload.expectedVersion or batch.roster_token != roster_token(rows)):
        raise HTTPException(409, '当天记录或学生名册已变化，请刷新后重新提交')
    current_version = batch.version if batch else 0
    next_version = current_version + 1
    now = utcnow()
    if batch:
        batch.request_id = str(payload.requestId)
        batch.request_hash = hashed
        batch.actor_id = user.id
        batch.roster_token = roster_token(rows)
        batch.version = next_version
        batch.updated_at = now
    else:
        batch = ClassDailyBatch(class_id=class_id, record_date=payload.recordDate, school_id=classroom.school_id,
                                request_id=str(payload.requestId), request_hash=hashed, actor_id=user.id,
                                roster_token=roster_token(rows), version=next_version, created_at=now, updated_at=now)
        db.add(batch)
    db.execute(delete(ClassDailyRecord).where(ClassDailyRecord.class_id == class_id, ClassDailyRecord.record_date == payload.recordDate))
    for item in payload.records:
        db.add(ClassDailyRecord(id=new_id(), class_id=class_id, school_id=classroom.school_id, student_id=item.studentId,
                                record_date=payload.recordDate, attendance=item.attendance, performance=item.performance,
                                note=item.note, actor_id=user.id, created_at=now, updated_at=now))
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='class_management.daily', target_id=class_id))
    db.commit()
    db.expire_all()
    return state(db, user, classroom, payload.recordDate, rows)
