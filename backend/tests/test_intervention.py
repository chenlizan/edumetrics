import csv
import io
from datetime import datetime
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import Assessment, AuditLog, ClassRoom, DynamicAssessment, IndicatorVersion, InterventionCase, InterventionEvaluation, InterventionGroup, Region, School, Student, Wave
from test_api import harness

ROOT='/api/v1/intervention'


def plan(client,kind='class',ident='c1',version=0):
    return client.post(f'{ROOT}/targets/{kind}/{ident}/transition',json={'action':'制定方案','expectedVersion':version,'note':'学生支持依据','owner':'测试负责人','dueDate':'2026-12-31','plan':'每周开展学习支持，记录执行依据。'})


def test_filter_rollups_paging_and_csv(harness):
    engine,login=harness
    with Session(engine) as db:
        db.add(InterventionCase(id='second',student_id='p3',risk='高风险',kind='学习支持'));db.commit()
    b=login('bureau')
    d=b.get(ROOT+'?kind=class&size=1').json()
    assert d['total']==2 and len(d['items'])==1 and d['summary']['students']==2 and d['summary']['classes']==2
    assert d['summary']['effectRate'] is None and d['counts']=={'school':2,'class':2,'student':2}
    assert d['items'][0]['id']=='c2'
    d=b.get(ROOT+'?kind=school&schoolId=s1&risk=中风险&grade=高一').json()
    assert d['total']==1 and d['items'][0]['count']==1 and d['items'][0]['status']=='未制定'
    assert b.get(ROOT+'?kind=student&topic=学习支持').json()['items'][0]['id']=='p3'
    assert b.get(ROOT+'?q=%25').json()['total']==0
    assert b.get(ROOT+'?kind=student&page=2&size=1').json()['items'][0]['id']=='p2'
    rows=list(csv.reader(io.StringIO(b.get(ROOT+'/export.csv?kind=class&selected=c1').text.lstrip('\ufeff'))))
    assert len(rows)==2 and rows[1][0]=='一班'
    assert b.get(ROOT+'/export.csv?kind=class&selected=missing').status_code==404
    assert b.get(ROOT+'?schoolId=s1&classId=c2').json()['total']==0


def test_group_lifecycle_conflict_audit_and_student_compatibility(harness):
    engine,login=harness;b=login('bureau')
    assert plan(b).status_code==200
    assert plan(b).status_code==409
    assert b.get(ROOT+'/targets/class/c1').json()['plan']['status']=='方案已制定'
    for version,action,status in [(1,'开始跟踪','跟踪中'),(2,'记录行动','跟踪中'),(3,'提交复核','待复核'),(4,'退回跟踪','跟踪中'),(5,'提交复核','待复核'),(6,'复核通过','待结案'),(7,'结案','已结案')]:
        result=b.post(ROOT+'/targets/class/c1/transition',json={'action':action,'expectedVersion':version,'note':'执行记录与复核依据'})
        assert result.status_code==200,result.text
        assert result.json()=={'version':version+1,'status':status}
    assert b.post(ROOT+'/targets/class/c1/transition',json={'action':'记录行动','expectedVersion':8,'note':'不应写入'}).status_code==409
    d=b.get(ROOT+'/targets/class/c1').json();assert len(d['events'])==8 and d['plan']['version']==8
    assert [e['action'] for e in d['events']]==['制定方案','开始跟踪','记录行动','提交复核','退回跟踪','提交复核','复核通过','结案']
    assert d['members'][0]['id']=='p2' and d['target']['students']==2
    assert plan(b,'student','p2',1).status_code==200
    assert b.get('/api/v1/cases/case1').json()['status']=='方案已制定'
    teacher=login('teacher')
    assert teacher.post('/api/v1/cases/case1/transition',json={'action':'复核通过','note':'越权','expectedVersion':2}).status_code==403
    assert teacher.post('/api/v1/cases/case1/transition',json={'action':'开始跟踪','note':'教师继续','expectedVersion':2}).status_code==200
    assert b.get(ROOT+'/targets/student/p2').json()['plan']['status']=='跟踪中'
    with Session(engine) as db: assert db.scalar(select(AuditLog.id).where(AuditLog.action=='intervention.结案'))


def test_authorization_and_validation(harness):
    engine,login=harness;b=login('bureau')
    for role in ['teacher','school','student']:
        c=login(role)
        for path in ['', '/options','/examples','/targets/class/c1','/export.csv','/export.html']:
            assert c.get(ROOT+path).status_code==403
        assert plan(c).status_code==403
        assert c.post(ROOT+'/targets/student/p2/evaluations',json={'expectedVersion':1,'outcome':'有效','note':'x'}).status_code==403
    with Session(engine) as db:
        db.add(Region(id='out',name='外区'));db.add(School(id='out',region_id='out',code='OUT',name='外区学校'));db.add(ClassRoom(id='out',school_id='out',code='OUT',name='外区班级',grade='高一',stage='高中'))
        db.add(Student(id='out',school_id='out',class_id='out',student_no='OUT',name='外区学生'));db.add(InterventionCase(id='out',student_id='out'))
        db.add(Wave(id='out',region_id='out',code='OUT',name='外区波次',starts_at=datetime(2030,1,1)));db.commit()
    for kind in ['school','class','student']:
        assert b.get(f'{ROOT}/targets/{kind}/out').status_code==404
        assert plan(b,kind,'out').status_code==404
    assert b.get(ROOT+'/targets/student/p2?waveId=out').status_code==404
    assert b.get(ROOT+'?schoolId=out').status_code==404
    assert b.post(ROOT+'/targets/class/c1/transition',json={'action':'制定方案','expectedVersion':0,'note':'说明','owner':'   ','plan':'计划','dueDate':'2026-12-31'}).status_code==422
    assert b.post(ROOT+'/targets/class/c1/transition',json={'action':'记录行动','expectedVersion':0,'note':'跳过制定'}).status_code==409
    assert b.post(ROOT+'/targets/class/c1/transition',json={'action':'制定方案','expectedVersion':0,'note':'说明'},headers={'X-CSRF-Token':'bad'}).status_code==403
    assert b.get(ROOT+'/targets/student/p1').status_code==404
    with Session(engine) as db:
        assert db.scalar(select(InterventionGroup).where(InterventionGroup.target_id=='c1')) is None


def test_manual_reviews_latest_outcome_examples_snapshot_and_exports(harness):
    engine,login=harness;b=login('bureau');assert plan(b,'student','p2',1).status_code==200
    assert b.post(ROOT+'/targets/class/c1/evaluations',json={'expectedVersion':1,'outcome':'有效','note':'说明'}).status_code==409
    first=b.post(ROOT+'/targets/student/p2/evaluations',json={'expectedVersion':2,'outcome':'有效','note':'<script>不得执行</script>','waveId':'w2'})
    assert first.status_code==201,first.text
    assert b.get(ROOT+'?kind=student').json()['summary']['effectRate']==100
    assert b.get(ROOT+'/examples').json()['items']==[]
    for version,action in [(3,'开始跟踪'),(4,'提交复核'),(5,'复核通过'),(6,'结案')]:
        assert b.post(ROOT+'/targets/student/p2/transition',json={'action':action,'expectedVersion':version,'note':'依据'}).status_code==200
    assert b.get(ROOT+'/examples').json()['items'][0]['id']=='p2'
    # Same-second reviews are ordered by target version, not UUID/timestamp ties.
    assert b.post(ROOT+'/targets/student/p2/evaluations',json={'expectedVersion':7,'outcome':'待观察','note':'持续观察'}).status_code==201
    assert b.get(ROOT+'?kind=student').json()['summary']['effectRate'] is None
    assert b.get(ROOT+'/examples').json()['items']==[]
    assert b.post(ROOT+'/targets/student/p2/evaluations',json={'expectedVersion':7,'outcome':'有效','note':'过期请求'}).status_code==409
    with Session(engine) as db:
        db.get(Student,'p2').name='=FORMULA<script>';db.commit()
        assert db.get(InterventionEvaluation,first.json()['id']).snapshot==first.json()['snapshot']
    csv_text=b.get(ROOT+'/export.csv?kind=student').text
    assert "'=FORMULA" in csv_text
    report=b.get(ROOT+'/export.html?kind=student')
    assert '<script>' not in report.text and '&lt;script&gt;' in report.text
    assert len(b.get(ROOT+'/targets/student/p2').json()['evaluations'])==2


def test_measurement_zero_null_pairing_and_version_boundaries(harness):
    engine,login=harness;b=login('bureau')
    with Session(engine) as db:
        db.add(InterventionCase(id='p1-case',student_id='p1'))
        a=db.scalar(select(Assessment).where(Assessment.student_id=='p1',Assessment.wave_id=='w2'));a.score=0;a.dimensions=[0,None,75,85,85,85]
        for v in ['v1','v2']:db.add(IndicatorVersion(id=v,region_id='region',code=v,name=v,revision=1,snapshot={'themes':[{'id':'t','name':'主题'}]},actor_id='bureau'))
        db.flush()
        for i,v in [(1,'v1'),(2,'v2'),(3,'v2')]:
            w=Wave(id=f'd{i}',region_id='region',code=f'd{i}',name=f'd{i}',starts_at=datetime(2026,i,1),assessment_mode='indicators',indicator_version_id=v);db.add(w);db.flush()
            db.add(DynamicAssessment(wave_id=w.id,student_id='p1',indicator_version_id=v,valid=True,raw={},calculated={'score':i*10,'themes':[{'id':'t','score':i*20}]}))
        db.commit()
    d=b.get(ROOT+'/targets/student/p1?waveId=w2').json()['comparison']
    assert d['trend'][-1]['target']['score']==0
    assert d['metrics'][0]['before']==80 and d['metrics'][0]['after']==0 and d['metrics'][0]['delta']==-80
    assert d['metrics'][1]['current'] is None and d['metrics'][1]['pairs']==0
    assert b.get(ROOT+'/targets/class/c1?waveId=w2').json()['comparison']['metrics'][0]['current'] is None
    d=b.get(ROOT+'/targets/student/p1?waveId=d2').json()['comparison'];assert d['previousWave'] is None and len(d['trend'])==1
    d=b.get(ROOT+'/targets/student/p1?waveId=d3').json()['comparison'];assert d['previousWave']['id']=='d2' and d['metrics'][0]['delta']==20


def test_group_sample_threshold_and_pairwise_missingness(harness):
    engine,login=harness;b=login('bureau')
    with Session(engine) as db:
        for i in range(5):
            ident=f'pair-{i}'
            db.add(Student(id=ident,school_id='s1',class_id='c1',student_no=ident,name=ident))
            db.flush()
            for wave,score in [('w1',0),('w2',40)]:
                db.add(Assessment(id=f'{ident}-{wave}',student_id=ident,wave_id=wave,score=score,dimensions=[score,None,None,None,None,None],subjects=[]))
        db.commit()
    d=b.get(ROOT+'/targets/class/c1?waveId=w2').json()['comparison']
    # p1/p2 are baseline fixtures: paired aggregation includes only valid shared values.
    assert d['metrics'][0]['pairs']>=5 and d['metrics'][0]['before'] is not None and d['metrics'][0]['after'] is not None
    assert d['metrics'][1]['current'] is None and d['metrics'][1]['after'] is None
    assert d['trend'][-1]['target']['score'] is not None
