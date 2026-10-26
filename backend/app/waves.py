"""Wave management and guards shared by tasks and assessment imports."""
import hashlib
import json
from datetime import date, datetime
from math import isfinite
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import and_, delete, or_, select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import DynamicAssessment, IndicatorVersion, Assessment, AuditLog, ClassRoom, School, Student, Submission, Task, TeacherClass, User, Wave, WaveEvent, WaveSchool, WaveStudent, utcnow
from .security import current_user, new_id, require_role

router = APIRouter(prefix='/api/v1/waves', tags=['waves'])


class WaveConfig(BaseModel):
    model_config = ConfigDict(extra='forbid')
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=120)
    kind: Literal['常规监测', '学业监测', '专项监测']
    startsAt: date
    endsAt: date
    stages: list[Literal['小学', '初中', '高中']] = Field(min_length=1, max_length=3)
    schoolIds: list[str] = Field(min_length=1)
    note: str = Field(default='', max_length=4000)
    assessmentMode: Literal['fixed', 'indicators'] = 'fixed'
    indicatorVersionId: str | None = None

    @model_validator(mode='after')
    def check(self):
        self.code, self.name, self.note = self.code.strip(), self.name.strip(), self.note.strip()
        if not self.code or not self.name:
            raise ValueError('波次编码和名称不能为空')
        if self.endsAt < self.startsAt:
            raise ValueError('结束日期不得早于开始日期')
        if len(set(self.schoolIds)) != len(self.schoolIds) or len(set(self.stages)) != len(self.stages):
            raise ValueError('目标学校或学段不能重复')
        return self


class EditInput(WaveConfig):
    expectedVersion: int = Field(ge=1)


class VersionInput(BaseModel):
    expectedVersion: int = Field(ge=1)


class PreviewInput(VersionInput):
    configuration: WaveConfig | None = None


class PublishInput(PreviewInput):
    token: str


class CloseInput(VersionInput):
    reason: str = Field(min_length=1, max_length=2000)


class CopyInput(WaveConfig):
    expectedVersion: int = Field(ge=1)


def paginate(db, statement, page, size, serialize):
    total = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery())) or 0
    rows = db.scalars(statement.offset((page - 1) * size).limit(size)).all()
    return {'items': [serialize(r) for r in rows], 'total': total, 'page': page, 'size': size}


def wave_scope(user):
    q = select(Wave).where(Wave.region_id == user.region_id)
    if user.role != 'bureau':
        school_id = user.school_id
        target = select(WaveSchool.wave_id).where(WaveSchool.school_id == school_id)
        tasks = select(Task.wave_id).where(Task.school_id == school_id)
        results = select(Assessment.wave_id).join(Student).where(Student.school_id == school_id)
        q = q.where(Wave.status.in_(['已发布', '已关闭']), or_(Wave.id.in_(target), and_(Wave.legacy.is_(True), or_(Wave.id.in_(tasks), Wave.id.in_(results)))))
        if user.role in ('teacher', 'student'):
            q = q.where(Wave.status == '已发布')
            if user.role == 'student':
                permitted_students = select(Student.id).where(Student.id == user.student_id)
                permitted_classes = select(Student.class_id).where(Student.id == user.student_id)
            else:
                permitted_classes = select(TeacherClass.class_id).where(TeacherClass.user_id == user.id)
                permitted_students = select(Student.id).where(Student.class_id.in_(permitted_classes), Student.school_id == user.school_id)
            own_targets = select(WaveStudent.wave_id).where(WaveStudent.student_id.in_(permitted_students))
            own_results = select(Assessment.wave_id).where(Assessment.student_id.in_(permitted_students))
            own_tasks = select(Task.wave_id).where(Task.school_id == user.school_id, or_(Task.class_id.in_(permitted_classes), Task.id.in_(select(Submission.task_id).where(Submission.class_id.in_(permitted_classes)))))
            q = q.where(or_(Wave.id.in_(own_targets), and_(Wave.legacy.is_(True), or_(Wave.id.in_(own_results), Wave.id.in_(own_tasks)))))
    return q


def get_wave(db, user, ident, lock=False):
    q = wave_scope(user).where(Wave.id == ident)
    row = db.scalar(q.with_for_update().execution_options(populate_existing=True) if lock else q)
    if not row:
        raise HTTPException(404, '波次不存在或无权访问')
    return row


def version_check(wave, version):
    if wave.version != version:
        raise HTTPException(409, '波次版本已变化，请刷新后重试；表单内容已保留')


def config_dict(db, wave, school_ids=None):
    return {'code': wave.code, 'name': wave.name, 'kind': wave.kind, 'startsAt': wave.starts_at.date().isoformat(),
            'endsAt': wave.ends_at.isoformat() if wave.ends_at else None, 'stages': wave.stages, 'note': wave.note,
            'assessmentMode': wave.assessment_mode, 'indicatorVersionId': wave.indicator_version_id,
            'schoolIds': sorted(db.scalars(select(WaveSchool.school_id).where(WaveSchool.wave_id == wave.id)).all()) if school_ids is None else school_ids}


def record(db, user, wave, action, before=None):
    db.add(WaveEvent(id=new_id(), wave_id=wave.id, actor_id=user.id, version=wave.version, action=action,
                     changes={'before': before, 'after': {**config_dict(db, wave), 'status': wave.status, 'closeReason': wave.close_reason}}))
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='wave.' + action, target_id=wave.id))


def commit(db):
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, '波次编码或目标记录冲突，请检查后重试') from exc


def validate_schools(db, user, cfg):
    rows = db.scalars(select(School).where(School.id.in_(cfg.schoolIds), School.region_id == user.region_id)).all()
    if len(rows) != len(cfg.schoolIds):
        raise HTTPException(422, '目标学校不存在或不属于本区域')
    return rows


def apply_config(db, user, wave, cfg):
    validate_schools(db, user, cfg)
    duplicate = db.scalar(select(Wave.id).where(Wave.region_id == user.region_id, Wave.code == cfg.code, Wave.id != wave.id))
    if duplicate:
        raise HTTPException(409, '本区域波次编码已存在')
    if wave.legacy and cfg.assessmentMode != 'fixed': raise HTTPException(422, '历史波次必须保留原固定成绩口径')
    if cfg.assessmentMode == 'indicators':
        version = db.get(IndicatorVersion, cfg.indicatorVersionId) if cfg.indicatorVersionId else None
        if not version or version.region_id != user.region_id: raise HTTPException(422, '请选择本区域已发布指标版本')
        for stage in cfg.stages:
            if not any(i['category'] == '核心指标' and stage in i['stages'] for i in version.snapshot['indicators']):
                raise HTTPException(422, f'指标版本没有适用于{stage}的核心指标')
    elif cfg.indicatorVersionId: raise HTTPException(422, '固定成绩模式不能绑定指标版本')
    wave.assessment_mode, wave.indicator_version_id = cfg.assessmentMode, cfg.indicatorVersionId
    wave.code, wave.name, wave.kind = cfg.code, cfg.name, cfg.kind
    wave.starts_at, wave.ends_at = datetime.combine(cfg.startsAt, datetime.min.time()), cfg.endsAt
    wave.stages, wave.note = list(cfg.stages), cfg.note
    db.flush()
    db.execute(delete(WaveSchool).where(WaveSchool.wave_id == wave.id))
    db.add_all([WaveSchool(wave_id=wave.id, school_id=i) for i in cfg.schoolIds])
    db.flush()


def valid_result(row):
    values = [row.score] + list(row.dimensions or []) + list(row.subjects or [])
    return any(isinstance(v, (int, float)) and not isinstance(v, bool) and isfinite(v) for v in values)


def metrics_batch(db, user, rows):
    ids = [w.id for w in rows]
    targets_q = select(WaveStudent).where(WaveStudent.wave_id.in_(ids))
    schools_q = select(WaveSchool).where(WaveSchool.wave_id.in_(ids))
    if user.role != 'bureau':
        targets_q = targets_q.where(WaveStudent.school_id == user.school_id)
        schools_q = schools_q.where(WaveSchool.school_id == user.school_id)
    targets = db.scalars(targets_q).all()
    results = {(r.wave_id, r.student_id) for r in db.scalars(select(Assessment).where(Assessment.wave_id.in_(ids))).all() if valid_result(r)}
    results.update((r.wave_id, r.student_id) for r in db.scalars(select(DynamicAssessment).where(DynamicAssessment.wave_id.in_(ids), DynamicAssessment.valid.is_(True))).all())
    out = {w.id: {'targetStudents': 0, 'completedStudents': 0, 'targetSchools': 0, 'coveredSchools': 0} for w in rows}
    covered = set()
    for target in targets:
        m = out[target.wave_id]
        m['targetStudents'] += 1
        if (target.wave_id, target.student_id) in results:
            m['completedStudents'] += 1
            covered.add((target.wave_id, target.school_id))
    for target in db.scalars(schools_q).all():
        out[target.wave_id]['targetSchools'] += 1
        out[target.wave_id]['coveredSchools'] += int((target.wave_id, target.school_id) in covered)
    for wave in rows:
        m = out[wave.id]
        known = not wave.legacy and wave.status != '草稿'
        m['completionRate'] = round(m['completedStudents'] * 100 / m['targetStudents'], 1) if known and m['targetStudents'] else None
        m['coverageRate'] = round(m['coveredSchools'] * 100 / m['targetSchools'], 1) if known and m['targetSchools'] else None
    return out


def rows_payload(db, user, rows):
    if user.role in ('teacher', 'student'):
        return [{'id': w.id, 'name': w.name, 'code': w.code, 'date': w.starts_at.date().isoformat(),
                 'year': str(w.starts_at.year), 'startsAt': w.starts_at.date().isoformat(),
                 'endsAt': w.ends_at.isoformat() if w.ends_at else None, 'status': w.status, 'assessmentMode': w.assessment_mode, 'indicatorVersionId': w.indicator_version_id} for w in rows]
    stats = metrics_batch(db, user, rows)
    owners = {u.id: u.name for u in db.scalars(select(User).where(User.id.in_([w.owner_id for w in rows if w.owner_id]))).all()}
    versions = {v.id: v.name for v in db.scalars(select(IndicatorVersion).where(IndicatorVersion.id.in_([w.indicator_version_id for w in rows if w.indicator_version_id]))).all()}
    school_map = {w.id: [] for w in rows}
    targets = select(WaveSchool).where(WaveSchool.wave_id.in_(school_map))
    if user.role != 'bureau': targets = targets.where(WaveSchool.school_id == user.school_id)
    for target in db.scalars(targets).all(): school_map[target.wave_id].append(target.school_id)
    return [{**config_dict(db, w, sorted(school_map[w.id])), 'id': w.id, 'regionId': w.region_id,
             'date': w.starts_at.date().isoformat(), 'year': str(w.starts_at.year),
             'academicYear': w.starts_at.year - int(w.starts_at.month < 9),
             'indicatorVersionName': versions.get(w.indicator_version_id), 'status': w.status, 'version': w.version, 'legacy': w.legacy, 'owner': owners.get(w.owner_id, '历史记录'),
             'publishedAt': w.published_at, 'closedAt': w.closed_at, 'closeReason': w.close_reason, **stats[w.id]}
            for w in rows]


def filters(user, q='', academicYear=None, kind='', status='', stage=''):
    s = wave_scope(user)
    if q.strip():
        s = s.where(or_(Wave.name.contains(q.strip(), autoescape=True), Wave.code.contains(q.strip(), autoescape=True)))
    if academicYear is not None:
        s = s.where(Wave.starts_at >= datetime(academicYear, 9, 1), Wave.starts_at < datetime(academicYear + 1, 9, 1))
    if kind: s = s.where(Wave.kind == kind)
    if status: s = s.where(Wave.status == status)
    if stage: s = s.where(or_(*[Wave.stages[i].as_string() == stage for i in range(3)]))
    return s


@router.get('')
def list_waves(page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=200), q: str = '', academicYear: int | None = Query(None, ge=1900, le=9998), kind: str = '', status: str = '', stage: str = '', user: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = filters(user, q, academicYear, kind, status, stage).order_by(Wave.starts_at.desc(), Wave.id)
    total = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery())) or 0
    rows = db.scalars(statement.offset((page - 1) * size).limit(size)).all()
    return {'items': rows_payload(db, user, rows), 'total': total, 'page': page, 'size': size}


@router.get('/summary')
def summary(q: str = '', academicYear: int | None = Query(None, ge=1900, le=9998), kind: str = '', status: str = '', stage: str = '', user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau', 'school')
    rows = db.scalars(filters(user, q, academicYear, kind, status, stage)).all()
    stats = metrics_batch(db, user, rows)
    known = [stats[w.id] for w in rows if not w.legacy and w.status != '草稿']
    targets = sum(m['targetStudents'] for m in known)
    completed = sum(m['completedStudents'] for m in known)
    years = sorted({w.starts_at.year - int(w.starts_at.month < 9) for w in db.scalars(wave_scope(user)).all()}, reverse=True)
    return {'total': len(rows), 'draft': sum(w.status == '草稿' for w in rows), 'published': sum(w.status == '已发布' for w in rows), 'closed': sum(w.status == '已关闭' for w in rows),
            'completionRate': round(completed * 100 / targets, 1) if targets else None, 'targetStudents': targets, 'completedStudents': completed, 'academicYears': years}


@router.get('/schedule')
def schedule(academicYear: int = Query(..., ge=1900, le=9998), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau', 'school')
    rows = db.scalars(wave_scope(user).where(Wave.starts_at < datetime(academicYear + 1, 9, 1), or_(Wave.ends_at >= date(academicYear, 9, 1), and_(Wave.ends_at.is_(None), Wave.starts_at >= datetime(academicYear, 9, 1)))).order_by(Wave.starts_at, Wave.id)).all()
    return rows_payload(db, user, rows)


def create_record(cfg, user, db, action='create'):
    wave = Wave(id=new_id(), region_id=user.region_id, code=cfg.code, name=cfg.name, starts_at=datetime.combine(cfg.startsAt, datetime.min.time()), status='草稿', legacy=False, owner_id=user.id, version=1)
    db.add(wave)
    try:
        apply_config(db, user, wave, cfg)
        record(db, user, wave, action)
        commit(db)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, '本区域波次编码已存在') from exc
    return rows_payload(db, user, [wave])[0]


@router.post('', status_code=201)
def create(cfg: WaveConfig, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    return create_record(cfg, user, db)


@router.get('/{ident}')
def detail(ident: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau', 'school')
    wave = get_wave(db, user, ident)
    result = rows_payload(db, user, [wave])[0]
    school_ids = result['schoolIds']
    result['schools'] = [{'id': s.id, 'name': s.name} for s in db.scalars(select(School).where(School.id.in_(school_ids))).all()]
    return result


@router.patch('/{ident}')
def edit(ident: str, body: EditInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    wave = get_wave(db, user, ident, True)
    version_check(wave, body.expectedVersion)
    if wave.status != '草稿': raise HTTPException(409, '仅草稿可编辑；发布后配置固定')
    before = {**config_dict(db, wave), 'status': wave.status, 'closeReason': wave.close_reason}
    try:
        apply_config(db, user, wave, body)
        wave.version += 1
        record(db, user, wave, 'edit', before)
        commit(db)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, '本区域波次编码已存在') from exc
    return rows_payload(db, user, [wave])[0]


def roster(db, user, wave, cfg, lock=False):
    schools = validate_schools(db, user, cfg)
    # Lock classes and students in stable order when publishing. Existing data
    # imports update the same rows, so membership cannot change during commit.
    clsq = select(ClassRoom).where(ClassRoom.school_id.in_(cfg.schoolIds)).order_by(ClassRoom.id)
    classes = db.scalars(clsq.with_for_update() if lock else clsq).all()
    class_map = {c.id: c for c in classes}
    sq = select(Student).where(Student.school_id.in_(cfg.schoolIds)).order_by(Student.id)
    students = db.scalars(sq.with_for_update() if lock else sq).all()
    result = {s.id: (s.id, s.school_id, class_map[s.class_id].stage) for s in students if s.class_id in class_map and class_map[s.class_id].stage in cfg.stages}
    excluded = sum(not class_map.get(s.class_id) or not class_map[s.class_id].stage for s in students)
    if wave.legacy:
        prior_results = select(Assessment.student_id).where(Assessment.wave_id == wave.id)
        tasks = db.scalars(select(Task).where(Task.wave_id == wave.id)).all()
        required_query = select(Student).where(or_(
            Student.id.in_(prior_results),
            Student.class_id.in_([t.class_id for t in tasks if t.class_id]),
            Student.school_id.in_([t.school_id for t in tasks if not t.class_id]),
        )).order_by(Student.id)
        required = db.scalars(required_query.with_for_update() if lock else required_query).all()
        for s in required:
            if s.school_id not in cfg.schoolIds:
                raise HTTPException(422, '目标学校必须包含历史任务及测评涉及的学校')
            cls = db.get(ClassRoom, s.class_id)
            result[s.id] = (s.id, s.school_id, cls.stage or '未录入')
    counts = {s.id: 0 for s in schools}
    for _, school_id, _ in result.values(): counts[school_id] += 1
    empty = [s.name for s in schools if not counts[s.id]]
    if empty: raise HTTPException(422, '以下学校没有符合范围的学生：' + '、'.join(empty))
    rows = sorted(result.values())
    payload = {'wave': wave.id, 'version': wave.version, 'configuration': cfg.model_dump(mode='json'), 'students': rows}
    token = hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    return rows, {'token': token, 'targetStudents': len(rows), 'targetSchools': len(schools), 'excludedMissingStage': excluded,
                  'assessmentMode': cfg.assessmentMode, 'indicatorVersionId': cfg.indicatorVersionId,
                  'indicatorVersionName': db.get(IndicatorVersion, cfg.indicatorVersionId).name if cfg.indicatorVersionId else None,
                  'schools': [{'id': s.id, 'name': s.name, 'students': counts[s.id]} for s in schools]}


def preview_config(db, wave, body):
    version_check(wave, body.expectedVersion)
    if wave.legacy:
        if wave.status != '已发布' or body.configuration is None: raise HTTPException(422, '请填写历史波次缺失配置')
        if body.configuration.code != wave.code: raise HTTPException(422, '历史波次编码不能变更')
        return body.configuration
    if wave.status != '草稿' or body.configuration is not None: raise HTTPException(409, '只能发布当前草稿')
    return WaveConfig.model_validate(config_dict(db, wave))


@router.post('/{ident}/preview')
def publish_preview(ident: str, body: PreviewInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    wave = get_wave(db, user, ident)
    cfg = preview_config(db, wave, body)
    return roster(db, user, wave, cfg)[1]


def do_publish(db, user, wave, body, legacy):
    cfg = preview_config(db, wave, body)
    if wave.legacy != legacy: raise HTTPException(409, '波次配置状态已变化')
    rows, info = roster(db, user, wave, cfg, True)
    if info['token'] != body.token: raise HTTPException(409, '目标名单已变化，请重新预览后确认')
    before = {**config_dict(db, wave), 'status': wave.status, 'closeReason': wave.close_reason}
    if legacy: apply_config(db, user, wave, cfg)
    db.add_all([WaveStudent(wave_id=wave.id, student_id=i, school_id=s, stage=stage) for i, s, stage in rows])
    wave.legacy, wave.status, wave.published_at = False, '已发布', utcnow()
    wave.version += 1
    record(db, user, wave, 'configure' if legacy else 'publish', before)
    commit(db)
    return rows_payload(db, user, [wave])[0]


@router.post('/{ident}/publish')
def publish(ident: str, body: PublishInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    return do_publish(db, user, get_wave(db, user, ident, True), body, False)


@router.post('/{ident}/configure')
def configure(ident: str, body: PublishInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    return do_publish(db, user, get_wave(db, user, ident, True), body, True)


@router.post('/{ident}/copy', status_code=201)
def copy(ident: str, body: CopyInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    original = get_wave(db, user, ident, True)
    version_check(original, body.expectedVersion)
    if original.code == body.code: raise HTTPException(422, '复制波次必须填写新编码')
    return create_record(WaveConfig.model_validate(body.model_dump(exclude={'expectedVersion'})), user, db, 'copy')


@router.post('/{ident}/close')
def close(ident: str, body: CloseInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    wave = get_wave(db, user, ident, True)
    version_check(wave, body.expectedVersion)
    if wave.status != '已发布' or wave.legacy: raise HTTPException(409, '只能关闭配置完整的已发布波次')
    if not body.reason.strip(): raise HTTPException(422, '请填写关闭原因')
    before = {**config_dict(db, wave), 'status': wave.status}
    wave.status, wave.closed_at, wave.close_reason = '已关闭', utcnow(), body.reason.strip()
    wave.version += 1
    record(db, user, wave, 'close', before)
    commit(db)
    return rows_payload(db, user, [wave])[0]


@router.get('/{ident}/schools')
def school_progress(ident: str, page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau', 'school')
    wave = get_wave(db, user, ident)
    if wave.legacy: return {'items': [], 'total': 0, 'page': page, 'size': size}
    statement = select(School).join(WaveSchool, WaveSchool.school_id == School.id).where(WaveSchool.wave_id == ident)
    if user.role == 'school': statement = statement.where(School.id == user.school_id)
    targets = db.scalars(select(WaveStudent).where(WaveStudent.wave_id == ident, WaveStudent.school_id.in_(statement.with_only_columns(School.id)))).all()
    valid = {r.student_id for r in db.scalars(select(Assessment).where(Assessment.wave_id == ident)).all() if valid_result(r)}
    valid.update(db.scalars(select(DynamicAssessment.student_id).where(DynamicAssessment.wave_id == ident, DynamicAssessment.valid.is_(True))).all())
    def row(s):
        enrolled = [t for t in targets if t.school_id == s.id]
        done = sum(t.student_id in valid for t in enrolled)
        return {'id': s.id, 'name': s.name, 'targetStudents': len(enrolled), 'completedStudents': done,
                'completionRate': round(done * 100 / len(enrolled), 1) if enrolled else None}
    return paginate(db, statement.order_by(School.name, School.id), page, size, row)


@router.get('/{ident}/events')
def events(ident: str, page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau', 'school')
    get_wave(db, user, ident)
    def event(e):
        actor = db.get(User, e.actor_id)
        changes = e.changes if user.role == 'bureau' else {side: {k: v for k, v in (value or {}).items() if k != 'schoolIds'} if value else None for side, value in e.changes.items()}
        return {'id': e.id, 'actor': actor.name, 'version': e.version, 'action': e.action, 'createdAt': e.created_at, 'changes': changes}
    return paginate(db, select(WaveEvent).where(WaveEvent.wave_id == ident).order_by(WaveEvent.version.desc(), WaveEvent.id), page, size, event)


def guard_write(db, user, wave_id, school_id=None, student_id=None, class_id=None):
    if not wave_id: return
    wave = db.scalar(select(Wave).where(Wave.id == wave_id, Wave.region_id == user.region_id).with_for_update().execution_options(populate_existing=True))
    if not wave: raise HTTPException(422, '波次不在权限范围内')
    if wave.status != '已发布': raise HTTPException(409, '波次未发布或已关闭，不能写入任务或测评数据')
    if wave.legacy: return wave
    if school_id and not db.get(WaveSchool, (wave_id, school_id)):
        raise HTTPException(422, '学校不在波次目标范围内')
    if student_id:
        target = db.get(WaveStudent, (wave_id, student_id))
        if not target or school_id and target.school_id != school_id:
            raise HTTPException(422, '学生不在该校波次发布时的目标名单内')
    if class_id and not db.scalar(select(WaveStudent.student_id).join(Student, Student.id == WaveStudent.student_id).where(WaveStudent.wave_id == wave_id, Student.class_id == class_id, WaveStudent.school_id == school_id).limit(1)):
        raise HTTPException(422, '班级没有波次目标学生')
    return wave
