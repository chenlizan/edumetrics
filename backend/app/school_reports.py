"""Immutable school report library, including existing analysis snapshots."""
import csv
import hashlib
import html
import io
import json
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import school_analysis, school_intervention
from .analysis import report_row
from .db import get_db
from .exports import safe_cell
from .models import AnalysisReport, AuditLog, School, User
from .school_overview import school_user
from .security import new_id

router = APIRouter(prefix='/api/v1/school-reports', tags=['school-reports'])
KINDS = ['school-analysis', 'school-intervention-report']
LABELS = dict(zip(KINDS, ['学校监测分析报告', '学生干预跟进报告']))


class CaseFilters(BaseModel):
    model_config = ConfigDict(extra='forbid')
    stage: str = Field(default='', max_length=30)
    grade: str = Field(default='', max_length=30)
    classId: str = Field(default='', max_length=36)


class CreateReport(BaseModel):
    model_config = ConfigDict(extra='forbid')
    kind: Literal['school-analysis', 'school-intervention-report']
    analysis: school_analysis.Filters | None = None
    intervention: CaseFilters | None = None


def scope(user):
    return select(AnalysisReport).where(AnalysisReport.region_id == user.region_id,
        AnalysisReport.snapshot['scopeKind'].as_string().in_(KINDS),
        AnalysisReport.snapshot['school']['id'].as_string() == user.school_id)


def get_report(db, user, ident):
    row = db.scalar(scope(user).where(AnalysisReport.id == ident))
    if not row:
        raise HTTPException(404, '报告不存在或无权访问')
    return row


def document(row):
    d = row.snapshot
    f = d['filters']
    class_rows = d.get('classes', d.get('cases', []))
    class_name = next((c.get('name') if 'className' not in c else c['className'] for c in class_rows if c.get('id') == f.get('classId') or c.get('classId') == f.get('classId')), '指定班级') if f.get('classId') else '全部'
    scope_text = ' · '.join([f"学段：{f.get('stage') or '全部'}", f"年级：{f.get('grade') or '全部'}", f"班级范围：{class_name}"])
    if d['scopeKind'] == KINDS[0]:
        keys = ['name', 'students', 'count', 'missing', 'average', 'pairs', 'delta', 'dispersion', 'attention']
        columns = ['班级', '名册数', '有效数', '缺测数', '均分', '配对数', '变化(分)', '标准差', '关注数']
        rows = [[c.get(k) for k in keys] for c in d['classes']]
        summary = d['summary']
        stats = [['班级', summary['classes']], ['名册学生', summary['students']], ['有效样本', summary['count']], ['均分', summary['average']]]
        subtitle = f"{(d.get('wave') or {}).get('name', '—')} · {d['themeName']}"
        notes = d['findings']
    else:
        columns = school_intervention.HEADERS
        rows = [[c.get(k) for k in school_intervention.FIELDS] for c in d['cases']]
        stats = [[name, d['summary'][key]] for name, key in [('个案','total'),('已制定方案','plans'),('待复核','review'),('已结案','closed')]]
        subtitle = '本校学生干预跟进快照'
        notes = ['结案数量表示流程状态，不代表干预效果或因果改善。']
    return dict(subtitle=subtitle, scope=scope_text, stats=stats, columns=columns, rows=rows, notes=notes, methodNote=d['methodNote'], method=d['method'], asOf=d['asOf'], school=d['school']['name'])


def detail_row(row):
    return {**report_row(row), 'kind': row.snapshot['scopeKind'], 'snapshot': row.snapshot, 'document': document(row)}


@router.get('/options')
def options(user: User = Depends(school_user), db: Session = Depends(get_db)):
    return school_analysis.options(user, db)


@router.get('')
def listing(kind: Literal['', 'school-analysis', 'school-intervention-report'] = '', q: str = Query('', max_length=100), page: int = Query(1, ge=1), size: int = Query(10, ge=1, le=50), user: User = Depends(school_user), db: Session = Depends(get_db)):
    query = scope(user)
    if kind:
        query = query.where(AnalysisReport.snapshot['scopeKind'].as_string() == kind)
    if q.strip():
        query = query.where(AnalysisReport.title.contains(q.strip(), autoescape=True))
    count = lambda statement: db.scalar(select(func.count()).select_from(statement.subquery()))
    total = count(query)
    summary = {k: count(query.where(AnalysisReport.snapshot['scopeKind'].as_string() == k)) for k in KINDS}
    # Sort metadata only: JSON snapshots can exceed MySQL's sort buffer.
    rows = db.execute(query.with_only_columns(AnalysisReport.id, AnalysisReport.title, AnalysisReport.created_at, AnalysisReport.actor_id, AnalysisReport.snapshot['scopeKind'].as_string().label('kind')).order_by(AnalysisReport.created_at.desc(), AnalysisReport.id.desc()).offset((page-1)*size).limit(size))
    return dict(items=[{**report_row(r), 'kind': r.kind} for r in rows], total=total, summary=summary, page=page, size=size)


@router.post('', status_code=201)
def create(body: CreateReport, user: User = Depends(school_user), db: Session = Depends(get_db)):
    if body.kind == KINDS[0]:
        if body.intervention is not None:
            raise HTTPException(422, '监测报告不接受干预筛选')
        result = school_analysis.create_report(body.analysis or school_analysis.Filters(), user, db)
        return detail_row(get_report(db, user, result['id']))
    if body.analysis is not None:
        raise HTTPException(422, '干预报告不接受监测筛选')
    f = (body.intervention or CaseFilters()).model_dump()
    cases = school_intervention.export_rows(db, user, f, '')
    if not cases:
        raise HTTPException(422, '当前筛选没有干预个案，无法生成报告')
    data = dict(scopeKind=KINDS[1], school={'id': user.school_id, 'name': db.get(School, user.school_id).name}, filters=f,
        asOf=datetime.now(timezone.utc).isoformat(), method='school-case-snapshot-v1',
        methodNote='生成时本校当前名册的人工建档，含已结案记录；非自动心理风险诊断。保存后不随个案修改更新，非正式签发。',
        summary=dict(total=len(cases), plans=sum(c['hasPlan'] for c in cases), review=sum(c['status']=='待复核' for c in cases), closed=sum(c['status']=='已结案' for c in cases)), cases=cases)
    row = AnalysisReport(id=new_id(), region_id=user.region_id, actor_id=user.id,
        scope_key=hashlib.sha256(json.dumps({'kind':body.kind,'school':user.school_id,**f},sort_keys=True).encode()).hexdigest(),
        title=f"{data['school']['name']} · 学生干预跟进报告"[:240], snapshot=data)
    db.add(row); db.add(AuditLog(id=new_id(), actor_id=user.id, action='school.report.create', target_id=row.id)); db.commit()
    return detail_row(row)


@router.get('/{ident}')
def detail(ident: str, user: User = Depends(school_user), db: Session = Depends(get_db)):
    return detail_row(get_report(db, user, ident))


@router.get('/{ident}/export.{format}')
def export(ident: str, format: Literal['html', 'csv'], user: User = Depends(school_user), db: Session = Depends(get_db)):
    row = get_report(db, user, ident); d = document(row)
    esc = lambda v: html.escape('—' if v is None else str(v))
    if format == 'csv':
        output = io.StringIO(); writer = csv.writer(output)
        writer.writerow(['报告编号','标题','快照时间','范围','口径',*d['columns']])
        for values in d['rows']:
            writer.writerow([safe_cell(v) for v in [row.id,row.title,d['asOf'],d['scope'],d['methodNote'],*values]])
        content = '\ufeff'+output.getvalue(); media = 'text/csv'
    else:
        heads = ''.join(f'<th>{esc(v)}</th>' for v in d['columns'])
        rows = ''.join('<tr>'+''.join(f'<td>{esc(v)}</td>' for v in values)+'</tr>' for values in d['rows'])
        notes = ''.join(f'<li>{esc(v)}</li>' for v in d['notes'])
        stats = ' · '.join(f'{esc(k)}：{esc(v)}' for k,v in d['stats'])
        content = f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>{esc(row.title)}</title><style>body{{font:14px/1.8 system-ui;max-width:1100px;margin:32px auto;color:#183353}}table{{border-collapse:collapse;width:100%}}th,td{{border:1px solid #dbe4ef;padding:8px;overflow-wrap:anywhere}}th{{background:#eef5ff}}@media print{{body{{margin:0}}}}</style><h1>{esc(row.title)}</h1><p>{esc(d['subtitle'])}</p><p>{esc(d['scope'])}</p><p>报告编号：{esc(row.id)} · 操作人：{esc(row.actor_id)}</p><p>快照时间：{esc(d['asOf'])}</p><p>{stats}</p><ol>{notes}</ol><table><thead><tr>{heads}</tr></thead><tbody>{rows}</tbody></table><p>{esc(d['methodNote'])}</p><small>方法版本：{esc(d['method'])} · 非正式签发报告。</small></html>'''; media = 'text/html'
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='school.report.export.'+format, target_id=row.id)); db.commit()
    return Response(content, media_type=media+'; charset=utf-8', headers={'Content-Disposition':f'attachment; filename="school-report.{format}"','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"})
