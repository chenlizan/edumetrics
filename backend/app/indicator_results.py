"""Snapshot-based decimal scoring, scoped results and transactional imports."""
import csv
import io
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .db import get_db
from .models import DynamicAssessment, IndicatorVersion, School, Student, Wave, WaveStudent, utcnow
from .scopes import students_query
from .security import current_user

router = APIRouter(prefix='/api/v1', tags=['indicator-results'])


def decimal(value):
    try:
        result = Decimal(str(value))
        if not result.is_finite(): raise InvalidOperation()
        return result
    except (InvalidOperation, ValueError): raise HTTPException(422, '须为有限数值')


def rounded(value):
    return float(value.quantize(Decimal('.01'), rounding=ROUND_HALF_UP)) if value is not None else None


def calculate(snapshot, stage, raw):
    """Keep full decimal precision through both weighted aggregates."""
    with localcontext() as ctx:
        ctx.prec = 40
        items, standardized, core, valid = [], {}, [], False
        for cfg in snapshot['indicators']:
            code = cfg['code']; value = raw.get(code)
            if value is not None and str(value).strip() == '': value = None
            applicable = stage in cfg['stages']
            if not applicable:
                if value is not None: raise HTTPException(422, f'{code} 不适用于发布时学段')
                continue
            standard = None
            if value is not None:
                if cfg['dataType'] == 'number':
                    number = decimal(value)
                    lower, upper = decimal(cfg['lower']), decimal(cfg['upper'])
                    if upper <= lower or not lower <= number <= upper: raise HTTPException(422, f'{code} 原值须在 {lower} 到 {upper} 之间')
                    value = str(number)
                    if cfg['category'] != '背景变量':
                        standard = Decimal(100) * ((upper - number) if cfg['direction'] == 'negative' else (number - lower)) / (upper - lower)
                        valid = True
                elif cfg['dataType'] == 'enum':
                    value = str(value).strip()
                    if value not in cfg['options']: raise HTTPException(422, f'{code} 须为已配置选项')
                else:
                    value = str(value).strip()
                    if len(value) > 500: raise HTTPException(422, f'{code} 文本最多500字')
            standardized[code] = standard
            items.append({'code': code, 'name': cfg['name'], 'category': cfg['category'], 'themeId': cfg['themeId'], 'raw': value, 'standardScore': rounded(standard)})
            if cfg['category'] == '核心指标': core.append(cfg)
        if not core: raise HTTPException(422, '该学段没有适用核心指标')
        theme_values, themes = {}, []
        for theme in snapshot['themes']:
            members = [i for i in core if i['themeId'] == theme['id']]
            if not members: continue
            total = None
            if all(standardized[i['code']] is not None for i in members):
                denominator = sum(decimal(i['weight']) for i in members)
                total = sum(standardized[i['code']] * decimal(i['weight']) for i in members) / denominator
            theme_values[theme['id']] = total
            themes.append({'id': theme['id'], 'name': theme['name'], 'score': rounded(total), 'weight': theme['weight']})
        composite = None
        if themes and all(v is not None for v in theme_values.values()):
            composite = sum(theme_values[t['id']] * decimal(t['weight']) for t in themes) / sum(decimal(t['weight']) for t in themes)
        return {'items': items, 'themes': themes, 'score': rounded(composite), 'filledCore': sum(standardized[c['code']] is not None for c in core), 'requiredCore': len(core), 'complete': composite is not None, 'valid': valid}


def bound_version(db, wave):
    version = db.get(IndicatorVersion, wave.indicator_version_id) if wave.indicator_version_id else None
    if wave.assessment_mode != 'indicators' or not version or version.region_id != wave.region_id: raise HTTPException(422, '该波次未绑定动态指标版本')
    return version


def wave_indicators(db, wave):
    return [i for i in bound_version(db, wave).snapshot['indicators'] if set(i['stages']).intersection(wave.stages)]


def dynamic_headers(db, wave):
    return ['school_code', 'student_no'] + [i['code'] for i in wave_indicators(db, wave)]


def validate_rows(db, user, wave, rows, expected=None):
    from .waves import guard_write
    guard_write(db, user, wave.id)
    version = bound_version(db, wave)
    headers = dynamic_headers(db, wave)
    errors, prepared, seen = [], [], set()
    if not rows or len(rows) > 10000: return [{'row': 1, 'column': 'file', 'message': '须有1至10000行数据'}], []
    if set(rows[0]) != set(headers): return [{'row': 1, 'column': 'file', 'message': '须包含全部模板列且不能添加未知列'}], []
    for number, row in enumerate(rows, 2):
        try:
            if set(row) != set(headers): raise HTTPException(422, '表头或列数量不正确')
            school = db.scalar(select(School).where(School.region_id == user.region_id, School.code == str(row.get('school_code') or '').strip()))
            student = db.scalar(select(Student).where(Student.school_id == school.id, Student.student_no == str(row.get('student_no') or '').strip())) if school else None
            if not student: raise HTTPException(422, '本区域学校或学生不存在')
            if student.id in seen: raise HTTPException(422, '文件内学生重复')
            seen.add(student.id)
            guard_write(db, user, wave.id, school_id=school.id, student_id=student.id)
            target = db.get(WaveStudent, (wave.id, student.id))
            old = db.get(DynamicAssessment, (wave.id, student.id))
            revision = old.version if old else 0
            if expected is not None and expected.get(student.id) != revision: raise HTTPException(409, '测评结果已变化，请重新预览')
            raw = {key: None if row.get(key) is None or str(row[key]).strip() == '' else str(row[key]).strip() for key in headers[2:]}
            result = calculate(version.snapshot, target.stage, raw)
            prepared.append({'studentId': student.id, 'name': student.name, 'stage': target.stage, 'expectedVersion': revision, 'raw': raw, 'result': result})
        except HTTPException as exc:
            if exc.status_code == 409 and expected is not None: raise
            errors.append({'row': number, 'column': 'file', 'message': str(exc.detail)})
    return errors, prepared


def store_rows(db, wave, prepared):
    for item in prepared:
        row = db.get(DynamicAssessment, (wave.id, item['studentId']))
        if row: row.version += 1
        else:
            row = DynamicAssessment(wave_id=wave.id, student_id=item['studentId'], indicator_version_id=wave.indicator_version_id, version=1)
            db.add(row)
        row.raw, row.calculated, row.valid, row.updated_at = item['raw'], item['result'], item['result']['valid'], utcnow()


@router.get('/waves/{ident}/indicator-version')
def wave_version(ident: str, user=Depends(current_user), db: Session=Depends(get_db)):
    from .waves import get_wave
    from .indicators import version_row
    wave = get_wave(db, user, ident)
    return version_row(db, bound_version(db, wave), True)


@router.get('/indicator-results/waves')
def result_waves(q: str='', page: int=Query(1, ge=1), size: int=Query(20, ge=1, le=200), user=Depends(current_user), db: Session=Depends(get_db)):
    from .indicators import page_rows
    # Closed history remains readable for teachers/students who have a scoped target.
    allowed = students_query(db, user).with_only_columns(Student.id)
    own = select(WaveStudent.wave_id).where(WaveStudent.student_id.in_(allowed))
    s = select(Wave).where(Wave.region_id == user.region_id, Wave.assessment_mode == 'indicators', Wave.status.in_(['已发布','已关闭']))
    if user.role != 'bureau': s = s.where(Wave.id.in_(own))
    if q.strip(): s = s.where(or_(Wave.name.contains(q.strip(), autoescape=True), Wave.code.contains(q.strip(), autoescape=True)))
    return page_rows(db, s.order_by(Wave.starts_at.desc(), Wave.id), page, size, lambda w: {'id': w.id, 'name': w.name, 'code': w.code, 'status': w.status, 'indicatorVersionId': w.indicator_version_id})


@router.get('/waves/{ident}/indicator-results')
def results(ident: str, q: str='', page: int=Query(1, ge=1), size: int=Query(20, ge=1, le=200), user=Depends(current_user), db: Session=Depends(get_db)):
    from .indicators import page_rows, version_row
    wave = db.scalar(select(Wave).where(Wave.id == ident, Wave.region_id == user.region_id, Wave.status.in_(['已发布','已关闭'])))
    if not wave: raise HTTPException(404, '波次不存在或无权访问')
    version = bound_version(db, wave)
    allowed = students_query(db, user).with_only_columns(Student.id)
    s = select(Student).join(WaveStudent, WaveStudent.student_id == Student.id).where(WaveStudent.wave_id == ident, Student.id.in_(allowed))
    if user.role != 'bureau' and not db.scalar(s.limit(1)): raise HTTPException(404, '波次不存在或无权访问')
    if q.strip(): s = s.where(or_(Student.name.contains(q.strip(), autoescape=True), Student.student_no.contains(q.strip(), autoescape=True)))
    students = db.scalars(s.order_by(Student.student_no, Student.id).offset((page-1)*size).limit(size)).all()
    records = {r.student_id: r for r in db.scalars(select(DynamicAssessment).where(DynamicAssessment.wave_id == ident, DynamicAssessment.student_id.in_([p.id for p in students]))).all()}
    targets = {r.student_id: r for r in db.scalars(select(WaveStudent).where(WaveStudent.wave_id == ident, WaveStudent.student_id.in_([p.id for p in students]))).all()}
    def serialize(student):
        record = records.get(student.id)
        result = record.calculated if record else calculate(version.snapshot, targets[student.id].stage, {})
        return {'id': student.id, 'name': student.name, 'studentNo': student.student_no, 'school': db.get(School, targets[student.id].school_id).name, 'stage': targets[student.id].stage, 'version': record.version if record else 0, **result}
    # Paginate the scoped query; serialize only the already fetched page.
    from sqlalchemy import func
    total = db.scalar(select(func.count()).select_from(s.subquery())) or 0
    return {'items': [serialize(p) for p in students], 'total': total, 'page': page, 'size': size, 'indicatorVersion': version_row(db, version, True), 'wave': {'id': wave.id, 'name': wave.name, 'status': wave.status}}
