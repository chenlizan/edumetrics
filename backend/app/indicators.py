"""Real regional indicator catalogue and immutable publication snapshots."""
import csv
import hashlib
import io
import json
import re
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, IndicatorConfig, IndicatorVersion, Region, User, utcnow
from .security import current_user, new_id, require_role

router = APIRouter(prefix='/api/v1', tags=['indicators'])
ENTITIES = {'indicators': 'indicator', 'indicator-themes': 'theme', 'indicator-dimensions': 'dimension', 'indicator-tools': 'tool'}
STAGES = ['小学', '初中', '高中']


class ConfigInput(BaseModel):
    model_config = ConfigDict(extra='forbid', validate_default=True)
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=120)
    status: Literal['试运行', '启用', '停用'] = '试运行'
    category: Literal['核心指标', '诊断指标', '背景变量'] = '核心指标'
    themeId: str | None = None
    dimensionId: str | None = None
    toolId: str | None = None
    stages: list[Literal['小学', '初中', '高中']] = Field(default_factory=lambda: STAGES.copy())
    measurement: str = Field(default='', max_length=80)
    frequency: str = Field(default='', max_length=80)
    department: str = Field(default='', max_length=120)
    ownerId: str | None = None
    definition: str = Field(default='', max_length=4000)
    source: str = Field(default='', max_length=2000)
    scoringNote: str = Field(default='', max_length=4000)
    usage: str = Field(default='', max_length=2000)
    dataType: Literal['number', 'text', 'enum'] = 'number'
    lower: Decimal = Field(default=0, allow_inf_nan=False, max_digits=18, decimal_places=6)
    upper: Decimal = Field(default=100, allow_inf_nan=False, max_digits=18, decimal_places=6)
    direction: Literal['positive', 'negative'] = 'positive'
    weight: Decimal = Field(default=1, gt=0, allow_inf_nan=False, max_digits=18, decimal_places=6)
    options: list[str] = Field(default_factory=list, max_length=100)
    toolType: str = Field(default='标准化量表', max_length=80)
    questionCount: int = Field(default=0, ge=0, le=100000)
    note: str = Field(default='', max_length=4000)
    expectedVersion: int | None = Field(default=None, ge=1)

    @model_validator(mode='after')
    def clean(self):
        for key in ['code', 'name', 'department', 'definition', 'source', 'scoringNote', 'usage', 'measurement', 'frequency', 'note', 'toolType']:
            setattr(self, key, getattr(self, key).strip())
        if not self.name or not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{0,49}', self.code) or self.code in ('school_code', 'student_no'):
            raise ValueError('名称不能为空，编码须以字母开头且仅包含字母、数字、下划线或短横线')
        if not self.stages or len(self.stages) != len(set(self.stages)):
            raise ValueError('请选择不重复的适用学段')
        self.options = [v.strip() for v in self.options]
        if self.dataType == 'enum' and (not self.options or any(not v or len(v) > 200 for v in self.options) or len(set(self.options)) != len(self.options)):
            raise ValueError('选项不能为空、重复或超过200字')
        return self


class StatusInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    status: Literal['试运行', '启用', '停用']
    expectedVersion: int = Field(ge=1)


class PublicationInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=120)
    note: str = Field(default='', max_length=4000)
    expectedVersion: int = Field(ge=1)
    token: str | None = None

    @model_validator(mode='after')
    def clean(self):
        self.code, self.name, self.note = self.code.strip(), self.name.strip(), self.note.strip()
        if not self.code or not self.name: raise ValueError('版本编码、名称不能为空')
        return self


def lock_catalogue(db, user):
    require_role(user, 'bureau')
    return db.scalar(select(Region).where(Region.id == user.region_id).with_for_update().execution_options(populate_existing=True))


def revision_check(actual, expected):
    if expected is None or actual != expected: raise HTTPException(409, '数据版本已变化，请刷新后重试；输入已保留')


def commit(db):
    try: db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, '编码或版本名称已存在，请检查后重试') from exc


def get_config(db, user, entity, ident):
    require_role(user, 'bureau')
    row = db.scalar(select(IndicatorConfig).where(IndicatorConfig.id == ident, IndicatorConfig.region_id == user.region_id, IndicatorConfig.entity == entity))
    if not row or row.payload.get('_archived'): raise HTTPException(404, '配置不存在、已归档或无权访问')
    return row


def current_config():
    # Missing keys on historical JSON mean current, for both MySQL and SQLite.
    return func.coalesce(IndicatorConfig.payload['_archived'].as_boolean(), False).is_(False)


def config_row(row, db=None):
    result = {**row.payload, 'id': row.id, 'entity': row.entity, 'code': row.code, 'name': row.name, 'status': row.status, 'version': row.version, 'updatedAt': row.updated_at}
    if db is not None:
        for key in ['theme', 'dimension', 'tool']:
            ref = db.get(IndicatorConfig, row.payload.get(key+'Id')) if row.payload.get(key+'Id') else None
            result[key+'Name'] = ref.name if ref else ''
        owner = db.get(User, row.payload.get('ownerId')) if row.payload.get('ownerId') else None
        result['ownerName'] = owner.name if owner else ''
        if row.entity == 'theme':
            result['dimensionCount'] = db.scalar(select(func.count()).select_from(IndicatorConfig).where(current_config(), IndicatorConfig.region_id == row.region_id, IndicatorConfig.entity == 'dimension', IndicatorConfig.payload['themeId'].as_string() == row.id)) or 0
            result['indicatorCount'] = db.scalar(select(func.count()).select_from(IndicatorConfig).where(current_config(), IndicatorConfig.region_id == row.region_id, IndicatorConfig.entity == 'indicator', IndicatorConfig.payload['themeId'].as_string() == row.id)) or 0
    return result


def validate_config(db, user, entity, cfg):
    def reference(kind, ident):
        try: return get_config(db, user, kind, ident)
        except HTTPException as exc:
            if exc.status_code != 404: raise
            label = {'theme':'主题', 'dimension':'维度', 'tool':'工具'}[kind]
            raise HTTPException(422, f'请选择本区域已有{label}') from exc
    if entity == 'indicator':
        dim = reference('dimension', cfg.dimensionId)
        theme = reference('theme', dim.payload.get('themeId'))
        if cfg.themeId and cfg.themeId != theme.id: raise HTTPException(422, '维度与主题不匹配')
        cfg.themeId = theme.id
        owner = db.get(User, cfg.ownerId) if cfg.ownerId else None
        if not owner or owner.region_id != user.region_id: raise HTTPException(422, '请选择本区域负责人')
        if cfg.category != '背景变量' and cfg.dataType != 'number': raise HTTPException(422, '核心和诊断指标必须为数值')
        if cfg.dataType == 'number' and cfg.upper <= cfg.lower: raise HTTPException(422, '数值上界必须大于下界')
        if cfg.toolId:
            tool = reference('tool', cfg.toolId)
            if not set(cfg.stages).issubset(tool.payload['stages']): raise HTTPException(422, '指标学段超出关联工具范围')
    elif entity == 'dimension': reference('theme', cfg.themeId)


def save_config(db, user, region, entity, cfg, row=None, action=None):
    if row and row.payload.get('_archived'):
        raise HTTPException(409, '该配置已归档，请使用新编码创建配置')
    validate_config(db, user, entity, cfg)
    if row:
        revision_check(row.version, cfg.expectedVersion)
        if cfg.code != row.code: raise HTTPException(422, '创建后编码不能修改')
        row.version += 1
    else:
        row = IndicatorConfig(id=new_id(), region_id=user.region_id, entity=entity, code=cfg.code, version=1)
        db.add(row)
    row.name, row.status, row.updated_at = cfg.name, cfg.status, utcnow()
    row.payload = cfg.model_dump(mode='json', exclude={'expectedVersion', 'code', 'name', 'status'})
    region.indicator_revision += 1
    db.add(AuditLog(id=new_id(), actor_id=user.id, action=f'indicator.{entity}.{action or ("create" if row.version == 1 else "edit")}', target_id=row.id))
    return row


def filtered(db, user, entity, q='', category='', themeId='', dimensionId='', stage='', status='', department=''):
    require_role(user, 'bureau')
    s = select(IndicatorConfig).where(current_config(), IndicatorConfig.region_id == user.region_id, IndicatorConfig.entity == entity)
    if q.strip(): s = s.where(or_(IndicatorConfig.name.contains(q.strip(), autoescape=True), IndicatorConfig.code.contains(q.strip(), autoescape=True)))
    if status: s = s.where(IndicatorConfig.status == status)
    for key, val in [('category', category), ('themeId', themeId), ('dimensionId', dimensionId), ('department', department)]:
        if val: s = s.where(IndicatorConfig.payload[key].as_string() == val)
    if stage: s = s.where(or_(*[IndicatorConfig.payload['stages'][i].as_string() == stage for i in range(3)]))
    return s


def page_rows(db, s, page, size, serializer=None):
    if serializer is None: serializer = lambda row: config_row(row, db)
    total = db.scalar(select(func.count()).select_from(s.order_by(None).subquery())) or 0
    return {'items': [serializer(row) for row in db.scalars(s.offset((page - 1) * size).limit(size)).all()], 'total': total, 'page': page, 'size': size}


@router.get('/indicators/summary')
def summary(q: str = '', category: str = '', themeId: str = '', dimensionId: str = '', stage: str = '', status: str = '', department: str = '', user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = filtered(db, user, 'indicator', q, category, themeId, dimensionId, stage, status, department)
    now = datetime.now(ZoneInfo('Asia/Shanghai'))
    first = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc).replace(tzinfo=None)
    total = lambda statement: db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    return {'total': total(s), 'core': total(s.where(IndicatorConfig.payload['category'].as_string() == '核心指标')),
            'monthlyUpdated': total(s.where(IndicatorConfig.updated_at >= first)),
            'tools': total(filtered(db, user, 'tool')), 'themes': total(filtered(db, user, 'theme', status='启用')),
            'revision': db.get(Region, user.region_id).indicator_revision}


@router.get('/indicators/owners')
def owners(q: str = '', page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    s = select(User).where(User.region_id == user.region_id)
    if q.strip(): s = s.where(or_(User.name.contains(q.strip(), autoescape=True), User.account.contains(q.strip(), autoescape=True)))
    return page_rows(db, s.order_by(User.name, User.id), page, size, lambda u: {'id': u.id, 'name': u.name, 'account': u.account, 'role': u.role})


@router.get('/indicators/export.csv')
def export(q: str = '', category: str = '', themeId: str = '', dimensionId: str = '', stage: str = '', status: str = '', department: str = '', user: User = Depends(current_user), db: Session = Depends(get_db)):
    from .exports import safe_cell
    s = filtered(db, user, 'indicator', q, category, themeId, dimensionId, stage, status, department)
    rows = db.scalars(s.order_by(IndicatorConfig.code).limit(10001)).all()
    if len(rows) > 10000: raise HTTPException(413, '导出超过10000条，请缩小筛选范围')
    out = io.StringIO(); writer = csv.writer(out); writer.writerow(['编码', '名称', '分类', '学段', '状态', '责任部门', '定义', '计分说明'])
    for r in rows: writer.writerow([safe_cell(v) for v in [r.code, r.name, r.payload['category'], '、'.join(r.payload['stages']), r.status, r.payload['department'], r.payload['definition'], r.payload['scoringNote']]])
    db.add(AuditLog(id=new_id(), actor_id=user.id, action='indicator.export', target_id='')); db.commit()
    return Response('\ufeff' + out.getvalue(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="indicators.csv"'})


def mount_resource(path, entity):
    def listing(q: str = '', category: str = '', themeId: str = '', dimensionId: str = '', stage: str = '', status: str = '', department: str = '', page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
        return page_rows(db, filtered(db, user, entity, q, category, themeId, dimensionId, stage, status, department).order_by(IndicatorConfig.code, IndicatorConfig.id), page, size)
    def detail(ident: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
        return config_row(get_config(db, user, entity, ident), db)
    def create(body: ConfigInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
        region = lock_catalogue(db, user)
        row = save_config(db, user, region, entity, body)
        commit(db); return config_row(row, db)
    def edit(ident: str, body: ConfigInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
        region = lock_catalogue(db, user)
        row = save_config(db, user, region, entity, body, get_config(db, user, entity, ident))
        commit(db); return config_row(row, db)
    def status(ident: str, body: StatusInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
        region = lock_catalogue(db, user); row = get_config(db, user, entity, ident)
        cfg = ConfigInput.model_validate({**config_row(row), 'expectedVersion': body.expectedVersion, 'status': body.status}, extra='ignore')
        save_config(db, user, region, entity, cfg, row, 'status'); commit(db); return config_row(row, db)
    for suffix, method, handler in [('', 'GET', listing), ('', 'POST', create), ('/{ident}', 'GET', detail), ('/{ident}', 'PATCH', edit), ('/{ident}/status', 'POST', status)]:
        router.add_api_route('/' + path + suffix, handler, methods=[method], name=f'{entity}_{handler.__name__}', status_code=201 if method == 'POST' and not suffix else 200)


for path, entity in ENTITIES.items(): mount_resource(path, entity)


def make_snapshot(db, user):
    rows = db.scalars(select(IndicatorConfig).where(current_config(), IndicatorConfig.region_id == user.region_id).order_by(IndicatorConfig.code, IndicatorConfig.id)).all()
    configs = {r.id: r for r in rows}
    indicators, refs, inactive_refs = [], set(), []
    for row in rows:
        if row.entity != 'indicator' or row.status != '启用': continue
        cfg = ConfigInput.model_validate(config_row(row), extra='ignore')
        validate_config(db, user, 'indicator', cfg)
        for label, ident in [('主题', cfg.themeId), ('维度', cfg.dimensionId), ('工具', cfg.toolId)]:
            if ident:
                ref = configs.get(ident)
                if not ref:
                    raise HTTPException(422, f'指标「{row.name}」（{row.code}）关联的{label}不存在或已归档，请重新选择')
                if ref.status != '启用':
                    inactive_refs.append(f'指标「{row.name}」（{row.code}）→ {label}「{ref.name}」（{ref.code}）：当前为“{ref.status}”')
                refs.add(ident)
        indicators.append(config_row(row, db))
    if inactive_refs:
        raise HTTPException(422, '关联配置尚未启用：\n' + '\n'.join(inactive_refs))
    if not any(r['category'] == '核心指标' for r in indicators): raise HTTPException(422, '至少启用一个核心指标后才能发布')
    return {'indicators': indicators, 'themes': [config_row(r) for r in rows if r.id in refs and r.entity == 'theme'],
            'dimensions': [config_row(r) for r in rows if r.id in refs and r.entity == 'dimension'], 'tools': [config_row(r) for r in rows if r.id in refs and r.entity == 'tool']}


def token_for(snapshot, revision, body):
    return hashlib.sha256(json.dumps({'snapshot': snapshot, 'revision': revision, 'code': body.code, 'name': body.name, 'note': body.note}, default=str, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def version_row(db, row, detail=False):
    actor = db.get(User, row.actor_id)
    result = {'id': row.id, 'code': row.code, 'name': row.name, 'revision': row.revision, 'note': row.note, 'createdAt': row.created_at, 'actor': actor.name, 'indicatorCount': len(row.snapshot['indicators'])}
    if detail: result['snapshot'] = row.snapshot
    return result


@router.get('/indicator-versions')
def versions(q: str = '', page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    s = select(IndicatorVersion).where(IndicatorVersion.region_id == user.region_id)
    if q.strip(): s = s.where(or_(IndicatorVersion.name.contains(q.strip(), autoescape=True), IndicatorVersion.code.contains(q.strip(), autoescape=True)))
    return page_rows(db, s.order_by(IndicatorVersion.created_at.desc(), IndicatorVersion.id), page, size, lambda r: version_row(db, r))


@router.get('/indicator-versions/{ident}')
def version_detail(ident: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, 'bureau')
    row = db.scalar(select(IndicatorVersion).where(IndicatorVersion.id == ident, IndicatorVersion.region_id == user.region_id))
    if not row: raise HTTPException(404, '版本不存在或无权访问')
    return version_row(db, row, True)


@router.post('/indicator-versions/preview')
def publication_preview(body: PublicationInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    region = lock_catalogue(db, user)
    revision_check(region.indicator_revision, body.expectedVersion)
    snapshot = make_snapshot(db, user)
    return {'revision': region.indicator_revision, 'token': token_for(snapshot, region.indicator_revision, body), 'snapshot': snapshot}


@router.post('/indicator-versions', status_code=201)
def publish(body: PublicationInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    region = lock_catalogue(db, user); revision_check(region.indicator_revision, body.expectedVersion)
    snapshot = make_snapshot(db, user)
    if body.token != token_for(snapshot, region.indicator_revision, body): raise HTTPException(409, '发布内容已变化，请重新预览')
    # JSON snapshots contain no mutable references and are never updated after publication.
    snapshot = json.loads(json.dumps(snapshot, default=str, ensure_ascii=False))
    row = IndicatorVersion(id=new_id(), region_id=user.region_id, code=body.code, name=body.name, revision=region.indicator_revision, snapshot=snapshot, actor_id=user.id, note=body.note)
    db.add(row); db.add(AuditLog(id=new_id(), actor_id=user.id, action='indicator.publish', target_id=row.id)); commit(db)
    return version_row(db, row, True)
