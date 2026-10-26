"""School review desk for existing student cases; no regional group-plan permissions."""
import csv
import html
import io
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .case_workflow import apply_transition
from .db import get_db
from .exports import safe_cell
from .intervention import RISK_ORDER, comparison
from .models import AuditLog, CaseEvent, ClassRoom, InterventionCase, School, Student, User
from .school_overview import available_waves, options as school_options, school_user
from .scopes import students_query
from .security import new_id
from .scopes import get_class
from .teacher_scope import school_or_teacher, teacher_user

router = APIRouter(prefix='/api/v1/school-intervention', tags=['school-intervention'], dependencies=[Depends(school_user)])
STATUSES = ['未制定', '方案已制定', '跟踪中', '待复核', '待结案', '已结案']


def filters(stage: str = '', grade: str = '', classId: str = '', risk: str = '', topic: str = '', status: str = '', q: str = Query('', max_length=100)):
    return dict(stage=stage, grade=grade, classId=classId, risk=risk, topic=topic, status=status, q=q.strip())


def case_query(db, user):
    ids = students_query(db, user).with_only_columns(Student.id)
    return select(InterventionCase, Student, ClassRoom).join(Student, InterventionCase.student_id == Student.id).join(ClassRoom, Student.class_id == ClassRoom.id).where(Student.id.in_(ids))


def filtered(db, user, f):
    if f.get('classId'):
        get_class(db,user,f['classId'])
    query = case_query(db, user)
    for key, column in [('stage', ClassRoom.stage), ('grade', ClassRoom.grade), ('classId', ClassRoom.id), ('risk', InterventionCase.risk), ('topic', InterventionCase.kind), ('status', InterventionCase.status)]:
        if f.get(key):
            query = query.where(column == f[key])
    if f.get('q'):
        query = query.where(or_(Student.name.contains(f['q'], autoescape=True), Student.student_no.contains(f['q'], autoescape=True)))
    return query


def row_data(case, student, cls):
    return dict(id=case.id, studentId=student.id, name=student.name, studentNo=student.student_no,
        classId=cls.id, className=cls.name, stage=cls.stage, grade=cls.grade, risk=case.risk, topic=case.kind,
        status=case.status, version=case.version, owner=case.owner, dueDate=case.due_date, hasPlan=bool(case.plan.strip()))


@router.get('/options')
def options(user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    from .school_analysis import options as scoped_options
    data = scoped_options(user, db)
    topics = db.scalars(case_query(db, user).with_only_columns(InterventionCase.kind).distinct()).all()
    return {**data, 'topics': sorted(topics), 'risks': list(RISK_ORDER), 'statuses': STATUSES}


@router.get('')
def listing(f: dict = Depends(filters), page: int = Query(1, ge=1), size: int = Query(8, ge=1, le=100), user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    query = filtered(db, user, f)
    # Aggregate the complete queried scope, independently of visible pagination.
    records = db.execute(query.with_only_columns(InterventionCase.status, InterventionCase.plan, Student.class_id)).all()
    total = len(records)
    summary = dict(students=total, classes=len({r.class_id for r in records}), plans=sum(bool(r.plan.strip()) for r in records),
        review=sum(r.status == '待复核' for r in records), closed=sum(r.status == '已结案' for r in records))
    summary['closedRate'] = round(summary['closed']/total*100, 1) if total else None
    rows = db.execute(query.order_by(Student.student_no, Student.id).offset((page-1)*size).limit(size))
    return dict(items=[row_data(*r) for r in rows], total=total, page=page, size=size, summary=summary, asOf=datetime.now(timezone.utc).isoformat())


def get_case(db, user, ident, lock=False):
    query = case_query(db, user).where(InterventionCase.id == ident)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    row = db.execute(query).first()
    if not row:
        raise HTTPException(404, '个案不存在或无权访问')
    return row


@router.get('/cases/{ident}')
def detail(ident: str, waveId: str = '', user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    case, student, cls = get_case(db, user, ident)
    cohort = students_query(db, user).where(Student.id == student.id)
    info = {'stage': cls.stage, 'grade': cls.grade}
    measured = comparison(db, user, 'student', info, cohort, waveId, allowed_waves=available_waves(db, user))
    # Comparison uses the scoped school roster; expose its true label, not "region".
    for point in measured['trend']:
        point['school'] = point.pop('region')
    events = [dict(id=e.id, action=e.action, note=e.note, actor=name, version=e.version, createdAt=e.created_at.isoformat()+'Z')
        for e, name in db.execute(select(CaseEvent, User.name).join(User, CaseEvent.actor_id == User.id).where(CaseEvent.case_id == case.id).order_by(CaseEvent.version, CaseEvent.created_at, CaseEvent.id))]
    return dict(case=row_data(case, student, cls), plan=case.plan, events=events, comparison=measured,
        school={'id':user.school_id, 'name':db.get(School,user.school_id).name})


class SchoolAction(BaseModel):
    model_config = ConfigDict(extra='forbid')
    action: Literal['制定方案', '开始跟踪', '提交复核', '记录行动', '退回跟踪', '复核通过', '结案']
    expectedVersion: int = Field(ge=1)
    note: str = Field(min_length=1, max_length=4000)


@router.post('/cases/{ident}/transition')
def transition(ident: str, body: SchoolAction, user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    case, _, _ = get_case(db, user, ident, lock=True)
    apply_transition(case, body, user)
    db.add(CaseEvent(id=new_id(), case_id=case.id, actor_id=user.id, action=body.action, note=body.note.strip(), version=case.version))
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='school.intervention.'+body.action, target_id=case.id))
    db.commit()
    return {'status':case.status, 'version':case.version}


def export_rows(db, user, f, selected):
    rows = db.execute(filtered(db,user,f).order_by(Student.student_no,Student.id).limit(10001)).all()
    if len(rows)>10000:
        raise HTTPException(413, '导出超过10000项，请缩小范围')
    if selected:
        ids = set(selected.split(','))
        if not ids <= {r[0].id for r in rows}:
            raise HTTPException(404, '勾选个案已不在当前筛选或授权范围，请刷新')
        rows = [r for r in rows if r[0].id in ids]
    return [row_data(*r) for r in rows]


HEADERS = ['学生', '学号', '学段', '年级', '班级', '预警级别', '预警主题', '状态', '负责人', '截止日期']
FIELDS = ['name','studentNo','stage','grade','className','risk','topic','status','owner','dueDate']


@router.get('/export.csv')
def export_csv(selected: str = Query('',max_length=4000), f: dict = Depends(filters), user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    rows=export_rows(db,user,f,selected); output=io.StringIO(); writer=csv.writer(output);writer.writerow(HEADERS)
    for r in rows:
        writer.writerow([safe_cell(r[k]) for k in FIELDS])
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='school.intervention.export',target_id=user.school_id));db.commit()
    return Response('\ufeff'+output.getvalue(),media_type='text/csv; charset=utf-8',headers={'Content-Disposition':'attachment; filename="school-intervention.csv"'})


@router.get('/export.html')
def export_html(f: dict = Depends(filters), user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    rows=export_rows(db,user,f,'');esc=lambda v:html.escape(str(v));school=db.get(School,user.school_id)
    body=''.join('<tr>'+''.join(f'<td>{esc(r[k])}</td>' for k in FIELDS)+'</tr>' for r in rows)
    labels={'stage':'学段','grade':'年级','classId':'班级','risk':'级别','topic':'主题','status':'状态','q':'搜索'}
    selected_class=db.get(ClassRoom,f['classId']) if f.get('classId') else None
    scope=' · '.join(f'{labels[k]}：{esc(selected_class.name if k=="classId" and selected_class else v)}' for k,v in f.items() if v) or ('负责班级全部个案' if user.role == 'teacher' else '本校全部个案')
    document=f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>学校干预反馈报告</title><style>body{{font:14px/1.8 system-ui;color:#183353;margin:32px}}table{{width:100%;border-collapse:collapse}}td,th{{padding:8px;border:1px solid #dae4ef}}th{{background:#eef5ff}}</style><h1>{esc(school.name)} · 干预反馈报告</h1><p>{scope}</p><p>生成时间(UTC)：{datetime.now(timezone.utc).isoformat()} · 个案{len(rows)}项 · 待复核{sum(r['status']=='待复核' for r in rows)}项 · 已结案{sum(r['status']=='已结案' for r in rows)}项</p><table><thead><tr>{''.join(f'<th>{h}</th>' for h in HEADERS)}</tr></thead><tbody>{body}</tbody></table><p>当前本校名册的人工建档，含已结案记录；非自动心理风险诊断。即时报告，非正式签发。</p></html>'''
    if user.role == 'teacher':
        document = document.replace('学校干预反馈报告','教师干预反馈报告').replace('当前本校名册','当前负责班级名册')
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='school.intervention.report',target_id=user.school_id));db.commit()
    return Response(document,media_type='text/html; charset=utf-8',headers={'Content-Disposition':'attachment; filename="school-intervention.html"','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"})

# Teacher writes continue through /cases and its shared versioned state machine.
teacher_router = APIRouter(dependencies=[Depends(teacher_user)])
for route in router.routes:
    if 'GET' in route.methods:
        teacher_router.add_api_route(route.path.replace('/school-intervention', '/teacher-intervention'), route.endpoint, methods=['GET'])
