import csv
import io
from datetime import timedelta
from uuid import uuid4
import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session
from app.class_daily import shanghai_today
from app.models import AuditLog, ClassDailyBatch, ClassDailyRecord, ClassManagement, ClassRoom, Student, TeacherClass, User, Wave, Assessment
from test_api import harness
from test_class_management import saved
from test_task_batch_review import pending_task, payload, send

ROOT='/api/v1/school-class-management'


def write_day(teacher, cid='c1', records=None, when=None):
    when=when or shanghai_today().isoformat()
    before=teacher.get(f'/api/v1/class-management/{cid}/daily',params={'recordDate':when}).json()
    response=teacher.put(f'/api/v1/class-management/{cid}/daily',json={'recordDate':when,'expectedVersion':before['version'],'rosterToken':before['rosterToken'],'requestId':str(uuid4()),'records':records or [{'studentId':r['studentId'],'attendance':'出勤','performance':4,'note':'课堂记录'} for r in before['items']]})
    assert response.status_code==200,response.text
    return response.json()


def test_school_reads_teacher_configuration_and_daily_without_writes(harness):
    engine,login=harness;t,s=login('teacher'),login('school')
    assert saved(t,'profile',{'foundedOn':'2020-09-01','motto':'共同进步','description':'教师维护的简介'}).status_code==200
    assert saved(t,'groups',[{'id':str(uuid4()),'name':'探索组','studentIds':['p1']}]).status_code==200
    assert saved(t,'seats',{'rows':2,'columns':2,'assignments':[{'studentId':'p1','row':1,'column':1}]}).status_code==200
    before=t.get('/api/v1/class-management/c1').json();data=s.get(ROOT+'/c1').json()
    for key in ['profile','groups','seats','students','version']:assert data[key]==before[key]
    assert 'rosterToken' not in data
    history=s.get(ROOT+'/c1/events').json();assert history['total']==3 and 'snapshot' not in history['items'][0]
    day=write_day(t,records=[{'studentId':'p1','attendance':'迟到','performance':5,'note':'参与讨论'},{'studentId':'p2','attendance':'未记录','performance':None,'note':''}])
    visible=s.get(ROOT+'/c1/daily',params={'recordDate':day['recordDate']}).json()
    assert visible['items']==day['items'] and visible['summary']==day['summary'] and 'rosterToken' not in visible
    listing=s.get(ROOT).json();assert listing['summary']['recorded']==1 and listing['summary']['unrecorded']==1 and listing['summary']['attendanceRate']==100
    assert s.put('/api/v1/class-management/c1/profile',json={'profile':{},'expectedVersion':3,'rosterToken':before['rosterToken'],'reason':'学校试写','requestId':str(uuid4())}).status_code==403
    assert s.put('/api/v1/class-management/c1/daily',json={'recordDate':day['recordDate'],'expectedVersion':1,'rosterToken':day['rosterToken'],'requestId':str(uuid4()),'records':[]}).status_code==403
    assert t.get('/api/v1/class-management/c1').json()==before


def test_weighted_summary_and_growth_target_denominator(harness):
    engine,login=harness;t,s=login('teacher'),login('school')
    with Session(engine) as db:
        db.add(ClassRoom(id='c3',school_id='s1',name='三班',grade='高二',stage='高中',code='C3'));db.flush()
        db.add(TeacherClass(user_id='teacher',class_id='c3'));db.add_all([Student(id=f'x{i}',school_id='s1',class_id='c3',name=f'学生{i}',student_no=f'X{i}') for i in range(3)]);db.commit()
    write_day(t,records=[{'studentId':'p1','attendance':'出勤','performance':5},{'studentId':'p2','attendance':'未记录'}])
    write_day(t,'c3',[{'studentId':f'x{i}','attendance':'缺勤','performance':1} for i in range(3)])
    task,rows=pending_task(engine,t);assert send(t,task,payload(task,[rows[0]],action='退回修改')).status_code==200
    summary=s.get(ROOT).json()['summary']
    assert summary['classes']==2 and summary['students']==5 and summary['recorded']==4 and summary['unrecorded']==1
    assert summary['attendanceRate']==25 and summary['performanceAverage']==2
    assert summary['targetCount']==2 and summary['submittedCount']==1 and summary['completionRate']==50
    filtered=s.get(ROOT,params={'grade':'高二'}).json();assert filtered['total']==1 and filtered['summary']['attendanceRate']==0


@pytest.mark.parametrize('role',['teacher','student','bureau'])
def test_school_routes_reject_other_roles(harness,role):
    _,login=harness;c=login(role);params={'recordDate':shanghai_today().isoformat()}
    for path in ['', '/options','/export.csv','/c1','/c1/events','/c1/daily','/c1/daily/export.csv','/c1/daily/trend','/c1/daily/trend/export.csv']:
        assert c.get(ROOT+path,params=params).status_code==403,path


def test_cross_school_region_and_export_guards(harness):
    engine,login=harness;s=login('school');params={'recordDate':shanghai_today().isoformat()}
    assert [r['id'] for r in s.get(ROOT+'/options').json()['classes']]==['c1']
    for path in ['/c2','/c2/events','/c2/daily','/c2/daily/export.csv','/c2/daily/trend','/c2/daily/trend/export.csv']:
        assert s.get(ROOT+path,params=params).status_code==404,path
    for path in ['', '/export.csv']:assert s.get(ROOT+path,params={'classId':'c2'}).status_code==404
    with Session(engine) as db:db.get(User,'school').region_id='unrelated';db.commit()
    assert s.get(ROOT+'/options').json()['classes']==[]
    assert s.get(ROOT+'/c1').status_code==404


def test_long_roster_paging_search_and_csv_match(harness):
    engine,login=harness;t,s=login('teacher'),login('school')
    with Session(engine) as db:
        db.add_all([Student(id=f'long{i}',school_id='s1',class_id='c1',name=f'长名单{i}',student_no=f'L{i:03}') for i in range(205)])
        db.get(Student,'p1').name='=SUM(1,1)';db.commit()
    today=shanghai_today().isoformat();write_day(t)
    first=s.get(ROOT+'/c1/daily',params={'recordDate':today}).json();assert first['total']==207 and len(first['items'])==10
    last=s.get(ROOT+'/c1/daily',params={'recordDate':today,'q':'长名单204'}).json();assert last['total']==1 and last['items'][0]['studentNo']=='L204' and last['summary']['total']==207
    exported=s.get(ROOT+'/c1/daily/export.csv',params={'recordDate':today,'q':'长名单204'});rows=list(csv.reader(io.StringIO(exported.text.lstrip('\ufeff'))));assert len(rows)==2 and rows[1][1]=='长名单204'
    allcsv=s.get(ROOT+'/c1/daily/export.csv',params={'recordDate':today}).text
    assert "'=SUM(1,1)" in allcsv
    with Session(engine) as db:assert db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action=='school.class-management.daily.export'))==2


def test_date_anchored_trend_validation_and_empty_classes(harness):
    engine,login=harness;t,s=login('teacher'),login('school');yesterday=(shanghai_today()-timedelta(days=1)).isoformat()
    write_day(t,when=yesterday)
    params={'recordDate':yesterday,'days':14}
    trend=s.get(ROOT+'/c1/daily/trend',params=params).json();assert len(trend['items'])==14 and trend['endDate']==yesterday and trend['items'][-1]['recorded']==2 and trend['items'][0]['attendanceRate'] is None
    exported=s.get(ROOT+'/c1/daily/trend/export.csv',params=params);assert exported.status_code==200 and yesterday in exported.text
    future=(shanghai_today()+timedelta(days=1)).isoformat()
    for path in ['', '/export.csv','/c1/daily','/c1/daily/export.csv','/c1/daily/trend','/c1/daily/trend/export.csv']:assert s.get(ROOT+path,params={'recordDate':future}).status_code==422
    assert s.get(ROOT+'/c1/daily',params={'recordDate':yesterday,'attendance':'未知'}).status_code==422
    assert s.get(ROOT,params={'page':0}).status_code==422
    with Session(engine) as db:db.add(ClassRoom(id='empty',school_id='s1',name='空班',grade='高一',stage='高中',code='EMPTY'));db.commit()
    empty=s.get(ROOT,params={'classId':'empty'}).json();assert empty['summary']['students']==0 and empty['summary']['attendanceRate'] is None
    assert s.get(ROOT+'/empty').json()['seats']['rows']==0


def test_class_pagination_export_all_filters_and_no_waves(harness):
    engine,login=harness;s=login('school')
    with Session(engine) as db:
        db.add_all([ClassRoom(id=f'cl{i}',school_id='s1',name=f'扩展班{i:02}',grade='高二',stage='高中',code=f'CL{i}') for i in range(13)])
        db.execute(delete(Assessment));db.execute(delete(Wave));db.commit()
    first=s.get(ROOT,params={'grade':'高二'}).json();second=s.get(ROOT,params={'grade':'高二','page':2}).json()
    assert first['total']==second['total']==13 and len(first['items'])==12 and len(second['items'])==1 and first['summary']['classes']==13
    exported=s.get(ROOT+'/export.csv',params={'grade':'高二'});assert len(list(csv.reader(io.StringIO(exported.text.lstrip('\ufeff')))))==14
    assert s.get(ROOT+'/options').json()['classes'] and s.get(ROOT+'/c1').status_code==200


def test_transfer_and_origin_school_protection(harness):
    engine,login=harness;t,s=login('teacher'),login('school')
    assert saved(t,'groups',[{'id':str(uuid4()),'name':'组一','studentIds':['p1','p2']}]).status_code==200
    write_day(t)
    with Session(engine) as db:db.get(Student,'p2').class_id='c2';db.get(Student,'p2').school_id='s2';db.commit()
    config=s.get(ROOT+'/c1').json();assert config['groups'][0]['studentIds']==['p1']
    summary=s.get(ROOT).json()['summary'];assert summary['students']==summary['recorded']==1
    with Session(engine) as db:
        db.get(ClassManagement,'c1').school_id='s2'
        db.get(ClassDailyBatch,('c1',shanghai_today())).school_id='s2'
        for r in db.scalars(select(ClassDailyRecord).where(ClassDailyRecord.class_id=='c1')):r.school_id='s2'
        db.commit()
    assert s.get(ROOT+'/c1').status_code==404 and s.get(ROOT+'/c1/events').status_code==404
    assert s.get(ROOT+'/c1/daily',params={'recordDate':shanghai_today().isoformat()}).status_code==404
    assert s.get(ROOT).json()['summary']['recorded']==0
    assert s.get(ROOT+'/c1/daily/trend',params={'recordDate':shanghai_today().isoformat()}).json()['items'][-1]['recorded']==0
