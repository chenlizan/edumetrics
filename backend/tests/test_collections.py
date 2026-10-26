from datetime import datetime
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import ClassRoom, CollectionTask, CollectionStudent, Region, School, Student, Task, TeacherClass, User, WaveStudent
from app.security import hasher
from test_api import harness
from test_waves import publish as wave_publish
P='/api/v1/collection-tasks'


def config(wave,schools=None,**changes):
    return {'name':'真实采集','note':'逐班核对后说明','waveId':wave['id'],'startsAt':'2026-09-01','endsAt':'2026-09-30','schoolIds':schools or ['s1','s2'],'stages':['高中'],**changes}


def create(b,w,schools=None,**changes):
    r=b.post(P,json=config(w,schools,**changes)); assert r.status_code==201,r.text
    return r.json()


def publish(b,row):
    path=P+'/'+row['id']; body={'expectedVersion':row['version']}
    r=b.post(path+'/publish-preview',json=body);assert r.status_code==200,r.text
    preview=r.json();r=b.post(path+'/publish',json={**body,'token':preview['token']});assert r.status_code==200,r.text
    return r.json()


def transition(c,record,action,version=None):
    return c.post('/api/v1/tasks/'+record['taskId']+'/transition',json={'action':action,'targetId':record['id'],'expectedVersion':version or record['version'],'note':'真实处理说明'})


def test_multischool_lifecycle_and_isolation(harness):
    engine,login=harness;b,s,t,p=[login(r) for r in ('bureau','school','teacher','student')]
    w=wave_publish(engine,b,schools=['s1','s2']);draft=create(b,w);path=P+'/'+draft['id']
    assert s.get(path).status_code==404 and t.get(path).status_code==404
    assert p.get(P).status_code==403 and t.post(P,json=config(w)).status_code==403
    row=publish(b,draft);assert (row['studentCount'],row['classCount'],row['schoolCount'])==(3,2,2)
    assert s.get(path).json()['schoolCount']==1 and s.get(path).json()['schoolIds']==['s1']
    assert t.get(path).json()['studentCount']==2
    records=b.get(path+'/classes').json()['items'];own=next(r for r in records if r['schoolId']=='s1');other=next(r for r in records if r['schoolId']=='s2')
    assert transition(t,other,'提交学校').status_code==404
    assert transition(t,own,'提交学校').status_code==200
    assert transition(t,own,'提交学校').status_code==409
    assert transition(s,own,'退回填报',2).status_code==200
    assert transition(t,own,'提交学校',3).status_code==200
    assert transition(s,own,'学校审核通过',4).status_code==200
    school=s.get(path+'/progress').json()['items'][0]
    r=s.post('/api/v1/tasks/'+school['taskId']+'/transition',json={'action':'汇总提交','expectedVersion':school['version'],'note':'汇总确认'});assert r.status_code==200,r.text
    assert b.get(path).json()['status']=='已发布'
    assert s.get(path).json()['completionRate']==100
    assert b.get(path).json()['completionRate']==50
    assert all(e['schoolId'] in (None,'s1') for e in s.get(path+'/events').json()['items'])
    assert transition(t,own,'提交学校',5).status_code==409
    with Session(engine) as db:
        db.add(User(id='school2',account='school2',password_hash=hasher.hash('SecretPass123!'),name='其他学校',role='school',region_id='region',school_id='s2'))
        db.add(User(id='teacher2',account='teacher2',password_hash=hasher.hash('SecretPass123!'),name='其他教师',role='teacher',region_id='region',school_id='s2'))
        db.add(TeacherClass(user_id='teacher2',class_id='c2'));db.commit()
    s2,t2=login('school2'),login('teacher2')
    assert transition(t2,other,'提交学校').status_code==200
    assert transition(s2,other,'学校审核通过',2).status_code==200
    school2=s2.get(path+'/progress').json()['items'][0]
    assert s2.post('/api/v1/tasks/'+school2['taskId']+'/transition',json={'action':'汇总提交','expectedVersion':1,'note':'确认'}).status_code==200
    assert b.get(path).json()['status']=='已完成'
    assert b.get(P+'/summary').json()['completionRate']==100
    assert b.get(path+'/events').json()['items'][0]['action']=='任务完成'


def test_version_roster_freeze_close_and_dates(harness):
    engine,login=harness;b,t=login('bureau'),login('teacher');w=wave_publish(engine,b,schools=['s1','s2'])
    row=create(b,w);path=P+'/'+row['id']
    assert b.patch(path,json={**config(w),'expectedVersion':5}).status_code==409
    r=b.patch(path,json={**config(w,name='新名称'),'expectedVersion':1});assert r.status_code==200;r=r.json()
    preview=b.post(path+'/publish-preview',json={'expectedVersion':2}).json()
    with Session(engine) as db:
        db.add(ClassRoom(id='c3',school_id='s1',code='C3',name='新班级',stage='高中'))
        db.get(Student,'p2').class_id='c3';db.commit()
    assert b.post(path+'/publish',json={'expectedVersion':2,'token':preview['token']}).status_code==409
    row=publish(b,r);assert row['classCount']==3
    with Session(engine) as db:
        db.get(Student,'p1').class_id='c3';db.add(Student(id='later',school_id='s1',class_id='c1',student_no='3001',name='后来新增'));db.commit()
    assert b.get(path).json()['studentCount']==3
    assert t.get(path+'/classes').json()['total']==1
    own=t.get(path+'/classes').json()['items'][0];assert own['studentCount']==1
    # Past due date is a reminder and still permits submission.
    assert b.get(path).json()['overdue'] is True
    assert transition(t,own,'提交学校').status_code==200
    assert b.post(path+'/close',json={'expectedVersion':1,'reason':'关闭'}).status_code==409
    assert b.post(path+'/close',json={'expectedVersion':row['version'],'reason':' '}).status_code==422
    closed=b.post(path+'/close',json={'expectedVersion':row['version'],'reason':'提前停止'});assert closed.status_code==200
    assert closed.json()['completionRate']==0
    assert transition(t,own,'提交学校',2).status_code==409
    assert b.patch(path,json={**config(w),'expectedVersion':closed.json()['version']}).status_code==409
    with Session(engine) as db: assert db.scalar(select(CollectionStudent).where(CollectionStudent.student_id=='p1')).class_id=='c1'


def test_school_creation_permissions_invalid_ranges_and_wave_close(harness):
    engine,login=harness;b,s,t=login('bureau'),login('school'),login('teacher');w=wave_publish(engine,b,schools=['s1','s2'])
    assert s.post(P,json=config(w)).status_code==403
    row=create(s,w,['s1']);path=P+'/'+row['id'];assert b.get(path).status_code==404
    row=publish(s,row);assert b.get(path).status_code==200
    assert b.post(path+'/close',json={'expectedVersion':2,'reason':'越权'}).status_code==403
    assert s.patch(path,json={**config(w,['s1']),'expectedVersion':2}).status_code==409
    for changes in ({'note':' '},{'endsAt':'2026-08-01'},{'schoolIds':['missing']},{'stages':['小学']},{'waveId':'w1'}):
        assert b.post(P,json=config(w,**changes)).status_code==422
    assert s.post('/api/v1/waves/'+w['id']+'/close',json={'expectedVersion':2,'reason':'越权'}).status_code==403
    assert b.post('/api/v1/waves/'+w['id']+'/close',json={'expectedVersion':2,'reason':'关闭波次'}).status_code==200
    own=t.get(path+'/classes').json()['items'][0];assert own['writable'] is False
    assert transition(t,own,'提交学校').status_code==409
    assert s.post(path+'/close',json={'expectedVersion':2,'reason':'关联波次已停止'}).status_code==200


def test_filter_statistics_pagination_export_and_legacy(harness):
    engine,login=harness;b=login('bureau');w=wave_publish(engine,b,schools=['s1','s2'])
    for i in range(23):create(b,w,name=f'分页采集{i}')
    response=b.get(P,params={'q':'分页采集','size':20});assert response.json()['total']==23 and len(response.json()['items'])==20
    assert len(b.get(P,params={'q':'分页采集','page':2}).json()['items'])==3
    assert b.get(P+'/summary',params={'q':'分页采集'}).json()['taskCount']==23
    assert b.get(P,params={'stage':'高中','schoolId':'s1','year':'2026-2027'}).json()['total']==23
    assert b.get(P,params={'stage':'小学'}).json()['total']==0
    assert b.get(P,params={'year':'2025-2026'}).json()['total']==0
    assert b.get(P,params={'year':'wrong'}).status_code==422
    export=b.get(P+'/export',params={'q':'分页采集'});assert len(export.text.splitlines())==24
    old=b.post('/api/v1/tasks',json={'name':'兼容','note':'说明','kind':'report','schoolId':'s1','dueDate':'2026-11-20'}).json()
    r=b.get(P+'/'+old['collectionId']).json();assert r['legacy'] and r['studentCount'] is None
    assert b.get(P+'/'+old['collectionId']+'/classes').json()['items'][0]['studentCount'] is None


def test_complete_import_issue_counts_and_independent_import(harness):
    engine,login=harness;b=login('bureau');w=wave_publish(engine,b);row=publish(b,create(b,w,['s1']));path=P+'/'+row['id']
    assert b.post(path+'/close',json={'expectedVersion':2,'reason':'停止说明'}).status_code==200
    content='school_code,student_no,wave_code,score\n'+''.join(f'S1,1001,{w["code"]},999\n' for _ in range(125))
    r=b.post('/api/v1/imports/preview',params={'kind':'assessments','waveId':w['id']},files={'file':('bad.csv',content,'text/csv')});assert r.status_code==200,r.text
    p=r.json();assert p['errorCount']>100 and len(p['errors'])==100
    history=b.get('/api/v1/imports/batches',params={'waveId':w['id']}).json();assert history['summary']['errorCount']==p['errorCount']
    issues=b.get('/api/v1/imports/batches/'+p['batchId']+'/issues',params={'page':6}).json();assert issues['total']==p['errorCount'] and len(issues['items'])==20
    assert login('school').get('/api/v1/imports/batches').status_code==403
    content=f'school_code,student_no,wave_code,score\nS1,1001,{w["code"]},0\n'
    p=b.post('/api/v1/imports/preview',params={'kind':'assessments','waveId':w['id']},files={'file':('good.csv',content,'text/csv')}).json();assert p['errors']==[]
    assert b.post('/api/v1/imports/commit',json={'batchId':p['batchId']}).status_code==200
    assert b.get(path).json()['assessmentCompletionRate']==50
    assert b.get(path).json()['completionRate']==0
    assert b.post('/api/v1/imports/commit',json={'batchId':p['batchId']}).status_code==200


def test_teacher_reassignment_and_cross_region(harness):
    engine,login=harness;b,t=login('bureau'),login('teacher');w=wave_publish(engine,b);row=publish(b,create(b,w,['s1']));path=P+'/'+row['id']
    with Session(engine) as db:
        db.delete(db.get(TeacherClass,('teacher','c1')))
        db.add(Region(id='other',name='另一地区'))
        db.add(User(id='otherbureau',account='otherbureau',password_hash=hasher.hash('SecretPass123!'),name='其他局',role='bureau',region_id='other'));db.commit()
    assert t.get(path).status_code==404
    other=login('otherbureau');assert other.get(path).status_code==404
    assert other.get(P).json()['total']==0
    assert other.post(P,json=config(w,['s1'])).status_code==422


def test_more_than_200_school_options_and_multistage(harness):
    engine,login=harness;b=login('bureau')
    with Session(engine) as db:
        for i in range(205):
            db.add(School(id=f'sx{i}',region_id='region',code=f'SX{i}',name=f'分页学校{i:03}'))
            db.add(ClassRoom(id=f'cx{i}',school_id=f'sx{i}',code='C',name='一班',stage='小学'))
            db.add(Student(id=f'px{i}',school_id=f'sx{i}',class_id=f'cx{i}',student_no='1',name='学生'))
        db.commit()
    cfg={'code':'MANY','name':'多学段波次','kind':'常规监测','startsAt':'2026-09-01','endsAt':'2026-12-01','stages':['小学','高中'],'schoolIds':['s1']+[f'sx{i}' for i in range(205)],'note':''}
    w=b.post('/api/v1/waves',json=cfg).json();p=b.post('/api/v1/waves/'+w['id']+'/preview',json={'expectedVersion':1}).json();w=b.post('/api/v1/waves/'+w['id']+'/publish',json={'expectedVersion':1,'token':p['token']}).json()
    options=b.get('/api/v1/collection-options/schools',params={'waveId':w['id'],'page':11}).json();assert options['total']==206 and len(options['items'])==6
    assert b.get('/api/v1/collection-options/schools',params={'waveId':w['id'],'q':'分页学校204'}).json()['total']==1
    row=publish(b,create(b,w,cfg['schoolIds'],stages=['小学','高中']))
    assert row['schoolCount']==206 and row['studentCount']==207
    assert b.get(P+'/'+row['id']+'/progress',params={'group':'stage'}).json()['total']==2


def test_dynamic_import_independent_of_collection_and_wave_close(harness):
    from test_indicators import configuration, publish_version, publish_wave, dynamic_preview
    engine,login=harness;b=login('bureau');configuration(b);version=publish_version(b);w=publish_wave(b,version)
    row=publish(b,create(b,w));path=P+'/'+row['id']
    assert b.post(path+'/close',json={'expectedVersion':2,'reason':'关闭填报'}).status_code==200
    preview=dynamic_preview(b,w,{'COREA':'0','COREB':'100'})
    assert b.post('/api/v1/imports/commit',json={'batchId':preview['batchId']}).status_code==200
    assert b.get(path).json()['assessmentCompletionRate']==33.33
    fixed=f'school_code,student_no,wave_code,score\nS1,1001,{w["code"]},0\n'
    r=b.post('/api/v1/imports/preview',params={'kind':'assessments'},files={'file':('fixed.csv',fixed,'text/csv')});assert r.json()['errors']
    preview=dynamic_preview(b,w,{'COREA':'50'})
    assert b.post('/api/v1/waves/'+w['id']+'/close',json={'expectedVersion':2,'reason':'关闭测评'}).status_code==200
    assert b.post('/api/v1/imports/commit',json={'batchId':preview['batchId']}).status_code==409


def test_empty_publish_range_and_unauthorized_draft_editor(harness):
    engine,login=harness;b=login('bureau');w=wave_publish(engine,b,schools=['s1','s2']);row=create(b,w);path=P+'/'+row['id']
    with Session(engine) as db:
        db.get(Student,'p3').school_id='s1';db.get(Student,'p3').class_id='c1'
        db.add(User(id='bureau2',account='bureau2',password_hash=hasher.hash('SecretPass123!'),name='其他管理员',role='bureau',region_id='region'));db.commit()
    preview=b.post(path+'/publish-preview',json={'expectedVersion':1});assert preview.status_code==200 and preview.json()['errors']
    assert b.post(path+'/publish',json={'expectedVersion':1,'token':preview.json()['token']}).status_code==422
    assert login('bureau2').get(path).status_code==404
    with Session(engine) as db: assert db.scalar(select(Task.id).where(Task.collection_id==row['id'])) is None


def test_frozen_multistage_progress_and_weighted_summary(harness):
    engine,login=harness;b,s=login('bureau'),login('school')
    with Session(engine) as db:
        db.get(ClassRoom,'c2').stage='小学';db.commit()
    cfg={'code':'STAGES','name':'学段快照','kind':'常规监测','startsAt':'2026-09-01','endsAt':'2026-12-01','stages':['小学','高中'],'schoolIds':['s1','s2']}
    w=b.post('/api/v1/waves',json=cfg).json();p=b.post('/api/v1/waves/'+w['id']+'/preview',json={'expectedVersion':1}).json();w=b.post('/api/v1/waves/'+w['id']+'/publish',json={'expectedVersion':1,'token':p['token']}).json()
    row=publish(b,create(b,w,stages=['小学','高中']));path=P+'/'+row['id']
    with Session(engine) as db: db.get(ClassRoom,'c2').stage='高中';db.commit()
    groups=b.get(path+'/progress',params={'group':'stage'}).json()['items']
    assert {r['id']:r['studentCount'] for r in groups}=={'小学':1,'高中':2}
    # The overall denominator is classes, not an average of task percentages.
    with Session(engine) as db:
        from app.models import Submission
        record=db.scalar(select(Submission).join(Task).where(Task.collection_id==row['id'],Task.school_id=='s1'));record.status='已通过';db.commit()
    publish(b,create(b,w,['s1'],stages=['高中']))
    assert b.get(P+'/summary').json()['completionRate']==33.33
    assert s.get(P+'/summary').json()['completionRate']==50


def test_draft_can_switch_away_from_a_closed_wave(harness):
    engine,login=harness;b=login('bureau');old=wave_publish(engine,b,code='OLD',schools=['s1']);row=create(b,old,['s1'])
    assert b.post('/api/v1/waves/'+old['id']+'/close',json={'expectedVersion':2,'reason':'旧波次关闭'}).status_code==200
    assert b.post(P+'/'+row['id']+'/publish-preview',json={'expectedVersion':1}).status_code==409
    new=wave_publish(engine,b,code='NEW',schools=['s1'])
    updated=b.patch(P+'/'+row['id'],json={**config(new,['s1']),'expectedVersion':1});assert updated.status_code==200,updated.text
    assert publish(b,updated.json())['waveId']==new['id']
