import csv
import io

import pytest
from openpyxl import Workbook
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import AuditLog, ImportBatch, Region, School
from test_api import harness


def preview(client, text, filename='schools.csv'):
    response = client.post('/api/v1/imports/preview?kind=schools', files={'file': (filename, text.encode('utf-8'), 'text/csv')})
    assert response.status_code == 200, response.text
    return response.json()


def commit(client, batch, status=200):
    response = client.post('/api/v1/imports/commit', json={'batchId': batch['batchId']})
    assert response.status_code == status, response.text
    return response


def test_school_type_template_and_import_permissions(harness):
    _, login = harness
    bureau = login('bureau')
    response = bureau.get('/api/v1/imports/template/schools')
    assert response.status_code == 200
    assert list(csv.reader(io.StringIO(response.content.decode('utf-8-sig')))) == [['school_code', 'name', 'stage', 'school_type']]
    batch = preview(bureau, 'school_code,name,stage,school_type\nNEW,新学校,高中,公办\n')
    for role in ('school', 'teacher', 'student'):
        client = login(role)
        assert client.get('/api/v1/imports/template/schools').status_code == 403
        assert client.post('/api/v1/imports/preview?kind=schools', files={'file': ('x.csv', b'school_code,name\nX,X\n')}).status_code == 403
        assert client.post('/api/v1/imports/commit', json={'batchId': batch['batchId']}).status_code == 403


def test_csv_school_type_persists_updates_and_batch_retries_are_idempotent(harness):
    engine, login = harness
    bureau = login('bureau')
    batch = preview(bureau, 'school_code,name,stage,school_type\nS1,第一学校,初中, 公办 \nNEW,新学校,高中,民办\n')
    assert batch['errors'] == []
    commit(bureau, batch)
    commit(bureau, batch)
    with Session(engine) as db:
        assert db.get(School, 's1').school_type == '公办'
        assert db.scalar(select(School).where(School.code == 'NEW')).school_type == '民办'
        assert len(db.scalars(select(School).where(School.code == 'NEW')).all()) == 1
        assert len(db.scalars(select(AuditLog).where(AuditLog.action == 'import.schools')).all()) == 1
    row = bureau.get('/api/v1/schools/s1').json()
    assert row['type'] == '公办'
    assert bureau.get('/api/v1/schools?schoolType=民办').json()['items'][0]['type'] == '民办'
    update = preview(bureau, 'school_code,name,stage,school_type\nNEW,新学校,高中,其他\n')
    commit(bureau, update)
    assert bureau.get('/api/v1/schools?schoolType=其他').json()['total'] == 1


def test_xlsx_school_type_uses_same_validation_and_preserves_blank_existing_type(harness):
    engine, login = harness
    with Session(engine) as db:
        db.get(School, 's1').school_type = '公办'
        db.commit()
    book, output = Workbook(), io.BytesIO()
    sheet = book.active
    sheet.append(['school_code', 'name', 'stage', 'school_type'])
    sheet.append(['S1', '第一学校', '初中', None])
    sheet.append(['XLSX', 'Excel学校', '高中', ' 其他 '])
    book.save(output)
    book.close()
    bureau = login('bureau')
    response = bureau.post('/api/v1/imports/preview?kind=schools', files={'file': ('schools.xlsx', output.getvalue(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')})
    assert response.status_code == 200, response.text
    assert response.json()['errors'] == []
    commit(bureau, response.json())
    assert bureau.get('/api/v1/schools/s1').json()['type'] == '公办'
    assert bureau.get('/api/v1/schools?q=Excel学校').json()['items'][0]['type'] == '其他'


@pytest.mark.parametrize('value', ['国有', '小学', '公办/民办', '未知' * 30])
def test_invalid_school_type_blocks_entire_batch(harness, value):
    engine, login = harness
    bureau = login('bureau')
    batch = preview(bureau, f'school_code,name,stage,school_type\nGOOD,合法行,初中,公办\nBAD,非法行,高中,{value}\n')
    assert batch['errors'][0]['row'] == 3
    assert batch['errors'][0]['column'] == 'school_type'
    commit(bureau, batch, 409)
    with Session(engine) as db:
        assert db.scalar(select(School).where(School.code.in_(['GOOD', 'BAD']))) is None


@pytest.mark.parametrize('header', ['schoolType', '学校类型', 'ownership'])
def test_unknown_school_columns_are_not_silently_ignored(harness, header):
    _, login = harness
    bureau = login('bureau')
    batch = preview(bureau, f'school_code,name,stage,{header}\nX,学校,初中,公办\n')
    assert batch['errors'][0]['row'] == 1
    assert batch['errors'][0]['column'] == header
    commit(bureau, batch, 409)


def test_extra_csv_cells_are_rejected(harness):
    _, login = harness
    bureau = login('bureau')
    batch = preview(bureau, 'school_code,name,stage,school_type\nX,学校,初中,公办,多余值\n')
    assert batch['errors'][0]['column'] == 'file'
    commit(bureau, batch, 409)


def test_legacy_templates_blank_types_and_explicit_clear(harness):
    engine, login = harness
    with Session(engine) as db:
        db.get(School, 's1').school_type = '公办'
        db.add(ImportBatch(id='old-preview', actor_id='bureau', kind='schools', rows=[{'school_code': 'S1', 'name': '历史预览学校', 'stage': '初中'}], context={}, status='预览'))
        db.commit()
    bureau = login('bureau')
    commit(bureau, {'batchId': 'old-preview'})
    assert bureau.get('/api/v1/schools/s1').json()['type'] == '公办'
    for content in ['school_code,name,stage\nS1,旧模板,高中\n', 'school_code,name,stage,school_type\nS1,空值模板,高中,  \n']:
        commit(bureau, preview(bureau, content))
        assert bureau.get('/api/v1/schools/s1').json()['type'] == '公办'
    commit(bureau, preview(bureau, 'school_code,name,stage,school_type\nS1,清空类型,高中,未录入\nNEW,新学校,高中,\n'))
    assert bureau.get('/api/v1/schools/s1').json()['type'] is None
    assert bureau.get('/api/v1/schools?schoolType=未录入').json()['total'] == 3


def test_school_type_catalog_counts_full_scope_and_combined_filters(harness):
    engine, login = harness
    with Session(engine) as db:
        db.get(School, 's1').school_type, db.get(School, 's1').stage = '公办', '初中'
        db.get(School, 's2').school_type = '民办'
        db.add_all([School(id=f'typed-{n}', region_id='region', code=f'TYPE-{n}', name=f'民办学校{n}', stage='高中', school_type='民办') for n in range(205)])
        db.add(School(id='untyped', region_id='region', code='UNTYPED', name='未录入学校', stage='小学'))
        db.add(Region(id='other-region', name='其他区域'))
        db.flush()
        db.add(School(id='other-school', region_id='other-region', code='OTHER-TYPE', name='区域外公办学校', school_type='公办'))
        db.commit()
    bureau, school = login('bureau'), login('school')
    data = bureau.get('/api/v1/settings/school-catalog').json()
    assert data['totalSchools'] == 208
    assert data['schoolTypes']['items'] == [{'name': '公办', 'schools': 1, 'students': 2}, {'name': '民办', 'schools': 206, 'students': 1}, {'name': '', 'schools': 1, 'students': 0}]
    assert data['schoolTypes']['unclassified'] == 1
    own = school.get('/api/v1/settings/school-catalog').json()
    assert own['schoolTypes']['items'] == [{'name': '公办', 'schools': 1, 'students': 2}]
    for group in data['schoolTypes']['items']:
        query = {'schoolType': group['name'] or '未录入', 'size': 1}
        assert bureau.get('/api/v1/schools', params=query).json()['total'] == group['schools']
    first = bureau.get('/api/v1/schools?schoolType=民办&stage=高中&q=民办学校&regionId=region&size=1').json()
    assert first['total'] == 205
    assert bureau.get('/api/v1/schools?schoolType=民办&size=1&page=2').json()['items'][0]['id'] != bureau.get('/api/v1/schools?schoolType=民办&size=1').json()['items'][0]['id']
    assert school.get('/api/v1/schools?schoolType=民办').json()['total'] == 0
    assert school.get('/api/v1/schools/other-school').status_code == 404
    assert bureau.get('/api/v1/schools?schoolType=公立').status_code == 422


def test_cross_region_code_rejected_and_commit_revalidates_without_partial_writes(harness):
    engine, login = harness
    bureau = login('bureau')
    batch = preview(bureau, 'school_code,name,stage,school_type\nS1,不应写入的名称,初中,公办\nLATER,预览后发生冲突,高中,民办\n')
    assert batch['errors'] == []
    with Session(engine) as db:
        db.add(Region(id='outside', name='外部区域'))
        db.flush()
        db.add(School(id='outside-school', region_id='outside', code='LATER', name='外部原名称', school_type='其他'))
        db.commit()
    commit(bureau, batch, 409)
    with Session(engine) as db:
        assert db.get(School, 's1').name == '第一学校'
        assert db.get(School, 's1').school_type is None
        assert db.get(School, 'outside-school').school_type == '其他'
    invalid = preview(bureau, 'school_code,name,stage,school_type\nLATER,试图覆盖,高中,公办\n')
    assert invalid['errors'][0]['column'] == 'school_code'


def test_database_rejects_invalid_persisted_type(harness):
    engine, _ = harness
    with Session(engine) as db:
        db.get(School, 's1').school_type = '非法类型'
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
        assert db.get(School, 's1').school_type is None
