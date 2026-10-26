"""Bureau archives: one selected wave, consistent scope for lists and exports."""
import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import exists, or_, select
from sqlalchemy.orm import Session

from .db import get_db
from .exports import safe_cell
from .models import Assessment, AuditLog, ClassRoom, DynamicAssessment, IndicatorVersion, InterventionCase, Region, School, Student, User, Wave
from .scopes import classes_query, get_student, schools_query, students_query, get_class
from .security import current_user, new_id, require_role
from .views import assessment_history, case_row
from .waves import wave_scope

router = APIRouter(prefix='/api/v1/student-archives', tags=['student-archives'])
SUBJECTS = ['语文', '数学', '英语', '物理', '化学', '生物']
DIMENSIONS = ['思想品德', '学业能力', '实践创新', '身心健康', '人文素养', '社会责任']
ATTENTION = ('重点关注', '中风险', '高风险')


def archive_user(user: User = Depends(current_user)):
    # The archive is shared by bureau and school administrators. Scope is
    # applied again by students_query/classes_query for every request.
    require_role(user, 'bureau', 'school', 'teacher')
    return user

# Backward-compatible bureau-only dependency used by the analysis router.
def bureau(user: User = Depends(current_user)):
    require_role(user, 'bureau')
    return user


def wave_for(db, user, wave_id):
    q = select(Wave).where(Wave.region_id == user.region_id, Wave.status.in_(['已发布', '已关闭']))
    if user.role == 'teacher':
        q = wave_scope(user)
    if wave_id:
        wave = db.scalar(q.where(Wave.id == wave_id))
        if not wave:
            raise HTTPException(404, '波次不存在或无权访问')
        return wave
    return db.scalar(q.where(or_(exists(select(Assessment.id).where(Assessment.wave_id == Wave.id)), exists(select(DynamicAssessment.student_id).where(DynamicAssessment.wave_id == Wave.id)))).order_by(Wave.starts_at.desc(), Wave.id.desc()).limit(1))


def wave_info(wave):
    return {'id': wave.id, 'name': wave.name, 'date': wave.starts_at.date().isoformat(), 'mode': wave.assessment_mode, 'indicatorVersionId': wave.indicator_version_id} if wave else None


def filters(schoolId: str = '', stage: str = '', grade: str = '', classId: str = '', q: str = '', risk: str = '', waveId: str = ''):
    return dict(schoolId=schoolId, stage=stage, grade=grade, classId=classId, q=q.strip(), risk=risk, waveId=waveId)


def scoped(db, user, f):
    if user.role == 'teacher' and f.get('classId'):
        get_class(db, user, f['classId'])
    statement = students_query(db, user).join(ClassRoom, Student.class_id == ClassRoom.id)
    for key, field in [('schoolId', Student.school_id), ('classId', Student.class_id), ('stage', ClassRoom.stage), ('grade', ClassRoom.grade)]:
        if f.get(key):
            statement = statement.where(field == f[key])
    if f.get('q'):
        statement = statement.where(or_(Student.name.contains(f['q'], autoescape=True), Student.student_no.contains(f['q'], autoescape=True)))
    if f.get('risk') == '关注':
        statement = statement.where(Student.risk.in_(ATTENTION))
    elif f.get('risk'):
        statement = statement.where(Student.risk == f['risk'])
    return statement


def roster(db, user, f):
    # One query for identities; no per-student history query in a regional list.
    statement = scoped(db, user, f).with_only_columns(Student, School.name, ClassRoom.name, ClassRoom.grade, ClassRoom.stage).order_by(Student.student_no, Student.id)
    return [{'id': s.id, 'name': s.name, 'sid': s.student_no, 'schoolId': s.school_id, 'school': school, 'classId': s.class_id, 'class': cls, 'grade': grade, 'stage': stage, 'gender': s.gender or '', 'risk': s.risk} for s, school, cls, grade, stage in db.execute(statement)]


def results(db, user, wave, f):
    if not wave:
        return {}
    ids = scoped(db, user, f).with_only_columns(Student.id)
    if wave.assessment_mode == 'indicators':
        rows = db.scalars(select(DynamicAssessment).where(DynamicAssessment.wave_id == wave.id, DynamicAssessment.student_id.in_(ids), DynamicAssessment.indicator_version_id == wave.indicator_version_id).where(DynamicAssessment.valid.is_(True))).all()
        return {r.student_id: {'score': r.calculated.get('score'), 'scores': [], 'subjects': [], 'complete': bool(r.calculated.get('complete')), 'mode': 'indicators'} for r in rows}
    rows = db.scalars(select(Assessment).where(Assessment.wave_id == wave.id, Assessment.student_id.in_(ids))).all()
    return {r.student_id: {'score': r.score, 'scores': r.dimensions, 'subjects': r.subjects, 'complete': r.score is not None and len(r.dimensions) == 6 and len(r.subjects) == 6 and all(v is not None for v in r.dimensions + r.subjects), 'mode': 'fixed'} for r in rows}


def avg(values):
    values = [v for v in values if v is not None]
    return round(sum(values) / len(values), 1) if values else None


def at(values, i):
    return values[i] if i < len(values) else None


def rank(value, values):
    valid = [v for v in values if v is not None]
    return {'rank': 1 + sum(v > value for v in valid) if value is not None else None, 'count': len(valid)}


@router.get('/options')
def options(user: User = Depends(archive_user), db: Session = Depends(get_db)):
    schools = db.scalars(schools_query(user).order_by(School.name)).all()
    classes = db.scalars(classes_query(db, user).order_by(ClassRoom.grade, ClassRoom.name)).all()
    waves = db.scalars(select(Wave).where(Wave.region_id == user.region_id, Wave.status.in_(['已发布', '已关闭'])).order_by(Wave.starts_at.desc(), Wave.id.desc())).all()
    if user.role == 'teacher':
        waves = db.scalars(wave_scope(user).order_by(Wave.starts_at.desc(), Wave.id.desc())).all() if classes else []
    default = wave_for(db, user, '')
    return {'region': db.get(Region, user.region_id).name, 'schools': [{'id': s.id, 'name': s.name} for s in schools], 'classes': [{'id': c.id, 'name': c.name, 'schoolId': c.school_id, 'grade': c.grade, 'stage': c.stage} for c in classes], 'waves': [wave_info(w) for w in waves], 'defaultWaveId': default.id if default else ''}


@router.get('')
def archives(f: dict = Depends(filters), page: int = Query(1, ge=1), size: int = Query(15, ge=1, le=100), user: User = Depends(archive_user), db: Session = Depends(get_db)):
    wave = wave_for(db, user, f['waveId'])
    rows = roster(db, user, f)
    scores = results(db, user, wave, f)
    total = len(rows)
    attention = sum(r['risk'] in ATTENTION for r in rows)
    count = sum(r.get('score') is not None for r in scores.values())
    return {'items': [{**r, 'score': scores.get(r['id'], {}).get('score')} for r in rows[(page-1)*size:page*size]], 'page': page, 'size': size, 'total': total, 'wave': wave_info(wave), 'asOf': datetime.now(timezone.utc).isoformat(), 'summary': {'students': total, 'attention': attention, 'attentionRate': round(attention / total * 100, 1) if total else None, 'average': avg([r.get('score') for r in scores.values()]) if user.role != 'teacher' or count >= 5 else None, 'scoreCount': count, 'completeRate': round(sum(r['complete'] for r in scores.values()) / total * 100, 1) if total else None}}


@router.get('/export.csv')
def export(f: dict = Depends(filters), user: User = Depends(archive_user), db: Session = Depends(get_db)):
    wave = wave_for(db, user, f['waveId'])
    rows = roster(db, user, f)
    if len(rows) > 10000:
        raise HTTPException(413, '导出超过10000条，请缩小筛选范围')
    scores = results(db, user, wave, f)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(['学号', '姓名', '学校', '学段', '年级', '班级', '当前风险', '监测波次', '发展指数', '计分口径'])
    for r in rows:
        writer.writerow([safe_cell(r[k]) for k in ['sid', 'name', 'school', 'stage', 'grade', 'class', 'risk']] + [safe_cell(wave.name if wave else ''), safe_cell(scores.get(r['id'], {}).get('score')), safe_cell('指标版本测评' if wave and wave.assessment_mode == 'indicators' else '固定成绩')])
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='students.export', target_id=wave.id if wave else ''))
    db.commit()
    return Response('\ufeff' + output.getvalue(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="student-archives.csv"'})


@router.get('/{student_id}')
def detail(student_id: str, waveId: str = '', user: User = Depends(archive_user), db: Session = Depends(get_db)):
    student = get_student(db, user, student_id)
    wave = wave_for(db, user, waveId)
    cls = db.get(ClassRoom, student.class_id)
    f = {'stage': cls.stage, 'grade': cls.grade}
    peers = roster(db, user, f)
    data = results(db, user, wave, f)
    person = next(r for r in peers if r['id'] == student.id)
    current = data.get(student_id, {'score': None, 'scores': [], 'subjects': []})
    history = assessment_history(db, student_id)
    allowed = list(db.scalars(wave_scope(user).order_by(Wave.starts_at, Wave.id))) if user.role == 'teacher' else []
    if user.role == 'teacher':
        history = [h for h in history if h['waveId'] in {w.id for w in allowed}]
    # Only compare the same scale; do not connect future results to a past selection.
    selected_key = (wave.starts_at.date().isoformat(), wave.id) if wave else ('', '')
    comparable = [h for h in history if wave and (h['date'], h['waveId']) <= selected_key and h['assessmentMode'] == wave.assessment_mode and (h.get('indicatorVersionId') or None) == wave.indicator_version_id]
    if user.role == 'teacher' and wave:
        by_wave = {h['waveId']:h for h in history}
        comparable = [by_wave.get(w.id, dict(waveId=w.id,label=w.name,date=w.starts_at.date().isoformat(),assessmentMode=w.assessment_mode,indicatorVersionId=w.indicator_version_id,score=None,scores=[None]*6,subjects=[None]*6)) for w in allowed if (w.starts_at.date().isoformat(),w.id)<=selected_key and w.assessment_mode==wave.assessment_mode and w.indicator_version_id==wave.indicator_version_id]
    previous = next((h for h in reversed(comparable) if h['waveId'] != wave.id), None) if wave else None
    if user.role == 'teacher' and wave:
        prior_wave = next((w for w in reversed(allowed) if w.starts_at < wave.starts_at and w.assessment_mode == wave.assessment_mode and w.indicator_version_id == wave.indicator_version_id), None)
        previous = next((h for h in history if prior_wave and h['waveId'] == prior_wave.id), None)
    current_score = current['score']
    delta = round(current_score - previous['score'], 1) if previous and previous['score'] is not None and current_score is not None else None
    groups = []
    scope_name = '区域平均' if user.role == 'bureau' else '本校整体平均'
    definitions = [('该生', [person]), ('班级平均', [r for r in peers if r['classId'] == student.class_id]), ('学校平均', [r for r in peers if r['schoolId'] == student.school_id]), (scope_name, peers)]
    if user.role == 'teacher':
        definitions = [definitions[0], definitions[1], ('负责班级同年级平均', peers)]
    for name, members in definitions:
        measures = [data.get(r['id'], {}) for r in members]
        groups.append({'name': name, 'count': sum(r.get('score') is not None for r in measures), 'score': avg([r.get('score') for r in measures]), 'scores': [avg([at(r.get('scores', []), i) for r in measures]) for i in range(6)], 'subjects': [avg([at(r.get('subjects', []), i) for r in measures]) for i in range(6)], 'risks': [sum(r['risk'] == label for r in members) for label in ['正常', '低风险', '重点关注', '中风险', '高风险']]})
    if user.role == 'teacher':
        for group in groups[1:]:
            if group['count'] < 5:
                group['score'] = None
            members = next(m for n,m in definitions if n == group['name'])
            for field in ('scores', 'subjects'):
                group[field] = [v if sum(at(data.get(r['id'], {}).get(field, []), i) is not None for r in members) >= 5 else None for i,v in enumerate(group[field])]
    subjects = []
    if not wave or wave.assessment_mode == 'fixed':
        for i, name in enumerate(SUBJECTS):
            value = at(current['subjects'], i)
            old = at(previous['subjects'], i) if previous else None
            subjects.append({'name': name, 'score': value, 'average': groups[-1]['subjects'][i], **rank(value, [at(r.get('subjects', []), i) for r in data.values()]), 'delta': round(value-old, 1) if value is not None and old is not None else None})
    if user.role == 'teacher':
        for subject in subjects:
            if subject['count'] < 5:
                subject['rank'] = None
    ranking = rank(current_score, [r.get('score') for r in data.values()])
    if user.role == 'teacher' and ranking['count'] < 5:
        ranking['rank'] = None
    cases = db.scalars(select(InterventionCase).where(InterventionCase.student_id == student.id)).all()
    return {'student': person, 'wave': wave_info(wave), 'current': current, 'delta': delta, 'ranking': ranking, 'history': history, 'trend': comparable[-4:], 'subjects': subjects, 'dimensions': DIMENSIONS, 'subjectNames': SUBJECTS, 'groups': groups, 'cases': [case_row(db, row) for row in cases]}
