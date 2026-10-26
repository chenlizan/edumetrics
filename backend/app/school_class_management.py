"""School-wide read-only access to teacher-maintained class operations."""
import csv
import io
from collections import defaultdict
from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session
from .class_daily import shanghai_today, state, summarize, trend_for_class
from .class_management import effective, events_for_class, result, roster
from .db import get_db
from .exports import safe_cell
from .models import AuditLog, ClassDailyRecord, ClassManagement, ClassRoom, Student, Submission, Task, User
from .scopes import classes_query, get_class, students_query
from .security import current_user, new_id, require_role
from .teacher_classes import homework_summary

router = APIRouter(prefix='/api/v1/school-class-management', tags=['school-class-management'])
Attendance = Literal['', '出勤', '迟到', '请假', '缺勤', '未记录']


def school_user(user: User = Depends(current_user)):
    require_role(user, 'school')
    return user


def day(value):
    value = value or shanghai_today()
    if value > shanghai_today():
        raise HTTPException(422, '不能查看未来日期')
    return value


def filters(stage: str = Query('', max_length=30), grade: str = Query('', max_length=30),
            classId: str = Query('', max_length=36), q: str = Query('', max_length=100), recordDate: date | None = None):
    return dict(stage=stage, grade=grade, classId=classId, q=q.strip(), recordDate=day(recordDate))


def classroom_rows(db, user, f):
    query = classes_query(db, user)
    if f['classId']:
        get_class(db, user, f['classId'])
        query = query.where(ClassRoom.id == f['classId'])
    for field in ('stage', 'grade'):
        if f[field]: query = query.where(getattr(ClassRoom, field) == f[field])
    if f['q']: query = query.where(ClassRoom.name.contains(f['q'], autoescape=True))
    return list(db.scalars(query.order_by(ClassRoom.stage, ClassRoom.grade, ClassRoom.name, ClassRoom.id)))


def school_summary(db, user, f):
    classes = classroom_rows(db, user, f)
    ids = [c.id for c in classes]
    members = defaultdict(set)
    for cid, sid in db.execute(students_query(db, user).where(Student.class_id.in_(ids)).with_only_columns(Student.class_id, Student.id)):
        members[cid].add(sid)
    configs = {c.class_id:c for c in db.scalars(select(ClassManagement).where(ClassManagement.class_id.in_(ids), ClassManagement.school_id == user.school_id))}
    daily = defaultdict(list)
    # Do not load private day notes or full student profiles for a school summary.
    for cid, sid, attendance, performance in db.execute(select(ClassDailyRecord.class_id, ClassDailyRecord.student_id, ClassDailyRecord.attendance, ClassDailyRecord.performance)
        .where(ClassDailyRecord.class_id.in_(ids), ClassDailyRecord.school_id == user.school_id, ClassDailyRecord.record_date == f['recordDate'])):
        if sid in members[cid]: daily[cid].append(dict(attendance=attendance, performance=performance))
    tasks = list(db.execute(select(Task.id, Task.class_id).where(Task.class_id.in_(ids), Task.school_id == user.school_id,
                         Task.region_id == user.region_id, Task.kind == 'growth', Task.status != '草稿')))
    task_class = dict(tasks)
    homework = defaultdict(lambda: dict(taskCount=0, targetCount=0, submittedCount=0))
    for tid, cid in tasks: homework[cid]['taskCount'] += 1
    for tid, cid, sid, status in db.execute(select(Submission.task_id, Submission.class_id, Submission.student_id, Submission.status).where(Submission.task_id.in_(task_class))):
        if cid == task_class[tid] and sid in members[cid]:
            homework[cid]['targetCount'] += 1
            homework[cid]['submittedCount'] += status in ('待审核', '已通过')
    items = []
    for c in classes:
        config = configs.get(c.id)
        data = effective(config, members[c.id])
        ds = summarize(daily[c.id])
        hw = homework[c.id]
        items.append(dict(id=c.id, name=c.name, stage=c.stage, grade=c.grade, students=len(members[c.id]),
                          configured=bool(config), grouped=sum(len(g['studentIds']) for g in data['groups']),
                          seated=len(data['seats']['assignments']), updatedAt=config.updated_at.isoformat()+'Z' if config else None,
                          **{k:v for k,v in ds.items() if k!='total'}, unrecorded=len(members[c.id])-ds['recorded'],
                          **hw, completionRate=round(hw['submittedCount']*100/hw['targetCount'],1) if hw['targetCount'] else None))
    totals = {key:sum(r[key] for r in items) for key in ('students','recorded','present','unrecorded','grouped','seated','performanceCount','taskCount','targetCount','submittedCount')}
    scores = [r['performance'] for rows in daily.values() for r in rows if r['performance'] is not None]
    totals.update(classes=len(classes), attendanceRate=round(totals['present']*100/totals['recorded'],1) if totals['recorded'] else None,
                  performanceAverage=round(sum(scores)/len(scores),2) if scores else None,
                  completionRate=round(totals['submittedCount']*100/totals['targetCount'],1) if totals['targetCount'] else None)
    return items, totals


def csv_response(db, user, rows, filename, action, target=''):
    out = io.StringIO(); writer = csv.writer(out)
    for row in rows: writer.writerow([safe_cell(cell) for cell in row])
    db.add(AuditLog(id=new_id(), actor_id=user.id, action=action, target_id=target or user.school_id))
    db.commit()
    return Response('\ufeff'+out.getvalue(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition':f'attachment; filename="{filename}"'})


@router.get('/options')
def options(db: Session = Depends(get_db), user: User = Depends(school_user)):
    rows = db.scalars(classes_query(db, user).order_by(ClassRoom.stage, ClassRoom.grade, ClassRoom.name, ClassRoom.id))
    return dict(today=shanghai_today().isoformat(), classes=[dict(id=c.id,name=c.name,stage=c.stage,grade=c.grade) for c in rows])


@router.get('')
def overview(f=Depends(filters), page: int = Query(1, ge=1), db: Session = Depends(get_db), user: User = Depends(school_user)):
    items, summary = school_summary(db, user, f)
    return dict(items=items[(page-1)*12:page*12], summary=summary, total=len(items), page=page, size=12, recordDate=f['recordDate'])


@router.get('/export.csv')
def export_overview(f=Depends(filters), db: Session = Depends(get_db), user: User = Depends(school_user)):
    items, _ = school_summary(db, user, f)
    rows = [['日期','学段','年级','班级','当前人数','已分组','已安排座位','已记录出勤','未记录出勤','出勤率(%)','课堂表现均分','评分数','成长任务提交目标','已提交目标','成长任务提交率(%)']]
    rows += [[f['recordDate'].isoformat(),r['stage'],r['grade'],r['name'],r['students'],r['grouped'],r['seated'],r['recorded'],r['unrecorded'],r['attendanceRate'],r['performanceAverage'],r['performanceCount'],r['targetCount'],r['submittedCount'],r['completionRate']] for r in items]
    return csv_response(db,user,rows,'school-class-summary.csv','school.class-management.export')


@router.get('/{class_id}')
def configuration(class_id: str, db: Session = Depends(get_db), user: User = Depends(school_user)):
    classroom = get_class(db,user,class_id)
    rows = roster(db,user,classroom)
    data = result(db,user,classroom,rows)
    data.pop('rosterToken')
    return dict(**data, stage=classroom.stage, grade=classroom.grade, homework=homework_summary(db,classroom,rows))


@router.get('/{class_id}/events')
def events(class_id: str, page: int = Query(1,ge=1), db: Session = Depends(get_db), user: User = Depends(school_user)):
    return events_for_class(db,user,class_id,page)


def daily_rows(db,user,class_id,record_date,q,attendance):
    data = state(db,user,get_class(db,user,class_id),day(record_date))
    data.pop('rosterToken')
    rows = [r for r in data['items'] if (not q.strip() or q.strip().casefold() in (r['name']+' '+r['studentNo']).casefold()) and (not attendance or r['attendance']==attendance)]
    return data, rows


@router.get('/{class_id}/daily')
def daily(class_id: str, recordDate: date, q: str = Query('',max_length=100), attendance: Attendance = '', page: int = Query(1,ge=1),
          db: Session = Depends(get_db), user: User = Depends(school_user)):
    data, rows = daily_rows(db,user,class_id,recordDate,q,attendance)
    return {**data,'items':rows[(page-1)*10:page*10], 'total':len(rows), 'page':page, 'size':10}


@router.get('/{class_id}/daily/export.csv')
def export_daily(class_id: str, recordDate: date, q: str = Query('',max_length=100), attendance: Attendance = '',
                 db: Session = Depends(get_db), user: User = Depends(school_user)):
    data, items = daily_rows(db,user,class_id,recordDate,q,attendance)
    rows = [['日期','姓名','学号','出勤状态','课堂表现(1–5)','备注']]+[[data['recordDate'],r['name'],r['studentNo'],r['attendance'],r['performance'],r['note']] for r in items]
    return csv_response(db,user,rows,'class-daily-records.csv','school.class-management.daily.export',class_id)


@router.get('/{class_id}/daily/trend')
def trend(class_id: str, recordDate: date, days: int = Query(14,ge=1,le=31), db: Session = Depends(get_db), user: User = Depends(school_user)):
    return trend_for_class(db,user,get_class(db,user,class_id),days,end_date=day(recordDate))


@router.get('/{class_id}/daily/trend/export.csv')
def export_trend(class_id: str, recordDate: date, days: int = Query(14,ge=1,le=31), db: Session = Depends(get_db), user: User = Depends(school_user)):
    data = trend_for_class(db,user,get_class(db,user,class_id),days,end_date=day(recordDate))
    rows = [['日期','已记录出勤','出勤率(%)','课堂表现均分','评分数']]+[[r['recordDate'],r['recorded'],r['attendanceRate'],r['performanceAverage'],r['performanceCount']] for r in data['items']]
    return csv_response(db,user,rows,'class-daily-trend.csv','school.class-management.trend.export',class_id)
