from datetime import timedelta
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import Assessment, GovernanceIssue, GovernanceRepair, GovernanceRule, GovernanceRun, Region, School, Student
from test_api import harness
ROOT='/api/v1/governance'


def revision(c):return c.get(ROOT+'/overview').json()['revision']
def scan(c,domain='',wave=''):
    return c.post(ROOT+'/scans',json={'expectedRevision':revision(c),'domain':domain,'waveId':wave})
def issues(c,**params):return c.get(ROOT+'/issues',params={'size':100,**params}).json()['items']


def test_scan_truth_null_zero_scope_and_reconciliation(harness):
    engine,login=harness;c=login('bureau')
    assert c.get(ROOT+'/overview').json()['runs']==[]
    with Session(engine) as db:
        db.get(Student,'p1').name='  甲同学  '
        db.get(Student,'p2').class_id='c2'
        a=db.scalar(select(Assessment).where(Assessment.wave_id=='w2'));a.score=0;a.dimensions=[None,0,101,80,80,80];db.commit()
    run=scan(c);assert run.status_code==201,run.text
    data=run.json()['snapshot'];assert data['issueCount']==3
    rows=issues(c);assert {r['type'] for r in rows}=={'异常值','逻辑冲突'}
    assert not any(r['fieldKey']=='assessment.score' for r in rows)
    old_ids={r['id'] for r in rows};assert scan(c).status_code==201;assert {r['id'] for r in issues(c)}==old_ids
    with Session(engine) as db:
        db.get(Student,'p1').name='甲同学';db.commit()
    assert scan(c,'student').status_code==201
    done=[r for r in issues(c,status='已解决') if r['fieldKey']=='student.name'];assert len(done)==1
    with Session(engine) as db:db.get(Student,'p1').name=' 甲同学';db.commit()
    assert scan(c,'student').status_code==201
    assert next(r for r in issues(c) if r['fieldKey']=='student.name')['status']=='待处理'
    assert c.get(ROOT+'/overview?domain=student').json()['runs'][0]['snapshot']['records']==3
    with Session(engine) as db:assert db.get(GovernanceRun,run.json()['id']).snapshot==data


def test_rules_validation_status_and_disabled_does_not_resolve(harness):
    _,login=harness;c=login('bureau')
    body={'expectedRevision':0,'name':'联系电话完整性','fieldKey':'student.phone','checkType':'required','severity':'低'}
    r=c.post(ROOT+'/rules',json=body);assert r.status_code==201,r.text
    assert c.post(ROOT+'/rules',json=body).status_code==409
    assert scan(c,'student').status_code==201
    rows=issues(c);assert len(rows)==3 and all(r['type']=='缺失值' for r in rows)
    ident=r.json()['id']
    assert c.post(ROOT+f'/rules/{ident}/status',json={'expectedVersion':1,'enabled':False,'note':'停用测试'}).status_code==200
    assert scan(c,'student').status_code==201
    assert all(r['status']=='待处理' for r in issues(c))
    item=issues(c)[0]
    assert c.post(ROOT+f'/issues/{item["id"]}/actions',json={'expectedVersion':item['version'],'action':'核验解决','note':'不能因停用而关闭'}).status_code==409
    invalid={**body,'expectedRevision':revision(c),'name':'非法范围','checkType':'range','minimum':100,'maximum':0}
    assert c.post(ROOT+'/rules',json=invalid).status_code==422
    assert c.post(ROOT+'/rules',json={**body,'expectedRevision':revision(c),'name':'非法字段','fieldKey':'__dict__'}).status_code==422


def test_processing_verifies_current_source_and_versions(harness):
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:db.get(Student,'p1').name=' 甲同学 ';db.commit()
    scan(c,'student');r=issues(c)[0]
    body={'expectedVersion':r['version'],'action':'开始处理','note':'已联系数据维护人'}
    assert c.post(ROOT+f'/issues/{r["id"]}/actions',json=body).json()['status']=='处理中'
    assert c.post(ROOT+f'/issues/{r["id"]}/actions',json=body).status_code==409
    body.update(expectedVersion=r['version']+1,action='核验解决')
    assert c.post(ROOT+f'/issues/{r["id"]}/actions',json=body).status_code==409
    with Session(engine) as db:db.get(Student,'p1').name='甲同学';db.commit()
    assert c.post(ROOT+f'/issues/{r["id"]}/actions',json=body).json()['status']=='已解决'
    detail=c.get(ROOT+f'/issues/{r["id"]}').json();assert len(detail['events']['items'])==2


def test_atomic_repair_conflict_idempotency_expiry_and_no_score_changes(harness):
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:
        for ident in ['p1','p2']:db.get(Student,ident).name=' '+ident+' '
        a=db.scalar(select(Assessment));a.score=123;db.commit()
    scan(c);preview=c.post(ROOT+'/repairs/preview',json={});assert preview.status_code==201,preview.text
    p=preview.json();assert len(p['changes'])==2 and len(p['skipped'])==1
    with Session(engine) as db:db.get(Student,'p2').name='其他人改过';db.commit()
    assert c.post(ROOT+f'/repairs/{p["id"]}/commit').status_code==409
    with Session(engine) as db:assert db.get(Student,'p1').name==' p1 '
    scan(c);p=c.post(ROOT+'/repairs/preview',json={}).json()
    first=c.post(ROOT+f'/repairs/{p["id"]}/commit');assert first.status_code==200,first.text
    assert c.post(ROOT+f'/repairs/{p["id"]}/commit').json()==first.json()
    with Session(engine) as db:
        assert db.get(Student,'p1').name=='p1';assert db.scalar(select(Assessment)).score==123
        db.get(Student,'p1').name=' p1 ';db.commit()
    scan(c);p=c.post(ROOT+'/repairs/preview',json={}).json()
    with Session(engine) as db:db.get(GovernanceRepair,p['id']).created_at-=timedelta(minutes=16);db.commit()
    assert c.post(ROOT+f'/repairs/{p["id"]}/commit').status_code==409


def test_roles_regions_csrf_and_safe_exports(harness):
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:
        db.add(Region(id='out',name='外区'));db.add(School(id='out',region_id='out',code='OUT',name='外区学校'))
        db.get(Student,'p1').name=' =FORMULA<script> ';db.commit()
    for role in ['school','teacher','student']:
        other=login(role)
        for path in ['/options','/overview','/metadata','/rules','/issues','/mappings','/events','/export.csv','/export.html']:assert other.get(ROOT+path).status_code==403
        assert other.post(ROOT+'/scans',json={'expectedRevision':0}).status_code==403
    assert c.get(ROOT+'/overview?waveId=outside').status_code==404
    assert c.post(ROOT+'/scans',json={'expectedRevision':0},headers={'X-CSRF-Token':'bad'}).status_code==403
    assert scan(c,'student').status_code==201
    csv=c.get(ROOT+'/export.csv').text;assert "' =FORMULA" in csv or "'=FORMULA" in csv
    report=c.get(ROOT+'/export.html').text;assert '<script>' not in report and '&lt;script&gt;' in report
    assert c.get(ROOT+'/issues/missing').status_code==404
    assert c.get(ROOT+'/export.csv?selected=missing').status_code==404
    assert c.post(ROOT+'/repairs/preview',json={'issueIds':['missing']}).status_code==404
    assert c.post(ROOT+'/repairs/missing/commit').status_code==404
    assert all(m['name']!='外区学校' for m in c.get(ROOT+'/mappings?kind=school').json()['items'])


def test_duplicate_identifiers_mapping_and_paging(harness):
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:db.get(Student,'p2').student_no=' 1001 ';db.commit()
    assert scan(c,'student').status_code==201
    assert len(issues(c,issueType='重复ID'))==2
    mapping=c.get(ROOT+'/mappings?domain=student&size=1').json();assert mapping['summary']['mapped']==1 and mapping['total']==3 and len(mapping['items'])==1
    data=c.get(ROOT+'/issues?domain=student&size=1&page=2').json();assert data['total']==2 and len(data['items'])==1
    assert c.get(ROOT+'/issues?q=%25').json()['total']==0


def test_existing_cross_region_objects_and_preview_ownership(harness):
    from app.models import GovernanceEvent, User
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:
        db.get(Student,'p1').name=' 甲同学 '
        db.add(Region(id='external',name='外区'))
        db.add(User(id='external',account='external',password_hash=db.get(User,'bureau').password_hash,name='外区管理员',role='bureau',region_id='external'))
        db.add(User(id='peer',account='peer',password_hash=db.get(User,'bureau').password_hash,name='同区管理员',role='bureau',region_id='region'))
        db.commit()
    scan(c);item=issues(c)[0];preview=c.post(ROOT+'/repairs/preview',json={}).json();ev=c.get(ROOT+'/events').json()['items'][0]
    rule=c.post(ROOT+'/rules',json={'expectedRevision':revision(c),'name':'私有范围规则','fieldKey':'student.phone','checkType':'required'}).json()
    out=login('external');peer=login('peer')
    assert out.get(ROOT+'/overview').json()['summary']['issues']==0
    for path in ['/issues/'+item['id'],'/events/'+ev['id']]:assert out.get(ROOT+path).status_code==404
    assert out.post(ROOT+'/issues/'+item['id']+'/actions',json={'expectedVersion':item['version'],'action':'记录说明','note':'外区尝试'}).status_code==404
    assert out.post(ROOT+'/rules/'+rule['id']+'/status',json={'expectedVersion':1,'enabled':False,'note':'外区尝试'}).status_code==404
    assert out.get(ROOT+'/export.csv',params={'selected':item['id']}).status_code==404
    assert out.post(ROOT+'/repairs/preview',json={'issueIds':[item['id']]}).status_code==404
    for actor in [out,peer]:assert actor.post(ROOT+'/repairs/'+preview['id']+'/commit').status_code==404


def test_dynamic_version_checks_and_metadata_use_published_snapshot(harness):
    from app.models import DynamicAssessment,IndicatorVersion,Wave
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:
        for vid in ['v1','v2']:
            db.add(IndicatorVersion(id=vid,region_id='region',code=vid,name=vid,revision=1,actor_id='bureau',snapshot={'themes':[{'id':vid,'name':'发布主题'+vid}]}))
        db.flush();db.get(Wave,'w1').assessment_mode='dynamic';db.get(Wave,'w1').indicator_version_id='v1'
        db.add(DynamicAssessment(wave_id='w1',student_id='p1',indicator_version_id='v2',raw={},calculated={},valid=False));db.commit()
    run=scan(c,'assessment','w1');assert run.status_code==201
    assert {r['fieldKey'] for r in issues(c,domain='assessment',waveId='w1')}=={'dynamic.valid','dynamic.indicator_version_id'}
    meta=c.get(ROOT+'/metadata?domain=assessment&waveId=w1').json()['items']
    assert any(r['label']=='发布主题v1' for r in meta) and not any(r['label']=='发布主题v2' for r in meta)
    assert c.post(ROOT+'/rules',json={'expectedRevision':revision(c),'name':'越界动态规则','fieldKey':'theme:v1:v1','checkType':'required'}).status_code==422
    with Session(engine) as db:
        row=db.get(DynamicAssessment,('w1','p1'));row.valid=True;row.indicator_version_id='v1';db.commit()
    scan(c,'assessment','w1');assert len(issues(c,status='已解决'))==2


def test_csv_formula_protection_preserves_real_negative_numbers():
    from app.exports import safe_cell
    for value in [' =SUM(1,2)', ' \t@cmd', '-1+2', ' -2+cmd', '+1', '\n=1']:
        assert safe_cell(value).startswith("'")
    for value in [-1, '-1.25', '-2e-3', '0', '普通文字']:
        assert safe_cell(value)==str(value)
