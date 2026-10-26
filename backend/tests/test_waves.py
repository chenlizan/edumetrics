from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import Assessment, ClassRoom, School, Student
from app.security import new_id
from test_api import harness


def cfg(code='NEW', schools=None):
    return dict(code=code,name='新监测',kind='常规监测',startsAt='2026-09-01',endsAt='2026-11-30',stages=['高中'],schoolIds=schools or ['s1'],note='真实监测')


def prepare(engine):
    with Session(engine) as db:
        for c in db.scalars(select(ClassRoom)).all():c.stage='高中'
        db.commit()


def publish(engine,c,code='NEW',schools=None):
    prepare(engine)
    r=c.post('/api/v1/waves',json=cfg(code,schools));assert r.status_code==201,r.text
    w=r.json();body={'expectedVersion':1}
    p=c.post(f"/api/v1/waves/{w['id']}/preview",json=body);assert p.status_code==200,p.text
    r=c.post(f"/api/v1/waves/{w['id']}/publish",json={**body,'token':p.json()['token']});assert r.status_code==200,r.text
    return r.json()


def test_lifecycle_scope_versions_copy_close(harness):
    engine,login=harness;b,s,t,p=[login(r) for r in ('bureau','school','teacher','student')]
    w=publish(engine,b);path='/api/v1/waves/'+w['id']
    assert w['targetStudents']==2 and w['version']==2 and s.get(path).status_code==200
    other=publish(engine,b,'OTHER',['s2']);assert s.get('/api/v1/waves/'+other['id']).status_code==404
    assert s.post('/api/v1/waves',json=cfg('BAD')).status_code==403
    for c in (t,p):
        assert c.get(path).status_code==403 and c.get('/api/v1/waves/summary').status_code==403
    assert b.patch(path,json={**cfg(),'expectedVersion':2}).status_code==409
    r=b.post(path+'/copy',json={**cfg('COPY'),'expectedVersion':2});assert r.status_code==201,r.text
    assert r.json()['status']=='草稿' and r.json()['version']==1 and r.json()['targetStudents']==0
    assert s.get('/api/v1/waves/'+r.json()['id']).status_code==404
    assert b.post(path+'/close',json={'expectedVersion':1,'reason':'结束'}).status_code==409
    r=b.post(path+'/close',json={'expectedVersion':2,'reason':'提前结束'});assert r.status_code==200,r.text
    assert r.json()['completionRate']==0 and r.json()['status']=='已关闭'
    assert b.post(path+'/publish',json={'expectedVersion':3,'token':'x'}).status_code==409
    assert [e['action'] for e in b.get(path+'/events').json()['items']]==['close','publish','create']
    for e in s.get(path+'/events').json()['items']:assert 'schoolIds' not in e['changes']['after']
    assert b.get('/api/v1/audit-logs?q=wave.close').json()['total']==1


def test_roster_conflict_frozen_counts_and_validation(harness):
    engine,login=harness;b=login('bureau');prepare(engine)
    w=b.post('/api/v1/waves',json=cfg()).json();path='/api/v1/waves/'+w['id'];body={'expectedVersion':1}
    p=b.post(path+'/preview',json=body).json()
    with Session(engine) as db:
        db.add(Student(id='new',school_id='s1',class_id='c1',student_no='1003',name='新增'));db.commit()
    assert b.post(path+'/publish',json={**body,'token':p['token']}).status_code==409
    p=b.post(path+'/preview',json=body).json();assert b.post(path+'/publish',json={**body,'token':p['token']}).status_code==200
    with Session(engine) as db:
        db.get(Student,'p1').class_id='c2';db.get(Student,'p1').school_id='s2'
        db.add(Student(id='later',school_id='s1',class_id='c1',student_no='1004',name='以后新增'))
        db.add_all([Assessment(id=new_id(),wave_id=w['id'],student_id='p1',score=0,dimensions=[],subjects=[]),Assessment(id=new_id(),wave_id=w['id'],student_id='p2',score=None,dimensions=[None]*6,subjects=[None]*6)])
        db.commit()
    r=b.get(path).json();assert (r['targetStudents'],r['completedStudents'],r['completionRate'],r['coverageRate'])==(3,1,33.3,100)
    assert login('school').get(path).json()['completedStudents']==1
    assert b.post('/api/v1/waves',json=cfg()).status_code==409
    for changes in ({'endsAt':'2026-08-01'},{'name':'  '},{'schoolIds':['missing']}):
        assert b.post('/api/v1/waves',json={**cfg('BAD'),**changes}).status_code==422


def test_filter_summary_schedule_edit(harness):
    engine,login=harness;b=login('bureau');publish(engine,b,'ONE',['s1','s2'])
    w=b.post('/api/v1/waves',json={**cfg('TWO'),'startsAt':'2026-08-01','endsAt':'2026-09-30'}).json();path='/api/v1/waves/'+w['id']
    body={**cfg('TWO'),'name':'编辑名称','expectedVersion':1}
    r=b.patch(path,json=body);assert r.status_code==200 and r.json()['version']==2
    assert b.patch(path,json=body).status_code==409
    r=b.get('/api/v1/waves?academicYear=2026&stage=高中&kind=常规监测&size=1').json();assert r['total']==2 and len(r['items'])==1
    r=b.get('/api/v1/waves/summary?academicYear=2026&stage=高中').json();assert (r['total'],r['draft'],r['published'],r['targetStudents'])==(2,1,1,3)
    assert b.get('/api/v1/waves?q=编辑名称').json()['total']==1
    assert b.get('/api/v1/waves?status=已关闭').json()['total']==0
    assert len(b.get('/api/v1/waves/schedule?academicYear=2026').json())==2


def test_write_guards_import_commit_recheck(harness):
    engine,login=harness;b=login('bureau');w=publish(engine,b);path='/api/v1/waves/'+w['id']
    csv='school_code,student_no,wave_code,score\nS1,1001,NEW,0\n'
    r=b.post('/api/v1/imports/preview?kind=assessments',files={'file':('a.csv',csv.encode(),'text/csv')});assert r.status_code==200 and not r.json()['errors'],r.text
    batch=r.json()['batchId'];body={'name':'监测任务','note':'填写','kind':'report','schoolId':'s1','waveId':w['id'],'dueDate':'2026-11-30'}
    r=b.post('/api/v1/tasks',json=body);assert r.status_code==201,r.text
    task=r.json()
    assert b.post('/api/v1/tasks',json={**body,'schoolId':'s2'}).status_code==422
    assert b.post(path+'/close',json={'expectedVersion':2,'reason':'关闭'}).status_code==200
    assert b.post('/api/v1/imports/commit',json={'batchId':batch}).status_code==409
    assert login('school').post('/api/v1/tasks/'+task['id']+'/transition',json={'action':'汇总提交','note':'汇总','expectedVersion':1}).status_code==409
    assert b.post('/api/v1/tasks',json=body).status_code==409
    assert b.post('/api/v1/tasks',json={**body,'waveId':None}).status_code==201


def test_legacy_configuration_keeps_scores(harness):
    engine,login=harness;b=login('bureau');prepare(engine)
    r=b.get('/api/v1/waves/w1').json();assert r['legacy'] and r['completionRate'] is None
    assert login('school').get('/api/v1/waves/w1').status_code==200
    body={'expectedVersion':1,'configuration':cfg('W1')}
    p=b.post('/api/v1/waves/w1/preview',json=body);assert p.status_code==200,p.text
    r=b.post('/api/v1/waves/w1/configure',json={**body,'token':p.json()['token']});assert r.status_code==200,r.text
    assert not r.json()['legacy'] and r.json()['completedStudents']==1
    assert {r['waveId']:r['score'] for r in b.get('/api/v1/students/p1/assessments').json()}['w1']==80


def test_over_200_schools_multistage_empty_targets(harness):
    engine,login=harness;b=login('bureau');prepare(engine)
    with Session(engine) as db:
        db.get(ClassRoom,'c2').stage='初中'
        for i in range(205):db.add(School(id=f'bulk{i}',region_id='region',code=f'B{i}',name=f'学校{i:03}'))
        db.commit()
    assert b.get('/api/v1/schools?size=200').json()['total']==207
    assert len(b.get('/api/v1/schools?size=200&page=2').json()['items'])==7
    w=b.post('/api/v1/waves',json={**cfg('MULTI',['s1','s2']),'stages':['高中','初中']}).json()
    p=b.post('/api/v1/waves/'+w['id']+'/preview',json={'expectedVersion':1});assert p.status_code==200 and p.json()['targetStudents']==3
    w=b.post('/api/v1/waves',json=cfg('EMPTY',['bulk204'])).json()
    assert b.post('/api/v1/waves/'+w['id']+'/preview',json={'expectedVersion':1}).status_code==422


def test_weighted_results_school_isolation_and_selectors(harness):
    engine,login=harness;b=login('bureau');w=publish(engine,b,'WEIGHTED',['s1','s2']);path='/api/v1/waves/'+w['id']
    with Session(engine) as db:
        db.add(Assessment(id=new_id(),wave_id=w['id'],student_id='p3',score=None,dimensions=[0,None],subjects=[]));db.commit()
    assert b.get('/api/v1/waves/summary?q=WEIGHTED').json()['completionRate']==33.3
    assert b.get(path).json()['coverageRate']==50
    s=login('school');r=s.get(path).json();assert r['completionRate']==0 and r['schoolIds']==['s1']
    assert [item['id'] for item in s.get(path+'/schools').json()['items']]==['s1']
    with Session(engine) as db:
        db.add(ClassRoom(id='lower',school_id='s1',code='LOW',name='初中班',stage='初中'));db.flush()
        db.get(Student,'p1').class_id='lower';db.commit()
    draft=b.post('/api/v1/waves',json={**cfg('LOWONLY'),'stages':['初中']}).json()
    p=b.post('/api/v1/waves/'+draft['id']+'/preview',json={'expectedVersion':1}).json()
    r=b.post('/api/v1/waves/'+draft['id']+'/publish',json={'expectedVersion':1,'token':p['token']});assert r.status_code==200,r.text
    assert login('student').get('/api/v1/waves?q=LOWONLY').json()['total']==1
    assert login('teacher').get('/api/v1/waves?q=LOWONLY').json()['total']==0
    assert b.get(path+'/schools?size=1&page=2').json()['total']==2


def test_legacy_requires_all_previous_records_and_missing_stage(harness):
    from app.models import Task
    engine,login=harness;b=login('bureau');prepare(engine)
    with Session(engine) as db:
        db.get(ClassRoom,'c2').stage=''
        db.add(Task(id='old-task',region_id='region',school_id='s2',wave_id='w1',kind='report',name='历史填报',note='保留',due_date='2026-11-30',owner_id='bureau'));db.commit()
    body={'expectedVersion':1,'configuration':cfg('W1')}
    assert b.post('/api/v1/waves/w1/preview',json=body).status_code==422
    body['configuration']['schoolIds']=['s1','s2']
    p=b.post('/api/v1/waves/w1/preview',json=body);assert p.status_code==200,p.text
    assert p.json()['targetStudents']==3 and p.json()['excludedMissingStage']==1
    r=b.post('/api/v1/waves/w1/configure',json={**body,'token':p.json()['token']});assert r.status_code==200,r.text
    assert r.json()['targetStudents']==3


def test_draft_writes_and_cross_region_rejected(harness):
    from app.models import Region, Wave
    from datetime import datetime
    engine,login=harness;b=login('bureau');prepare(engine)
    w=b.post('/api/v1/waves',json=cfg('DRAFT')).json()
    body={'name':'未发布任务','note':'不可写入','kind':'report','schoolId':'s1','waveId':w['id'],'dueDate':'2026-11-30'}
    assert b.post('/api/v1/tasks',json=body).status_code==409
    csv='school_code,student_no,wave_code,score\nS1,1001,DRAFT,70\n'
    r=b.post('/api/v1/imports/preview?kind=assessments',files={'file':('a.csv',csv.encode(),'text/csv')});assert r.json()['errors']
    with Session(engine) as db:
        db.add(Region(id='foreign',name='其他区域'));db.flush();db.add(School(id='fs',region_id='foreign',code='FS',name='跨区域学校'));db.add(Wave(id='foreign-wave',region_id='foreign',code='FOREIGN',name='跨区域波次',starts_at=datetime(2026,9,1)));db.commit()
    assert b.get('/api/v1/waves/foreign-wave').status_code==404
    assert b.post('/api/v1/waves/foreign-wave/close',json={'expectedVersion':1,'reason':'越权'}).status_code==404
    assert b.post('/api/v1/waves',json=cfg('FOREIGN',['fs'])).status_code==422
    assert b.post('/api/v1/waves/'+w['id']+'/close',json={'expectedVersion':1,'reason':'关闭'}).status_code==409


def test_empty_scope_and_target_task_submissions(harness):
    from app.models import Region, User
    engine,login=harness;b=login('bureau');w=publish(engine,b,'TARGET')
    with Session(engine) as db:
        db.add(ClassRoom(id='new-class',school_id='s1',code='AFTER',name='发布后班级',stage='高中'));db.flush()
        db.add(Student(id='new-pupil',school_id='s1',class_id='new-class',student_no='AFTER',name='发布后学生'));db.commit()
    task=b.post('/api/v1/tasks',json={'name':'目标班级填报','note':'限定名单','kind':'report','schoolId':'s1','waveId':w['id'],'dueDate':'2026-11-30'})
    assert task.status_code==201,task.text
    rows=b.get('/api/v1/submissions?taskId='+task.json()['id']).json()['items']
    assert [r['classId'] for r in rows]==['c1']
    assert b.get('/api/v1/tasks?waveId='+w['id']).json()['total']==1
    csv='school_code,student_no,wave_code,score\nS1,AFTER,TARGET,70\n'
    preview=b.post('/api/v1/imports/preview?kind=assessments',files={'file':('a.csv',csv.encode(),'text/csv')})
    assert any('目标名单' in e['message'] for e in preview.json()['errors'])
    with Session(engine) as db:
        db.add(Region(id='empty',name='空数据区域'));db.flush();db.get(User,'bureau').region_id='empty';db.commit()
    empty=login('bureau')
    assert empty.get('/api/v1/waves').json()['total']==0
    result=empty.get('/api/v1/waves/summary').json()
    assert result['total']==0 and result['completionRate'] is None
    assert empty.get('/api/v1/waves/schedule?academicYear=2026').json()==[]
