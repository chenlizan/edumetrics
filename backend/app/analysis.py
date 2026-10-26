"""Descriptive regional analysis; never a causal value-added or fairness model."""
import csv
import hashlib
import html
import io
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from statistics import mean, pstdev
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import get_db
from .exports import safe_cell
from .models import AnalysisReport, Assessment, AuditLog, ClassRoom, DynamicAssessment, IndicatorVersion, Region, School, Student, User, Wave
from .security import new_id
from .student_archives import ATTENTION, DIMENSIONS, at, bureau, options as archive_options, scoped, wave_for, wave_info

router = APIRouter(prefix='/api/v1/analysis', tags=['analysis'])
MIN_SAMPLE = 5
METHOD = 'descriptive-v1'
METHOD_NOTE = '有效样本或配对样本不足5不展示统计值。均分按学生等权；变化为同学生、同模式、同指标版本的本次减上次；差异度为总体标准差（分）。分布区间为描述区间，不代表正式能力等级。未控制背景因素，不作正式增值或公平评价。学校及学段归属按当前名册。'


class Filters(BaseModel):
    model_config = ConfigDict(extra='forbid')
    waveId: str = Field(default='', max_length=36)
    schoolId: str = Field(default='', max_length=36)
    stage: str = Field(default='', max_length=30)
    theme: str = Field(default='overall', max_length=100)


def filters(waveId: str = Query('', max_length=36), schoolId: str = Query('', max_length=36), stage: str = Query('', max_length=30), theme: str = Query('overall', max_length=100)):
    return Filters(waveId=waveId, schoolId=schoolId, stage=stage, theme=theme)


def themes_for(db, wave):
    if wave and wave.assessment_mode == 'indicators':
        version = db.get(IndicatorVersion, wave.indicator_version_id)
        return [{'id': t['id'], 'name': t['name']} for t in (version.snapshot.get('themes', []) if version else [])]
    return [{'id': f'dimension-{i}', 'name': name} for i, name in enumerate(DIMENSIONS)]


def resolve(db, user, f):
    wave = wave_for(db, user, f.waveId)
    if f.schoolId and not db.scalar(select(School.id).where(School.id == f.schoolId, School.region_id == user.region_id)):
        raise HTTPException(404, '学校不存在或无权访问')
    theme = next((t['name'] for t in themes_for(db, wave) if t['id'] == f.theme), None)
    if f.theme != 'overall' and theme is None:
        raise HTTPException(422, '该波次不支持所选主题，请重新选择')
    resolved = {**f.model_dump(), 'waveId': wave.id if wave else ''}
    key = hashlib.sha256(json.dumps(resolved, sort_keys=True).encode()).hexdigest()
    return wave, theme or '综合指数', resolved, key


def number(value):
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) else None


def scores(db, user, wave, f):
    if not wave:
        return {}
    ids = scoped(db, user, f.model_dump()).with_only_columns(Student.id)
    if wave.assessment_mode == 'indicators':
        records = db.scalars(select(DynamicAssessment).where(DynamicAssessment.wave_id == wave.id, DynamicAssessment.student_id.in_(ids), DynamicAssessment.indicator_version_id == wave.indicator_version_id, DynamicAssessment.valid.is_(True))).all()
        return {r.student_id: number(r.calculated.get('score') if f.theme == 'overall' else next((t.get('score') for t in r.calculated.get('themes', []) if t['id'] == f.theme), None)) for r in records}
    records = db.scalars(select(Assessment).where(Assessment.wave_id == wave.id, Assessment.student_id.in_(ids))).all()
    return {r.student_id: number(r.score if f.theme == 'overall' else at(r.subjects if f.theme.startswith('subject-') else r.dimensions, int(f.theme.split('-')[1]))) for r in records}


def measure(members, current, previous):
    values = [current[r.id] for r in members if current.get(r.id) is not None]
    changes = [current[r.id]-previous[r.id] for r in members if current.get(r.id) is not None and previous.get(r.id) is not None]
    count, pairs = len(values), len(changes)
    ok = count >= MIN_SAMPLE
    bins = [sum(v < 60 for v in values), sum(60 <= v < 75 for v in values), sum(75 <= v < 85 for v in values), sum(v >= 85 for v in values)]
    return {'students': len(members), 'count': count, 'missing': len(members)-count, 'pairs': pairs,
            'average': round(mean(values), 2) if ok else None, 'delta': round(mean(changes), 2) if pairs >= MIN_SAMPLE else None,
            'dispersion': round(pstdev(values), 2) if ok else None, 'distribution': [round(n/count*100, 1) for n in bins] if ok else None,
            'attention': sum(r.risk in ATTENTION for r in members), 'suppressed': not ok}


def report_query(user, key):
    return select(AnalysisReport).where(AnalysisReport.region_id == user.region_id, AnalysisReport.scope_key == key)


def aggregate(db, user, f):
    wave, theme_name, resolved, key = resolve(db, user, f)
    previous_wave = db.scalar(select(Wave).where(Wave.region_id == user.region_id, Wave.status.in_(['已发布', '已关闭']), Wave.starts_at < wave.starts_at, Wave.assessment_mode == wave.assessment_mode, Wave.indicator_version_id == wave.indicator_version_id).order_by(Wave.starts_at.desc(), Wave.id.desc()).limit(1)) if wave else None
    # No identities in response/snapshots; bounded query count, no school-by-school queries.
    rows = db.execute(scoped(db, user, f.model_dump()).with_only_columns(Student.id, Student.school_id, Student.risk, ClassRoom.stage, ClassRoom.grade)).all()
    current, previous = scores(db, user, wave, f), scores(db, user, previous_wave, f)
    by_school, by_stage, by_grade = defaultdict(list), defaultdict(list), defaultdict(list)
    for r in rows:
        by_school[r.school_id].append(r); by_stage[r.stage or '未登记'].append(r); by_grade[r.grade or '未登记'].append(r)
    schools_query = select(School).where(School.region_id == user.region_id)
    if f.schoolId:
        schools_query = schools_query.where(School.id == f.schoolId)
    schools = []
    raw_averages = {}
    for s in db.scalars(schools_query.order_by(School.name, School.id)):
        members = by_school[s.id]
        if f.stage and not members:
            continue
        item = {'id': s.id, 'name': s.name, **measure(members, current, previous)}
        raw_averages[s.id] = mean([current[r.id] for r in members if current.get(r.id) is not None]) if not item['suppressed'] else None
        schools.append(item)
    schools.sort(key=lambda s: (raw_averages[s['id']] is None, -(raw_averages[s['id']] or 0), -s['count'] if raw_averages[s['id']] is None else 0, s['name'], s['id']))
    rank, last = None, None
    for index, s in enumerate(schools):
        value = raw_averages[s['id']]
        if value is not None and value != last:
            rank = index+1
        s['rank'] = rank if value is not None else None
        last = value
    summary = measure(rows, current, previous)
    counts = db.execute(select(func.count(AnalysisReport.id)).where(AnalysisReport.region_id == user.region_id, AnalysisReport.scope_key == key)).scalar_one()
    month_start = datetime.now(ZoneInfo('Asia/Shanghai')).replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc).replace(tzinfo=None)
    month_count = db.scalar(select(func.count(AnalysisReport.id)).where(AnalysisReport.region_id == user.region_id, AnalysisReport.scope_key == key, AnalysisReport.created_at >= month_start))
    summary.update({'schools': len(schools), 'attentionSchools': sum(s['attention'] > 0 for s in schools), 'reports': counts, 'monthReports': month_count})
    show = lambda v: '样本不足' if v is None else str(v)
    findings = [f"当前范围共{len(schools)}所学校、{summary['students']}名学生，所选主题有效{summary['count']}人，缺测{summary['missing']}人。",
                f"{theme_name}均分为{show(summary['average'])}，分数离散度为{show(summary['dispersion'])}（总体标准差，分）。",
                f"与{previous_wave.name if previous_wave else '无可比历史波次'}比较，配对{summary['pairs']}人，平均变化{show(summary['delta'])}分。",
                f"{summary['attentionSchools']}所学校含关注学生，共{summary['attention']}人；关注状态来自当前名册，不是学校风险定级。",
                '建议先核对缺测与样本覆盖，再结合学校背景开展解释；描述统计不用于因果推断。']
    groups = {key: [{'name': name, **measure(members, current, previous)} for name, members in sorted(mapping.items())] + [{'name': '当前范围', **measure(rows, current, previous)}] for key, mapping in [('stage', by_stage), ('grade', by_grade)]}
    return {'filters': resolved, 'wave': wave_info(wave), 'previousWave': wave_info(previous_wave), 'themeName': theme_name, 'region': db.get(Region, user.region_id).name,
            'asOf': datetime.now(timezone.utc).isoformat(), 'method': METHOD, 'methodNote': METHOD_NOTE, 'minSample': MIN_SAMPLE,
            'summary': summary, 'schools': schools, 'groups': groups, 'findings': findings}


@router.get('/options')
def options(user: User = Depends(bureau), db: Session = Depends(get_db)):
    data = archive_options(user, db)
    waves = db.scalars(select(Wave).where(Wave.region_id == user.region_id, Wave.status.in_(['已发布', '已关闭']))).all()
    data['themes'] = {w.id: [{'id': 'overall', 'name': '综合指数'}] + themes_for(db, w) for w in waves}
    return data


@router.get('')
def overview(f: Filters = Depends(filters), user: User = Depends(bureau), db: Session = Depends(get_db)):
    return aggregate(db, user, f)


@router.get('/export.csv')
def export(f: Filters = Depends(filters), user: User = Depends(bureau), db: Session = Depends(get_db)):
    data = aggregate(db, user, f)
    output = io.StringIO(); writer = csv.writer(output)
    writer.writerow(['学校', '波次', '主题', '学段', '名册数', '有效数', '缺测数', '均分', '比较波次', '配对数', '平均变化(分)', '标准差(分)', '关注学生数', '口径'])
    for s in data['schools']:
        writer.writerow([safe_cell(v) for v in [s['name'], (data['wave'] or {}).get('name'), data['themeName'], f.stage or '全部', s['students'], s['count'], s['missing'], s['average'], (data['previousWave'] or {}).get('name'), s['pairs'], s['delta'], s['dispersion'], s['attention'], METHOD_NOTE]])
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='analysis.export', target_id=f.waveId)); db.commit()
    return Response('\ufeff'+output.getvalue(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="analysis.csv"'})


def report_row(row):
    return {'id': row.id, 'title': row.title, 'createdAt': row.created_at.isoformat()+'Z', 'actorId': row.actor_id}


@router.post('/reports', status_code=201)
def create_report(f: Filters, user: User = Depends(bureau), db: Session = Depends(get_db)):
    data = aggregate(db, user, f)
    if not data['wave'] or not data['summary']['count']:
        raise HTTPException(422, '当前筛选没有有效成绩，无法生成报告')
    _, _, _, key = resolve(db, user, f)
    row = AnalysisReport(id=new_id(), region_id=user.region_id, actor_id=user.id, scope_key=key, title=f"{data['wave']['name']} · {data['themeName']}分析报告"[:240], snapshot=data)
    db.add(row); db.add(AuditLog(id=new_id(), actor_id=user.id, action='analysis.report.create', target_id=row.id)); db.commit()
    return {**report_row(row), 'snapshot': row.snapshot}


@router.get('/reports')
def list_reports(f: Filters = Depends(filters), page: int = Query(1, ge=1), size: int = Query(10, ge=1, le=50), user: User = Depends(bureau), db: Session = Depends(get_db)):
    _, _, _, key = resolve(db, user, f)
    statement = report_query(user, key)
    total = db.scalar(select(func.count()).select_from(statement.subquery()))
    # Sorting full JSON snapshots can exceed MySQL sort_buffer_size as history grows.
    metadata = statement.with_only_columns(AnalysisReport.id, AnalysisReport.title, AnalysisReport.created_at, AnalysisReport.actor_id)
    rows = db.execute(metadata.order_by(AnalysisReport.created_at.desc(), AnalysisReport.id.desc()).offset((page-1)*size).limit(size))
    return {'items': [report_row(r) for r in rows], 'total': total, 'page': page, 'size': size}


def get_report(db, user, ident):
    row = db.scalar(select(AnalysisReport).where(AnalysisReport.id == ident, AnalysisReport.region_id == user.region_id))
    if not row or str(row.snapshot.get('scopeKind', '')).startswith('school-'): raise HTTPException(404, '报告不存在或无权访问')
    return row


@router.get('/reports/{ident}')
def report(ident: str, user: User = Depends(bureau), db: Session = Depends(get_db)):
    row = get_report(db, user, ident)
    return {**report_row(row), 'snapshot': row.snapshot}


@router.get('/reports/{ident}/export.html')
def export_report(ident: str, user: User = Depends(bureau), db: Session = Depends(get_db)):
    row = get_report(db, user, ident); data = row.snapshot
    esc = lambda value: html.escape('—' if value is None else str(value))
    body = ''.join('<tr>'+''.join(f'<td>{esc(s[k])}</td>' for k in ['name', 'count', 'average', 'pairs', 'delta', 'dispersion', 'attention'])+'</tr>' for s in data['schools'])
    findings = ''.join(f'<li>{esc(t)}</li>' for t in data['findings'])
    document = f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>{esc(row.title)}</title><style>body{{font:15px/1.8 system-ui;max-width:1100px;margin:40px auto;color:#142443}}table{{border-collapse:collapse;width:100%}}td,th{{border:1px solid #dbe4ef;padding:8px}}th{{background:#eef5ff}}small{{color:#60718c}}@media print{{body{{margin:0}}}}</style><h1>{esc(row.title)}</h1><p>{esc(data['region'])} · 学段：{esc(data['filters']['stage'] or '全部')} · 学校范围：{esc(data['schools'][0]['name'] if data['filters']['schoolId'] and data['schools'] else '全部学校')}</p><p>报告编号：{esc(row.id)} · 生成时间(UTC)：{esc(row.created_at)} · 操作人：{esc(row.actor_id)}</p><p>数据读取：{esc(data['asOf'])} · 比较波次：{esc((data['previousWave'] or {}).get('name'))}</p><h2>统计摘要</h2><ol>{findings}</ol><table><thead><tr><th>学校</th><th>有效数</th><th>均分</th><th>配对数</th><th>变化(分)</th><th>标准差(分)</th><th>关注人数</th></tr></thead><tbody>{body}</tbody></table><p>{esc(data['methodNote'])}</p><small>方法版本：{esc(data['method'])} · 保存快照，非正式签发报告。</small></html>'''
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='analysis.report.export', target_id=row.id)); db.commit()
    return Response(document, media_type='text/html; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="analysis-report.html"', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'"})
