"""Teacher class roster and monitoring; all reads use current assignments."""
import csv
import io
from collections import Counter

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .analysis import themes_for
from .class_management import assignments
from .class_daily import summary_for_class
from .bureau_dashboard import Filters, result_maps, stat
from .db import get_db
from .exports import safe_cell
from .models import AuditLog, ClassRoom, Student, Submission, Task, User, utcnow
from .scopes import students_query
from .security import new_id
from .student_archives import wave_info
from .teacher_workbench import available_waves, options, permitted_classes, teacher_user

router = APIRouter(prefix='/api/v1/teacher-classes', tags=['teacher-classes'])
METHOD = '当前负责班级名册；搜索仅影响名单与导出，统计保持全班。0分有效，缺测不补零，有效／配对样本不足5人隐藏均值／变化。趋势仅同模式同指标版本的可访问波次。风险为当前名册标记，不是自动诊断或历史快照。'


def homework_summary(db, classroom, rows):
    """Completion is the current roster's submitted growth-task targets.

    A submitted target includes 待审核 and 已通过; teacher review state must not
    make a student's completed work disappear from the class operational card.
    """
    ids = [student.id for student in rows]
    task_ids = select(Task.id).where(Task.class_id == classroom.id, Task.school_id == classroom.school_id, Task.kind == 'growth', Task.status.not_in(('草稿',)))
    statement = select(Submission).where(Submission.task_id.in_(task_ids), Submission.class_id == classroom.id)
    if ids:
        statement = statement.where(Submission.student_id.in_(ids))
    else:
        statement = statement.where(False)
    submissions = list(db.scalars(statement))
    submitted = sum(row.status in ('待审核', '已通过') for row in submissions)
    return dict(taskCount=db.scalar(select(func.count()).select_from(task_ids.subquery())) or 0,
                targetCount=len(submissions), submittedCount=submitted,
                completionRate=round(submitted * 100 / len(submissions), 1) if submissions else None)


def selection(db, user, class_id, wave_id):
    classes = permitted_classes(db, user)
    classroom = next((c for c in classes if c.id == class_id), None) if class_id else next(iter(classes), None)
    if class_id and classroom is None:
        raise HTTPException(404, '班级不存在或无权访问')
    waves = available_waves(db, user, classes)
    wave = next((w for w in waves if w.id == wave_id), None) if wave_id else next(iter(waves), None)
    if wave_id and wave is None:
        raise HTTPException(404, '波次不存在或无权访问')
    query = students_query(db, user).join(ClassRoom, ClassRoom.id == Student.class_id).where(ClassRoom.school_id == Student.school_id, Student.class_id == (classroom.id if classroom else ''))
    return classroom, wave, waves, query


def criteria(classId: str = Query('', max_length=36), waveId: str = Query('', max_length=36), q: str = Query('', max_length=100), risk: str = Query('', max_length=30), groupId: str = Query('', max_length=36)):
    return dict(classId=classId, waveId=waveId, q=q.strip(), risk=risk, groupId=groupId)


def filtered(query, f, groups=()):
    if f['q']:
        query = query.where(or_(Student.name.contains(f['q'], autoescape=True), Student.student_no.contains(f['q'], autoescape=True)))
    if f['risk']:
        query = query.where(Student.risk == f['risk'])
    if f.get('groupId') == 'ungrouped':
        query = query.where(Student.id.not_in([s for g in groups for s in g['studentIds']]))
    elif f.get('groupId'):
        query = query.where(Student.id.in_([s for g in groups if g['id'] == f['groupId'] for s in g['studentIds']]))
    return query


def student_data(row, group_map=None, seat_map=None):
    return dict(id=row.id, name=row.name, studentNo=row.student_no, gender=row.gender, risk=row.risk, groupId=(group_map or {}).get(row.id,{}).get('groupId'),groupName=(group_map or {}).get(row.id,{}).get('groupName'),seatNo=(seat_map or {}).get(row.id,{}).get('seatNo'),seatLabel=(seat_map or {}).get(row.id,{}).get('seatLabel'))


@router.get('/options')
def class_options(user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    return options(user, db)


@router.get('')
def overview(f: dict = Depends(criteria), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    classroom, wave, waves, query = selection(db, user, f['classId'], f['waveId'])
    rows = list(db.scalars(query))
    themes = themes_for(db, wave)
    history = [w for w in waves if wave and w.starts_at < wave.starts_at and w.assessment_mode == wave.assessment_mode and w.indicator_version_id == wave.indicator_version_id][:3]
    previous_wave = next(iter(history), None)
    timeline = [*reversed(history), wave] if wave else []
    values = result_maps(db, user, timeline, Filters(), themes, student_ids=query.with_only_columns(Student.id))
    current = values.get(wave.id, ({}, set()))[0] if wave else {}
    previous = values.get(previous_wave.id, ({}, set()))[0] if previous_wave else {}
    summary = stat(rows, current, 'overall', previous)
    summary.update(male=sum(s.gender == '男' for s in rows), female=sum(s.gender == '女' for s in rows), unknownGender=sum(s.gender not in ('男', '女') for s in rows))
    risks = Counter(s.risk for s in rows)
    return dict(asOf=utcnow().isoformat()+'Z', classroom=dict(id=classroom.id, name=classroom.name, stage=classroom.stage, grade=classroom.grade) if classroom else None,
        teacher=user.name, wave=wave_info(wave), previousWave=wave_info(previous_wave), themes=themes, summary=summary, method=METHOD,
        daily=summary_for_class(db, user, classroom) if classroom else dict(startDate=None, endDate=None, days=7, recordedDays=0, recorded=0, present=0, attendanceRate=None, performanceAverage=None, performanceCount=0),
        homework=homework_summary(db, classroom, rows) if classroom else dict(taskCount=0, targetCount=0, submittedCount=0, completionRate=None),
        risks=[dict(name=k, count=v) for k, v in sorted(risks.items())],
        trend=[dict(wave=wave_info(w), values=[dict(**t, **stat(rows, values[w.id][0], t['id'])) for t in [dict(id='overall', name='班级平均'), *themes]]) for w in timeline])


@router.get('/students')
def roster(f: dict = Depends(criteria), page: int = Query(1, ge=1), size: int = Query(8, ge=1, le=50), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    classroom, _, _, query = selection(db, user, f['classId'], f['waveId'])
    groups,group_map,seat_map=assignments(db,classroom.id if classroom else None)
    query = filtered(query, f, groups)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(Student.student_no, Student.id).offset((page-1)*size).limit(size))
    return dict(items=[student_data(s,group_map,seat_map) for s in rows], page=page, size=size, total=total)


@router.get('/students/{student_id}')
def detail(student_id: str, f: dict = Depends(criteria), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    classroom, wave, _, query = selection(db, user, f['classId'], f['waveId'])
    row = db.scalar(query.where(Student.id == student_id))
    if row is None:
        raise HTTPException(404, '学生不存在或无权访问')
    themes = themes_for(db, wave)
    values = result_maps(db, user, [wave] if wave else [], Filters(), themes, student_ids=[row.id])
    scores = values.get(wave.id, ({}, set()))[0].get(row.id, {}) if wave else {}
    _,group_map,seat_map=assignments(db,classroom.id)
    return dict(**student_data(row,group_map,seat_map), className=classroom.name, wave=wave_info(wave), score=scores.get('overall'), themes=[dict(**t, score=scores.get(t['id'])) for t in themes])


@router.get('/export.csv')
def export(f: dict = Depends(criteria), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    classroom, _, _, query = selection(db, user, f['classId'], f['waveId'])
    groups,group_map,seat_map=assignments(db,classroom.id if classroom else None)
    rows = list(db.scalars(filtered(query, f, groups).order_by(Student.student_no, Student.id).limit(10001)))
    if len(rows) > 10000:
        raise HTTPException(413, '导出超过10000条，请缩小筛选范围')
    output = io.StringIO(); writer = csv.writer(output)
    writer.writerow(['姓名', '学号', '性别', '班级', '学段', '年级', '名册风险', '学习分组', '座位号', '座位位置'])
    for s in rows:
        writer.writerow([safe_cell(v) for v in [s.name, s.student_no, s.gender, classroom.name, classroom.stage, classroom.grade, s.risk,group_map.get(s.id,{}).get('groupName','未分组'),seat_map.get(s.id,{}).get('seatNo',''),seat_map.get(s.id,{}).get('seatLabel','未安排')]])
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='students.export', target_id=classroom.id if classroom else ''))
    db.commit()
    return Response('\ufeff'+output.getvalue(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="class-roster.csv"'})
