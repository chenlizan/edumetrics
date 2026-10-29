from copy import deepcopy

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.curate_indicators import archive_test_run, fixtures, history_digest, install
from app.indicator_catalogue import catalogue
from app.indicators import ConfigInput, save_config
from app.indicator_imports import CONFIG_HEADERS, prepare_configs
from app.models import IndicatorConfig, Region, User
from test_api import harness
from test_indicators import configuration, publish_version


def test_curated_catalogue_and_reversible_archive(harness):
    engine, login = harness
    client = login('bureau')
    theme, dim, tool, indicators = configuration(client)
    published = publish_version(client)
    with Session(engine) as db:
        rows = db.scalars(select(IndicatorConfig)).all()
        for index, row in enumerate(rows):
            row.code = f'E2EI123{chr(65 + index)}'
            row.name = row.code+'验收'
        db.commit()
        rows = db.scalars(select(IndicatorConfig)).all()
        originals = {r.id: deepcopy(r.payload) for r in rows}
        before = history_digest(db, 'region')
        result = install(db, db.get(User, 'bureau'), db.get(Region, 'region'), rows, fixtures(rows))
        assert result['created'] == {'theme': 6, 'dimension': 12, 'tool': 6, 'indicator': 18}
        assert result['archived'] == len(rows)
        assert history_digest(db, 'region') == before
        db.commit()
        for ident, payload in originals.items():
            archived = db.get(IndicatorConfig, ident)
            assert archived.status == '停用'
            assert all(archived.payload[k] == v for k, v in payload.items())
            assert archived.payload['_archived'] is True
        rows = db.scalars(select(IndicatorConfig)).all()
        repeat = install(db, db.get(User, 'bureau'), db.get(Region, 'region'), rows, fixtures(rows))
        assert repeat['created'] == {} and repeat['archived'] == 0
        assert repeat['revision'] == result['revision']
        archived = db.get(IndicatorConfig, indicators[0]['id'])
        with pytest.raises(Exception) as err:
            save_config(db, db.get(User, 'bureau'), db.get(Region, 'region'), 'indicator',
                        ConfigInput(code=archived.code, name='不可覆盖'), archived)
        assert err.value.status_code == 409
        active = {r.code:r for r in rows if not r.payload.get('_archived')}
        import_row = dict.fromkeys(CONFIG_HEADERS, '')
        import_row.update(code=archived.code, name='不可导入覆盖', category='核心指标',
            theme_code='EDU_T01', dimension_code='EDU_D01', tool_code='EDU_U01',
            stages='高中', status='试运行', owner_account='bureau')
        errors, prepared = prepare_configs(db, db.get(User,'bureau'), [import_row])
        assert len(errors) == 1 and '已归档' in errors[0]['message'] and not prepared
        # Previously edited curated records are not reset by a maintenance rerun.
        active['EDU_A01'].name = '用户调整的语文指标'
        install(db, db.get(User,'bureau'), db.get(Region,'region'), rows, [])
        assert active['EDU_A01'].name == '用户调整的语文指标'
    summary = client.get('/api/v1/indicators/summary').json()
    assert (summary['total'], summary['core'], summary['tools'], summary['themes']) == (18, 3, 6, 6)
    items = client.get('/api/v1/indicators?size=200').json()['items']
    assert len(items) == 18 and all(i['status'] == '试运行' for i in items)
    assert all(i['definition'] and i['source'] and i['scoringNote'] and i['usage'] and i['ownerId'] for i in items)
    assert sum(i['category'] == '背景变量' for i in items) == 5
    assert sum(i['category'] == '诊断指标' for i in items) == 10
    for entity, count in [('indicator-themes', 6), ('indicator-dimensions', 12), ('indicator-tools', 6)]:
        page = client.get('/api/v1/'+entity).json()
        assert page['total'] == count
        if entity == 'indicator-themes':
            assert all(t['dimensionCount'] == 2 and t['indicatorCount'] == 3 for t in page['items'])
    assert 'E2EI' not in client.get('/api/v1/indicators/export.csv').text
    assert client.get('/api/v1/indicators?status=停用').json()['total'] == 0
    assert client.get('/api/v1/indicators/'+indicators[0]['id']).status_code == 404
    assert client.post('/api/v1/indicators/'+indicators[0]['id']+'/status',json={'status':'启用','expectedVersion':2}).status_code == 404
    assert client.get('/api/v1/indicator-versions/'+published['id']).json()['snapshot'] == published['snapshot']
    # Trial data must not silently become a published operational assessment.
    assert client.post('/api/v1/indicator-versions/preview',json={'code':'NEW','name':'NEW','expectedVersion':summary['revision']}).status_code == 422
    assert client.post('/api/v1/indicators',json={'code':'BAD','name':'引用归档维度','dimensionId':dim['id'],'ownerId':'bureau'}).status_code == 422
    assert client.post('/api/v1/indicator-themes',json={'code':'NORMAL','name':'普通停用主题','status':'停用'}).status_code == 201
    assert client.get('/api/v1/indicator-themes?status=停用').json()['total'] == 1
    assert client.post('/api/v1/indicator-themes',json={'code':'INJECT','name':'不可注入','_archived':True}).status_code == 422


def test_archive_refuses_business_references(harness):
    engine, login = harness
    client = login('bureau')
    theme, _, _, _ = configuration(client)
    with Session(engine) as db:
        row = db.get(IndicatorConfig, theme['id'])
        row.code, row.name = 'E2EI123T', 'E2EI123主题'
        db.commit()
        rows = db.scalars(select(IndicatorConfig)).all()
        revision = db.get(Region, 'region').indicator_revision
        with pytest.raises(ValueError, match='still references a fixture'):
            install(db, db.get(User,'bureau'), db.get(Region,'region'), rows, fixtures(rows))
        assert db.get(Region,'region').indicator_revision == revision
        assert not row.payload.get('_archived')


def test_catalogue_codes_and_content():
    rows = catalogue()
    assert len(rows) == len({r['code'] for r in rows}) == 42
    for row in rows:
        assert row['source'] and row['definition']
        fields = {k:v for k,v in row.items() if k not in ('entity','themeCode','dimensionCode','toolCode')}
        ConfigInput.model_validate(fields)


def test_test_cleanup_is_scoped_and_does_not_seed(harness):
    engine, login = harness
    client = login('bureau')
    for code in ['E2EI123T', 'E2EI1234T', 'EDU_T01']:
        assert client.post('/api/v1/indicator-themes',json={'code':code,'name':code}).status_code == 201
    with Session(engine) as db:
        with pytest.raises(ValueError):
            archive_test_run(db, 'bureau', 'E2EI')
        result = archive_test_run(db, 'bureau', 'E2EI123')
        assert result['created'] == {} and result['archived'] == 1
        db.commit()
    codes = {r['code'] for r in client.get('/api/v1/indicator-themes').json()['items']}
    assert codes == {'E2EI1234T', 'EDU_T01'}
    assert client.get('/api/v1/indicators').json()['total'] == 0
