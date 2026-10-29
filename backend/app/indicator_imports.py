"""Catalogue import validation shares the same rules as interactive edits."""
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

from .indicators import ConfigInput, config_row, save_config, validate_config
from .models import IndicatorConfig

CONFIG_HEADERS = ['code', 'name', 'category', 'theme_code', 'dimension_code', 'tool_code', 'stages', 'status', 'owner_account', 'department', 'measurement', 'frequency', 'definition', 'source', 'scoringNote', 'usage', 'dataType', 'lower', 'upper', 'direction', 'weight', 'options']


def prepare_configs(db, user, rows):
    from .models import User
    errors, prepared, seen = [], [], set()
    if not rows or len(rows) > 10000: return [{'row': 1, 'column': 'file', 'message': '须有1至10000行数据'}], []
    if set(rows[0]) != set(CONFIG_HEADERS): return [{'row': 1, 'column': 'file', 'message': '须包含全部指标模板列且不能添加未知列'}], []
    def reference(entity, code, optional=False):
        if not code and optional: return None
        row = db.scalar(select(IndicatorConfig).where(IndicatorConfig.region_id == user.region_id, IndicatorConfig.entity == entity, IndicatorConfig.code == code))
        if not row or row.payload.get('_archived'): raise HTTPException(422, f'{entity} 编码不存在或已归档，请先创建')
        return row.id
    for number, row in enumerate(rows, 2):
        try:
            code = str(row.get('code') or '').strip()
            if code in seen: raise HTTPException(422, '文件内指标编码重复')
            seen.add(code)
            owner = db.scalar(select(User).where(User.region_id == user.region_id, User.account == str(row.get('owner_account') or '').strip()))
            if not owner: raise HTTPException(422, '负责人账号不存在或不在本区域')
            data = {key: value for key, value in row.items() if key in ConfigInput.model_fields and value is not None and str(value).strip() != ''}
            data.update(themeId=reference('theme', str(row.get('theme_code') or '').strip()), dimensionId=reference('dimension', str(row.get('dimension_code') or '').strip()), toolId=reference('tool', str(row.get('tool_code') or '').strip(), True), ownerId=owner.id)
            data['stages'] = [v.strip() for v in str(row.get('stages') or '').split('|') if v.strip()]
            data['options'] = [v.strip() for v in str(row.get('options') or '').split('|') if v.strip()]
            old = db.scalar(select(IndicatorConfig).where(IndicatorConfig.region_id == user.region_id, IndicatorConfig.entity == 'indicator', IndicatorConfig.code == code))
            if old and old.payload.get('_archived'):
                raise HTTPException(422, '指标编码已归档，请使用新编码')
            data['expectedVersion'] = old.version if old else None
            cfg = ConfigInput.model_validate(data)
            validate_config(db, user, 'indicator', cfg)
            prepared.append((old, cfg))
        except (HTTPException, ValidationError) as exc:
            message = str(exc.detail) if isinstance(exc, HTTPException) else '；'.join(e['msg'] for e in exc.errors())
            errors.append({'row': number, 'column': 'file', 'message': message})
    return errors, prepared


def store_configs(db, user, region, prepared):
    for old, cfg in prepared: save_config(db, user, region, 'indicator', cfg, old, 'import')
