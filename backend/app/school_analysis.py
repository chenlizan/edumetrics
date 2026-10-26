"""Descriptive class analysis, isolated by the school recorded in the session."""
import csv
import hashlib
import html
import io
import json
from collections import defaultdict
from datetime import datetime, timezone
from statistics import mean
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .analysis import MIN_SAMPLE, measure, scores, themes_for, report_row
from .db import get_db
from .exports import safe_cell
from .models import AnalysisReport, AuditLog, ClassRoom, School, Student, User
from .school_overview import available_waves, options as school_options, school_user
from .security import new_id
from .scopes import classes_query, get_class
from .teacher_scope import school_or_teacher, teacher_user
from .student_archives import scoped, wave_info, SUBJECTS, ATTENTION

router = APIRouter(prefix='/api/v1/school-analysis', tags=['school-analysis'], dependencies=[Depends(school_user)])
KIND = 'school-analysis'
METHOD = 'school-descriptive-v1'
METHOD_NOTE = '当前本校名册口径；有效／配对样本不足5隐藏统计值。0分有效，缺测不补零；均分按学生等权，变化按同学生、同模式、同版本配对；离散度为总体标准差。请先选择同学段、同年级比较班级。分数区间不代表能力等级，不作正式增值或公平评价；关注来自当前名册。'


class Filters(BaseModel):
    model_config = ConfigDict(extra='forbid')
    waveId: str = Field(default='', max_length=36)
    stage: str = Field(default='', max_length=30)
    grade: str = Field(default='', max_length=30)
    classId: str = Field(default='', max_length=36)
    theme: str = Field(default='overall', max_length=100)


def filters(waveId: str = Query('', max_length=36), stage: str = Query('', max_length=30), grade: str = Query('', max_length=30), classId: str = Query('', max_length=36), theme: str = Query('overall', max_length=100)):
    return Filters(waveId=waveId, stage=stage, grade=grade, classId=classId, theme=theme)


def resolve(db, user, f):
    waves = available_waves(db, user)
    wave = next((w for w in waves if w.id == f.waveId), None) if f.waveId else next(iter(waves), None)
    if f.waveId and not wave:
        raise HTTPException(404, '波次不存在或无权访问')
    if f.classId:
        get_class(db, user, f.classId)
    themes = themes_for(db, wave)
    if user.role == 'teacher' and wave and wave.assessment_mode == 'fixed':
        themes += [dict(id=f'subject-{i}',name=name) for i,name in enumerate(SUBJECTS)]
    theme = next((t['name'] for t in themes if t['id'] == f.theme), None)
    if f.theme != 'overall' and theme is None:
        raise HTTPException(422, '该波次不支持所选主题，请重新选择')
    resolved = {**f.model_dump(), 'waveId': wave.id if wave else ''}
    key_scope = {'kind': kind(user), 'schoolId': user.school_id, **resolved}
    if user.role == 'teacher':
        key_scope.update(actorId=user.id, classes=sorted(db.scalars(classes_query(db,user).with_only_columns(ClassRoom.id))))
    key = hashlib.sha256(json.dumps(key_scope, sort_keys=True).encode()).hexdigest()
    previous = next((w for w in waves if wave and w.starts_at < wave.starts_at and w.assessment_mode == wave.assessment_mode and w.indicator_version_id == wave.indicator_version_id), None)
    return wave, previous, theme or '综合指数', resolved, key


def kind(user):
    return 'teacher-analysis' if user.role == 'teacher' else KIND


def report_scope(user):
    query = select(AnalysisReport).where(AnalysisReport.region_id == user.region_id,
        AnalysisReport.snapshot['scopeKind'].as_string() == kind(user),
        AnalysisReport.snapshot['school']['id'].as_string() == user.school_id)
    return query.where(AnalysisReport.actor_id == user.id) if user.role == 'teacher' else query


def aggregate(db, user, f):
    wave, previous_wave, theme, resolved, key = resolve(db, user, f)
    rows = db.execute(scoped(db, user, f.model_dump()).with_only_columns(Student.id, Student.class_id, Student.risk, ClassRoom.stage, ClassRoom.grade)).all()
    current, previous = scores(db, user, wave, f), scores(db, user, previous_wave, f)
    by_class, by_stage, by_grade = defaultdict(list), defaultdict(list), defaultdict(list)
    for r in rows:
        by_class[r.class_id].append(r)
        by_stage[r.stage or '未登记'].append(r)
        by_grade[(r.stage or '未登记', r.grade or '未登记')].append(r)
    query = classes_query(db, user)
    for key_name, field in [('stage', ClassRoom.stage), ('grade', ClassRoom.grade), ('classId', ClassRoom.id)]:
        if resolved[key_name]:
            query = query.where(field == resolved[key_name])
    classes, averages = [], {}
    for c in db.scalars(query.order_by(ClassRoom.stage, ClassRoom.grade, ClassRoom.name, ClassRoom.id)):
        members = by_class[c.id]
        item = {'id': c.id, 'name': f'{c.stage} · {c.grade} · {c.name}', 'className': c.name, 'stage': c.stage, 'grade': c.grade, **measure(members, current, previous)}
        averages[c.id] = mean([current[r.id] for r in members if current.get(r.id) is not None]) if not item['suppressed'] else None
        classes.append(item)
    classes.sort(key=lambda c: (averages[c['id']] is None, -(averages[c['id']] or 0), c['name'], c['id']))
    rank, last = None, None
    for i, c in enumerate(classes):
        value = averages[c['id']]
        if value is not None and value != last:
            rank = i + 1
        c['rank'] = rank if value is not None else None
        last = value
    scope = report_scope(user).where(AnalysisReport.scope_key == key)
    month_start = datetime.now(ZoneInfo('Asia/Shanghai')).replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc).replace(tzinfo=None)
    summary = {**measure(rows, current, previous), 'classes': len(classes), 'attentionClasses': sum(c['attention'] > 0 for c in classes),
        'reports': db.scalar(select(func.count()).select_from(scope.subquery())),
        'monthReports': db.scalar(select(func.count()).select_from(scope.where(AnalysisReport.created_at >= month_start).subquery()))}
    show = lambda n: '样本不足' if n is None else str(n)
    findings = [f"{'负责班级' if user.role == 'teacher' else '本校'}当前范围{len(classes)}个班级、{summary['students']}名学生；有效{summary['count']}人，缺测{summary['missing']}人。",
        f"{theme}均分{show(summary['average'])}，标准差{show(summary['dispersion'])}分。",
        f"对比{previous_wave.name if previous_wave else '无可比历史波次'}，同学生配对{summary['pairs']}人，平均变化{show(summary['delta'])}分。",
        f"{summary['attentionClasses']}个班级含关注学生，共{summary['attention']}人，不是班级风险定级。",
        '先核对缺测与覆盖，再选择同学段、同年级比较；描述统计不用于因果推断。']
    groups = {'stage': [{'name': n, **measure(m, current, previous)} for n, m in sorted(by_stage.items())],
              'grade': [{'name': ' · '.join(n), **measure(m, current, previous)} for n, m in sorted(by_grade.items())]}
    for entries in groups.values():
        entries.append({'name': '当前范围', **measure(rows, current, previous)})
    extra = {}
    if user.role == 'teacher':
        identities = db.execute(scoped(db,user,f.model_dump()).with_only_columns(Student,ClassRoom.name).order_by(Student.student_no,Student.id))
        people = [dict(id=s.id,name=s.name,studentNo=s.student_no,className=c,classId=s.class_id,risk=s.risk,current=current.get(s.id),previous=previous.get(s.id),delta=round(current[s.id]-previous[s.id],2) if current.get(s.id) is not None and previous.get(s.id) is not None else None) for s,c in identities]
        dimensions = []
        for t in themes_for(db,wave):
            values = scores(db,user,wave,f.model_copy(update={'theme':t['id']}))
            dimensions.append(dict(name=t['name'],**measure(rows,values,{})))
        extra = dict(students=people,dimensions=dimensions)
    return dict(**extra,scopeKind=kind(user), actorId=user.id, school={'id': user.school_id, 'name': db.get(School, user.school_id).name}, filters=resolved,
        wave=wave_info(wave), previousWave=wave_info(previous_wave), themeName=theme, asOf=datetime.now(timezone.utc).isoformat(),
        method='teacher-descriptive-v1' if user.role == 'teacher' else METHOD, methodNote=METHOD_NOTE.replace('本校', '负责班级') if user.role == 'teacher' else METHOD_NOTE, minSample=MIN_SAMPLE, summary=summary, classes=classes, groups=groups, findings=findings)


@router.get('/options')
def options(user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    data = school_options(user, db)
    if user.role == 'teacher':
        data['classes'] = [dict(id=c.id,name=c.name,stage=c.stage,grade=c.grade) for c in db.scalars(classes_query(db,user))]
        for w in data['waves']:
            if w['mode'] == 'fixed':
                data['themes'][w['id']] += [dict(id=f'subject-{i}',name=name) for i,name in enumerate(SUBJECTS)]
    return data


@router.get('')
def overview(f: Filters = Depends(filters), user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    return aggregate(db, user, f)


@router.get('/export.csv')
def export(f: Filters = Depends(filters), user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    data = aggregate(db, user, f)
    output = io.StringIO(); writer = csv.writer(output)
    writer.writerow(['班级', '学段', '年级', '波次', '主题', '名册数', '有效数', '缺测数', '均分', '比较波次', '配对数', '平均变化(分)', '标准差(分)', '关注学生数', '口径'])
    for c in data['classes']:
        writer.writerow([safe_cell(v) for v in [c['className'], c['stage'], c['grade'], (data['wave'] or {}).get('name'), data['themeName'], c['students'], c['count'], c['missing'], c['average'], (data['previousWave'] or {}).get('name'), c['pairs'], c['delta'], c['dispersion'], c['attention'], METHOD_NOTE]])
    if user.role == 'teacher':
        writer.writerow([])
        writer.writerow(['学生','学号','班级','本次主题分','前次同口径分','变化(分)','当前关注标记'])
        for s in data.get('students', []):
            writer.writerow([safe_cell(s[k]) for k in ['name','studentNo','className','current','previous','delta','risk']])
    db.add(AuditLog(id=new_id(), actor_id=user.id, action=user.role+'.analysis.export', target_id=data['filters']['waveId'])); db.commit()
    return Response('\ufeff'+output.getvalue(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="school-analysis.csv"'})


@router.post('/reports', status_code=201)
def create_report(f: Filters, user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    data = aggregate(db, user, f)
    if not data['wave'] or not data['summary']['count']:
        raise HTTPException(422, '当前筛选没有有效成绩，无法生成报告')
    *_, key = resolve(db, user, f)
    row = AnalysisReport(id=new_id(), region_id=user.region_id, actor_id=user.id, scope_key=key,
        title=f"{data['school']['name']} · {data['wave']['name']} · {data['themeName']}{'教师' if user.role == 'teacher' else ''}分析报告"[:240], snapshot=data)
    db.add(row); db.add(AuditLog(id=new_id(), actor_id=user.id, action=user.role+'.analysis.report.create', target_id=row.id)); db.commit()
    return {**report_row(row), 'snapshot': row.snapshot}


@router.get('/reports')
def list_reports(f: Filters = Depends(filters), page: int = Query(1, ge=1), size: int = Query(10, ge=1, le=50), user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    *_, key = resolve(db, user, f)
    query = report_scope(user).where(AnalysisReport.scope_key == key)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.execute(query.with_only_columns(AnalysisReport.id, AnalysisReport.title, AnalysisReport.created_at, AnalysisReport.actor_id).order_by(AnalysisReport.created_at.desc(), AnalysisReport.id.desc()).offset((page-1)*size).limit(size))
    return dict(items=[report_row(r) for r in rows], total=total, page=page, size=size)


def get_report(db, user, ident):
    row = db.scalar(report_scope(user).where(AnalysisReport.id == ident))
    if not row:
        raise HTTPException(404, '报告不存在或无权访问')
    if user.role == 'teacher':
        allowed = set(db.scalars(classes_query(db,user).with_only_columns(ClassRoom.id)))
        if not {c['id'] for c in row.snapshot['classes']} <= allowed:
            raise HTTPException(404, '报告班级授权已变化，请重新生成')
        students = {s['id'] for s in row.snapshot.get('students', [])}
        current_students = set(db.scalars(scoped(db,user,{}).with_only_columns(Student.id)))
        if not students <= current_students:
            raise HTTPException(404, '报告学生授权已变化，请重新生成')
        wave_id = (row.snapshot.get('wave') or {}).get('id')
        if wave_id and wave_id not in {w.id for w in available_waves(db,user)}:
            raise HTTPException(404, '报告波次已不可访问')
    return row


@router.get('/reports/{ident}')
def report(ident: str, user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    row = get_report(db, user, ident)
    return {**report_row(row), 'snapshot': row.snapshot}


@router.get('/reports/{ident}/export.html')
def export_report(ident: str, user: User = Depends(school_or_teacher), db: Session = Depends(get_db)):
    row = get_report(db, user, ident); data = row.snapshot
    esc = lambda v: html.escape('—' if v is None else str(v))
    body = ''.join('<tr>'+''.join(f'<td>{esc(c[k])}</td>' for k in ['name','count','average','pairs','delta','dispersion','attention'])+'</tr>' for c in data['classes'])
    findings = ''.join(f'<li>{esc(t)}</li>' for t in data['findings'])
    student_table = ''
    if user.role == 'teacher':
        students = ''.join('<tr>'+''.join(f'<td>{esc(s[k])}</td>' for k in ['name','studentNo','className','current','previous','delta','risk'])+'</tr>' for s in data.get('students',[]))
        student_table = '<h2>学生分析结果</h2><table><tr><th>学生</th><th>学号</th><th>班级</th><th>本次主题分</th><th>前次分</th><th>变化</th><th>当前关注标记</th></tr>'+students+'</table>'
    document = f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>{esc(row.title)}</title><style>body{{font:15px/1.8 system-ui;max-width:1100px;margin:40px auto;color:#142443}}table{{border-collapse:collapse;width:100%}}td,th{{border:1px solid #dbe4ef;padding:8px}}th{{background:#eef5ff}}@media print{{body{{margin:0}}}}</style><h1>{esc(row.title)}</h1><p>{esc(data['school']['name'])} · 学段：{esc(data['filters']['stage'] or '全部')} · 年级：{esc(data['filters']['grade'] or '全部')}</p><p>报告编号：{esc(row.id)} · 生成时间(UTC)：{esc(row.created_at)} · 操作人：{esc(row.actor_id)}</p><p>数据读取：{esc(data['asOf'])} · 比较波次：{esc((data['previousWave'] or {}).get('name'))}</p><ol>{findings}</ol><table><thead><tr><th>班级</th><th>有效数</th><th>均分</th><th>配对数</th><th>变化(分)</th><th>标准差(分)</th><th>关注人数</th></tr></thead><tbody>{body}</tbody></table>{student_table}<p>{esc(data['methodNote'])}</p><small>方法版本：{esc(data['method'])} · 保存快照，非正式签发报告。</small></html>'''
    db.add(AuditLog(id=new_id(), actor_id=user.id, action=user.role+'.analysis.report.export', target_id=row.id)); db.commit()
    return Response(document, media_type='text/html; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="school-analysis-report.html"', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'"})

# Both role routes share statistics and saved report rendering.
teacher_router = APIRouter(dependencies=[Depends(teacher_user)])
for route in router.routes:
    teacher_router.add_api_route(route.path.replace('/school-analysis', '/teacher-analysis'), route.endpoint, methods=list(route.methods), status_code=route.status_code)
