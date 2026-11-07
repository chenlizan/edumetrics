import csv
import io
from copy import deepcopy
from datetime import datetime

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.indicator_results import calculate
from app.models import Assessment, AuditLog, DynamicAssessment, IndicatorConfig, IndicatorVersion, Region, School, User, Wave
from app.security import hasher
from test_api import harness


def post(client, path, body):
    r = client.post('/api/v1/' + path, json=body)
    assert r.status_code in (200,201), r.text
    return r.json()


def configuration(client, suffix=''):
    theme = post(client, 'indicator-themes', {'code': 'THEME'+suffix, 'name':'学业'+suffix, 'status':'启用', 'weight':2})
    dim = post(client, 'indicator-dimensions', {'code':'DIM'+suffix, 'name':'能力'+suffix, 'themeId':theme['id'], 'status':'启用'})
    tool = post(client, 'indicator-tools', {'code':'TOOL'+suffix, 'name':'工具'+suffix, 'status':'启用', 'questionCount':20})
    base = {'name':'指标', 'dimensionId':dim['id'], 'themeId':theme['id'], 'toolId':tool['id'], 'stages':['高中'], 'status':'启用', 'ownerId':'bureau', 'lower':0, 'upper':100}
    rows = []
    for code, extra in [('COREA',{'weight':1}), ('COREB',{'weight':3,'direction':'negative'}), ('DIAG',{'category':'诊断指标'}), ('TEXT',{'category':'背景变量','dataType':'text'}), ('ENUM',{'category':'背景变量','dataType':'enum','options':['A','B']}), ('BGNUM',{'category':'背景变量'})]:
        rows.append(post(client,'indicators',{**base,'code':code+suffix,**extra}))
    return theme, dim, tool, rows


def publish_version(bureau, code='V1'):
    rev = bureau.get('/api/v1/indicators/summary').json()['revision']
    body = {'code':code,'name':code,'expectedVersion':rev}
    preview = post(bureau,'indicator-versions/preview',body)
    return post(bureau,'indicator-versions',{**body,'token':preview['token']})


def publish_wave(bureau, version, code='DYNAMIC', schools=None):
    wave = post(bureau,'waves',{'code':code,'name':code,'kind':'常规监测','startsAt':'2026-10-01','endsAt':'2026-12-01','stages':['高中'],'schoolIds':schools or ['s1','s2'],'assessmentMode':'indicators','indicatorVersionId':version['id']})
    preview = post(bureau,f"waves/{wave['id']}/preview",{'expectedVersion':1})
    return post(bureau,f"waves/{wave['id']}/publish",{'expectedVersion':1,'token':preview['token']})


def dynamic_preview(bureau, wave, values=None, student='1001', school='S1', omit=None):
    headers = next(csv.reader(io.StringIO(bureau.get('/api/v1/imports/template/dynamic-assessments', params={'waveId':wave['id']}).text.lstrip('\ufeff'))))
    row = {**{k:'' for k in headers},'school_code':school,'student_no':student,**(values or {})}
    if omit: headers.remove(omit)
    stream=io.StringIO();writer=csv.DictWriter(stream,headers);writer.writeheader();writer.writerow({k:row[k] for k in headers})
    r=bureau.post('/api/v1/imports/preview',params={'kind':'dynamic-assessments','waveId':wave['id']},files={'file':('result.csv',stream.getvalue().encode(),'text/csv')})
    assert r.status_code==200,r.text
    return r.json()


def test_catalogue_scopes_versions_filters_and_snapshot(harness):
    engine, login = harness; b=login('bureau'); theme,dim,tool,rows=configuration(b)
    for role in ['school','teacher','student']:
        client=login(role)
        for path in ['indicators','indicator-themes','indicator-dimensions','indicator-tools','indicator-versions','indicators/summary','indicators/owners']:
            assert client.get('/api/v1/'+path).status_code==403
    listing=b.get('/api/v1/indicators',params={'page':2,'size':2,'stage':'高中','themeId':theme['id']}).json()
    assert listing['total']==6 and len(listing['items'])==2
    assert b.get('/api/v1/indicators',params={'stage':'小学'}).json()['total']==0
    summary=b.get('/api/v1/indicators/summary',params={'category':'核心指标'}).json()
    assert summary['total']==2 and summary['core']==2 and summary['monthlyUpdated']==2 and summary['tools']==1 and summary['themes']==1
    v=publish_version(b)
    assert len(v['snapshot']['indicators'])==6
    row=rows[0]; body={k:v for k,v in row.items() if k not in ['id','entity','version','updatedAt','themeName','dimensionName','toolName','ownerName']}
    body.update(name='已修改',expectedVersion=row['version'])
    assert b.patch('/api/v1/indicators/'+row['id'],json=body).status_code==200
    assert b.patch('/api/v1/indicators/'+row['id'],json=body).status_code==409
    assert b.get('/api/v1/indicator-versions/'+v['id']).json()['snapshot']['indicators'][0]['name']=='指标'
    assert b.post('/api/v1/indicators',json={**body,'expectedVersion':None}).status_code==409
    assert b.post('/api/v1/indicator-versions',json={'code':'V2','name':'V2','expectedVersion':summary['revision'],'token':'old'}).status_code==409
    with Session(engine) as db:
        db.add(Region(id='other',name='other'));db.add(User(id='other-admin',account='other-admin',name='Other',role='bureau',region_id='other',password_hash=hasher.hash('SecretPass123!')));db.commit()
    other=login('other-admin')
    assert other.get('/api/v1/indicators/'+row['id']).status_code==404
    assert other.get('/api/v1/indicator-versions/'+v['id']).status_code==404


def test_publication_validation_and_decimal_math(harness):
    _,login=harness;b=login('bureau');theme,dim,tool,rows=configuration(b);v=publish_version(b)
    snapshot=v['snapshot']
    r=calculate(snapshot,'高中',{'COREA':'0','COREB':'100','DIAG':'0','TEXT':'备注','ENUM':'A'})
    assert r['score']==0 and r['valid'] and r['complete'] and r['filledCore']==2
    r=calculate(snapshot,'高中',{'COREA':'100','COREB':'0'})
    assert r['score']==100
    assert calculate(snapshot,'高中',{'COREA':'80'})['score'] is None
    assert not calculate(snapshot,'高中',{'TEXT':'仅背景','BGNUM':'0'})['valid']
    assert calculate(snapshot,'高中',{'COREA':'20','COREB':'20'})['score']==65
    for raw in [{'COREA':'NaN'},{'COREA':'101'},{'ENUM':'C'},{'TEXT':'x'*501}]:
        with pytest.raises(Exception): calculate(snapshot,'高中',raw)
    r=b.post('/api/v1/indicator-tools/'+tool['id']+'/status',json={'status':'停用','expectedVersion':1});assert r.status_code==200,r.text
    rev=b.get('/api/v1/indicators/summary').json()['revision']
    assert b.post('/api/v1/indicator-versions/preview',json={'code':'V2','name':'V2','expectedVersion':rev}).status_code==422
    assert b.post('/api/v1/indicators',json={'code':'BADREF','name':'无效引用','dimensionId':'not-here','ownerId':'bureau'}).status_code==422
    assert b.post('/api/v1/indicators',json={'code':'INVALID','name':'x','dimensionId':dim['id'],'ownerId':'bureau','lower':10,'upper':0}).status_code==422


def test_publication_identifies_all_inactive_references(harness):
    _, login = harness
    b = login('bureau')
    theme, dim, tool, rows = configuration(b)
    references = [
        ('indicator-themes', theme, '主题', '试运行'),
        ('indicator-dimensions', dim, '维度', '停用'),
        ('indicator-tools', tool, '工具', '试运行'),
    ]
    for path, ref, _, status in references:
        post(b, f"{path}/{ref['id']}/status", {'status': status, 'expectedVersion': ref['version']})
    # Excluded indicators must not add misleading publication blockers.
    post(b, f"indicators/{rows[0]['id']}/status", {'status': '停用', 'expectedVersion': rows[0]['version']})
    revision = b.get('/api/v1/indicators/summary').json()['revision']
    response = b.post('/api/v1/indicator-versions/preview', json={'code': 'CHECK', 'name': 'CHECK', 'expectedVersion': revision})
    assert response.status_code == 422
    detail = response.json()['detail']
    assert detail.startswith('关联配置尚未启用：\n')
    assert '（COREA）' not in detail
    assert len(detail.splitlines()) == 1 + 5 * 3
    for row in rows[1:]:
        for _, ref, label, status in references:
            assert f'指标「{row["name"]}」（{row["code"]}）→ {label}「{ref["name"]}」（{ref["code"]}）：当前为“{status}”' in detail
    assert b.get('/api/v1/indicator-versions').json()['total'] == 0
    for path, ref, _, _ in references:
        post(b, f"{path}/{ref['id']}/status", {'status': '启用', 'expectedVersion': ref['version'] + 1})
    assert len(publish_version(b)['snapshot']['indicators']) == 5


def test_dynamic_import_scoring_scope_and_history(harness):
    engine,login=harness;b=login('bureau');configuration(b);v=publish_version(b);wave=publish_wave(b,v)
    with Session(engine) as db:
        db.add(Assessment(id='older-p3', student_id='p3', wave_id='w1', score=70, dimensions=[], subjects=[]));db.commit()
    preview=dynamic_preview(b,wave,{'COREA':'20','COREB':'20','DIAG':'0','ENUM':'A'})
    assert not preview['errors'] and preview['calculations'][0]['score']==65
    response=post(b,'imports/commit',{'batchId':preview['batchId']})
    assert post(b,'imports/commit',{'batchId':preview['batchId']})==response
    for role,total in [('bureau',3),('school',2),('teacher',2),('student',1)]:
        client=login(role);data=client.get(f"/api/v1/waves/{wave['id']}/indicator-results").json()
        assert data['total']==total
        assert data['items'][0]['score']==65
        assert client.get('/api/v1/indicator-results/waves').json()['total']==1
    history=login('student').get('/api/v1/students/p1/assessments').json()
    assert history[-1]['assessmentMode']=='indicators' and history[-1]['score']==65 and history[-1]['scores']==[]
    assert history[0]['score']==80
    details=b.get('/api/v1/waves/'+wave['id']).json()
    assert details['completedStudents']==1 and details['coveredSchools']==1 and details['completionRate']==33.3
    assert login('school').get('/api/v1/waves/'+wave['id']).json()['completionRate']==50
    assert '65' in login('teacher').get('/api/v1/exports/students.csv').text
    assert b.get('/api/v1/summary').json()['averageScore'] is None # fixed and dynamic versions must not mix
    assert len(b.get('/api/v1/summary').json()['scoreGroups'])==2


def test_import_conflicts_blank_clear_and_closed_guard(harness):
    engine,login=harness;b=login('bureau');configuration(b);wave=publish_wave(b,publish_version(b))
    a=dynamic_preview(b,wave,{'COREA':'20','COREB':'20'});c=dynamic_preview(b,wave,{'COREA':'80','COREB':'80'})
    post(b,'imports/commit',{'batchId':a['batchId']})
    assert b.post('/api/v1/imports/commit',json={'batchId':c['batchId']}).status_code==409
    empty=dynamic_preview(b,wave,{'TEXT':'仅背景'})
    post(b,'imports/commit',{'batchId':empty['batchId']})
    assert b.get('/api/v1/waves/'+wave['id']).json()['completedStudents']==0
    with Session(engine) as db:
        row=db.get(DynamicAssessment,(wave['id'],'p1'));assert row.version==2 and row.calculated['score'] is None
    pending=dynamic_preview(b,wave,{'COREA':'0'})
    post(b,'waves/'+wave['id']+'/close',{'expectedVersion':2,'reason':'结束'})
    assert b.post('/api/v1/imports/commit',json={'batchId':pending['batchId']}).status_code==409
    assert post(b,'imports/commit',{'batchId':a['batchId']})['status']=='已提交'
    assert login('student').get('/api/v1/indicator-results/waves').json()['total']==1
    assert login('student').get('/api/v1/waves/'+wave['id']+'/indicator-results').status_code==200


def test_import_validation_and_mode_separation(harness):
    _,login=harness;b=login('bureau');configuration(b);v=publish_version(b);wave=publish_wave(b,v,schools=['s1'])
    for values in [{'COREA':'101'},{'ENUM':'unknown'},{'COREA':'inf'}]:
        assert dynamic_preview(b,wave,values)['errors']
    assert dynamic_preview(b,wave,student='2001',school='S2')['errors']
    assert dynamic_preview(b,wave,omit='COREA')['errors']
    csv_body=f'school_code,student_no,wave_code,score\nS1,1001,{wave["code"]},90\n'
    r=b.post('/api/v1/imports/preview?kind=assessments',files={'file':('a.csv',csv_body.encode(),'text/csv')})
    assert r.json()['errors']
    assert b.get('/api/v1/imports/template/dynamic-assessments?waveId=w1').status_code==422
    assert login('school').post('/api/v1/imports/preview?kind=dynamic-assessments&waveId='+wave['id'],files={'file':('a.csv',b'a','text/csv')}).status_code==403
    assert b.post('/api/v1/waves',json={'code':'NOCORE','name':'none','kind':'常规监测','startsAt':'2026-10-01','endsAt':'2026-11-01','schoolIds':['s1'],'stages':['小学'],'assessmentMode':'indicators','indicatorVersionId':v['id']}).status_code==422
    copied=post(b,'waves/'+wave['id']+'/copy',{ 'expectedVersion':2, **{k:wave[k] for k in ['name','kind','startsAt','endsAt','schoolIds','stages','assessmentMode','indicatorVersionId']},'code':'COPY'})
    assert copied['assessmentMode']=='indicators' and copied['status']=='草稿'


def test_indicator_configuration_import(harness):
    _,login=harness;b=login('bureau');theme,dim,tool,rows=configuration(b)
    headers=next(csv.reader(io.StringIO(b.get('/api/v1/imports/template/indicators').text.lstrip('\ufeff'))))
    row={k:'' for k in headers};row.update(code='IMPORTED',name='导入指标',category='核心指标',theme_code=theme['code'],dimension_code=dim['code'],tool_code=tool['code'],stages='高中',status='启用',owner_account='bureau',lower='0',upper='10',weight='1',direction='positive',dataType='number')
    def preview():
        stream=io.StringIO();w=csv.DictWriter(stream,headers);w.writeheader();w.writerow(row)
        return b.post('/api/v1/imports/preview?kind=indicators',files={'file':('i.csv',stream.getvalue().encode(),'text/csv')}).json()
    a=preview();assert not a['errors'];post(b,'imports/commit',{'batchId':a['batchId']})
    second=preview();post(b,'imports/commit',{'batchId':second['batchId']})
    assert b.get('/api/v1/indicators?q=IMPORTED').json()['items'][0]['version']==2
    stale=preview();post(b,'indicator-themes',{'code':'NEW','name':'new'})
    assert b.post('/api/v1/imports/commit',json={'batchId':stale['batchId']}).status_code==409
    row['theme_code']='unknown';assert preview()['errors']


def test_multi_theme_multistage_precision_and_missing(harness):
    _,login=harness;b=login('bureau');_,_,_,rows=configuration(b);snapshot=publish_version(b)['snapshot']
    second={'id':'theme-second','name':'第二主题','weight':'3'}
    extra=deepcopy(next(i for i in snapshot['indicators'] if i['code']=='COREA'));extra.update(id='core-third',code='THIRD',name='第三核心',themeId=second['id'],lower='0',upper='3',weight='1')
    snapshot['themes'].append(second);snapshot['indicators'].append(extra)
    # First theme score 65, second 100/3; no early rounding before weighting.
    full=calculate(snapshot,'高中',{'COREA':'20','COREB':'20','THIRD':'1'})
    assert full['score']==46 and full['themes'][1]['score']==33.33
    missing=calculate(snapshot,'高中',{'COREA':'20','COREB':'20'})
    assert missing['themes'][0]['score']==65 and missing['themes'][1]['score'] is None and missing['score'] is None
    extra['stages']=['小学']
    primary=calculate(snapshot,'小学',{'THIRD':'0'})
    assert primary['score']==0 and primary['requiredCore']==1
    with pytest.raises(Exception):calculate(snapshot,'小学',{'THIRD':'0','COREA':'0'})


def test_stale_preview_and_invalid_batch_leave_no_partial_writes(harness):
    engine,login=harness;b=login('bureau');configuration(b);v=publish_version(b);wave=publish_wave(b,v)
    headers=['school_code','student_no']+[i['code'] for i in v['snapshot']['indicators']]
    stream=io.StringIO();w=csv.DictWriter(stream,headers);w.writeheader()
    w.writerow({'school_code':'S1','student_no':'1001','COREA':'0'})
    w.writerow({'school_code':'S1','student_no':'1002','COREA':'101'})
    batch=b.post('/api/v1/imports/preview',params={'kind':'dynamic-assessments','waveId':wave['id']},files={'file':('bad.csv',stream.getvalue().encode(),'text/csv')}).json()
    assert batch['errors']
    assert b.post('/api/v1/imports/commit',json={'batchId':batch['batchId']}).status_code==409
    with Session(engine) as db:assert not db.scalars(select(DynamicAssessment).where(DynamicAssessment.wave_id==wave['id'])).all()
    rev=b.get('/api/v1/indicators/summary').json()['revision'];body={'code':'CONFLICT','name':'conflict','expectedVersion':rev}
    preview=post(b,'indicator-versions/preview',body)
    post(b,'indicators/'+v['snapshot']['indicators'][0]['id']+'/status',{'expectedVersion':1,'status':'停用'})
    assert b.post('/api/v1/indicator-versions',json={**body,'token':preview['token']}).status_code==409
    assert b.get('/api/v1/indicator-versions?q=CONFLICT').json()['total']==0


def test_result_cross_school_region_and_teacher_reassignment(harness):
    engine,login=harness;b=login('bureau');configuration(b);wave=publish_wave(b,publish_version(b),schools=['s2'])
    for role in ['school','teacher','student']:
        client=login(role)
        assert client.get('/api/v1/waves/'+wave['id']+'/indicator-results').status_code==404
        assert client.get('/api/v1/indicator-results/waves').json()['total']==0
        assert client.get('/api/v1/waves/'+wave['id']+'/indicator-version').status_code==404
    with Session(engine) as db:
        db.add(Region(id='other-region',name='其他区'));db.add(User(id='other-bureau',account='other-bureau',name='Other',role='bureau',region_id='other-region',password_hash=hasher.hash('SecretPass123!')));db.commit()
    client=login('other-bureau')
    assert client.get('/api/v1/waves/'+wave['id']+'/indicator-results').status_code==404
    assert client.get('/api/v1/indicator-results/waves').json()['total']==0


def test_owner_and_configuration_search_beyond_200(harness):
    engine,login=harness;b=login('bureau')
    with Session(engine) as db:
        db.add_all(User(id=f'owner-{n}',account=f'owner-{n:03}',name=f'负责人{n:03}',role='bureau',region_id='region',password_hash='fixture-only') for n in range(205))
        db.add_all(IndicatorConfig(id=f'config-{n}',region_id='region',entity='theme',code=f'T{n:03}',name=f'主题{n:03}',status='启用',version=1,payload={'weight':'1','stages':['高中']}) for n in range(205));db.commit()
    assert b.get('/api/v1/indicators/owners',params={'q':'owner-204'}).json()['items'][0]['id']=='owner-204'
    assert b.get('/api/v1/indicators/owners',params={'page':11,'size':20}).json()['total']==209
    assert b.get('/api/v1/indicator-themes',params={'q':'T204'}).json()['items'][0]['id']=='config-204'
    page=b.get('/api/v1/indicator-themes',params={'page':11,'size':20}).json()
    assert page['total']==205 and len(page['items'])==5
