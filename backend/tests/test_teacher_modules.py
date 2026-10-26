import csv
import io
from datetime import datetime
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from app.models import ClassRoom, Student, TeacherClass, User, Wave, WaveSchool, WaveStudent, Message, Thread, Task, Submission
from test_api import harness
from test_analysis import fill

A='/api/v1/student-archives'
B='/api/v1/teacher-analysis'
I='/api/v1/teacher-intervention'
O='/api/v1/teacher-operations'


def test_teacher_archive_scope_low_sample_and_history(harness):
    engine,login=harness;c=login('teacher')
    data=c.get(A+'/p1').json()
    assert data['current']['score']==85
    assert len(data['groups'])==3 and data['groups'][-1]['name']=='负责班级同年级平均'
    assert data['groups'][1]['score'] is None and data['ranking']['rank'] is None
    assert c.get(A).json()['summary']['average'] is None
    with Session(engine) as db:
        db.add(ClassRoom(id='hidden',school_id='s1',code='H',name='未授权',grade='高一',stage='高中'));db.flush()
        db.add(Student(id='secret',school_id='s1',class_id='hidden',name='不可见',student_no='SECRET'))
        db.get(Wave,'w1').status='已关闭';db.commit()
    assert c.get(A+'/secret').status_code==404
    assert c.get(A+'?classId=hidden').status_code==404
    assert c.get(A+'/export.csv?classId=hidden').status_code==404
    assert c.get(A+'/p1?waveId=w1').status_code==404
    assert [p['waveId'] for p in c.get(A+'/p1').json()['history']]==['w2']
    assert 'SECRET' not in c.get(A+'/export.csv').text
    with Session(engine) as db:
        db.add(Wave(id='gap',region_id='region',code='G',name='缺测波次',starts_at=datetime(2025,9,1),legacy=False));db.flush()
        db.add(WaveSchool(wave_id='gap',school_id='s1'));db.add(WaveStudent(wave_id='gap',student_id='p1',school_id='s1',stage='高中'));db.commit()
    detail=c.get(A+'/p1?waveId=w2').json()
    assert detail['delta'] is None and detail['trend'][-2]['waveId']=='gap' and detail['trend'][-2]['score'] is None


def test_analysis_shares_statistics_with_isolated_reports(harness):
    engine,login=harness;fill(engine);c=login('teacher');school=login('school')
    assert school.get(B).status_code==403
    data=c.get(B+'?waveId=w2').json()
    assert data['summary']['count']==6 and data['summary']['average']==70
    assert data['summary']['delta']==8.33 and len(data['classes'])==1
    assert data['scopeKind']=='teacher-analysis'
    assert len(data['students'])==8 and len(data['dimensions'])==6
    subject=c.get(B+'?waveId=w2&theme=subject-0').json();assert subject['themeName']=='语文'
    assert school.get('/api/v1/school-analysis?theme=subject-0').status_code==422
    assert c.get(B+'?classId=c2').status_code==404
    assert c.post(B+'/reports',json={'schoolId':'s2'}).status_code==422
    result=c.post(B+'/reports',json={'waveId':'w2'});assert result.status_code==201,result.text
    ident=result.json()['id']
    assert school.get('/api/v1/school-analysis/reports/'+ident).status_code==404
    assert c.get(B+'/reports/'+ident+'/export.html').status_code==200
    with Session(engine) as db:
        base=db.get(User,'teacher');db.add(User(id='reader',account='reader',password_hash=base.password_hash,name='同班其他教师',role='teacher',region_id='region',school_id='s1'));db.flush();db.add(TeacherClass(user_id='reader',class_id='c1'));db.commit()
    assert login('reader').get(B+'/reports/'+ident).status_code==404
    with Session(engine) as db:
        db.execute(delete(TeacherClass).where(TeacherClass.user_id=='teacher'));db.commit()
    assert c.get(B+'/reports/'+ident).status_code==404
    assert c.get(B+'/reports/'+ident+'/export.html').status_code==404
    assert c.get(B).json()['summary']['students']==0


def test_teacher_intervention_real_shared_school_workflow(harness):
    _,login=harness;c=login('teacher');school=login('school')
    assert c.get(I).json()['total']==1
    assert c.get(I+'/cases/case1').json()['case']['studentId']=='p2'
    for action,version,extra in [('制定方案',1,{'owner':'教师','dueDate':'2030-01-01','plan':'每周一次辅导'}),('开始跟踪',2,{}),('记录行动',3,{}),('提交复核',4,{})]:
        result=c.post('/api/v1/cases/case1/transition',json=dict(action=action,expectedVersion=version,note='真实行动依据',**extra));assert result.status_code==200,result.text
    assert school.get('/api/v1/school-intervention/cases/case1').json()['case']['status']=='待复核'
    assert c.post('/api/v1/cases/case1/transition',json=dict(action='复核通过',expectedVersion=5,note='越权')).status_code==403
    assert c.get(I+'?classId=c2').status_code==404
    assert c.get(I+'/export.csv').status_code==200
    assert c.post('/api/v1/cases/case1/transition',json=dict(action='记录行动',expectedVersion=1,note='冲突')).status_code==409


def test_task_full_scope_paging_export_zero_submissions_and_transfers(harness):
    engine,login=harness;c=login('teacher');student=login('student')
    growth=c.post('/api/v1/tasks',json=dict(name='=成长记录',note='提交感想',kind='growth',classId='c1',dueDate='2020-01-01')).json()
    work=c.post('/api/v1/tasks',json=dict(name='事务',note='班会',kind='work',classId='c1',dueDate='2030-01-01')).json()
    data=c.get(O+'/tasks?size=1').json();assert data['total']==2 and len(data['items'])==1
    assert data['summary']['overdue']==1 and data['summary']['done']==0
    assert c.get(O+'/tasks?classId=c2').status_code==404
    assert c.get(O+'/tasks?start=2030-01-01&end=2020-01-01').status_code==422
    assert c.post('/api/v1/tasks',json=dict(name=' ',note='内容',kind='work',classId='c1',dueDate='2030-01-01')).status_code==422
    assert student.post('/api/v1/tasks/'+growth['id']+'/transition',json=dict(action='提交记录',note='我的感想',expectedVersion=1)).status_code==200
    assert c.get(O+'/tasks').json()['summary']['review']==1
    # MySQL timestamps can tie within the same second. Pending reviews come first,
    # and every page has an ID tie-breaker so records cannot repeat or disappear.
    with Session(engine) as db:
        for row in db.scalars(select(Submission).where(Submission.task_id==growth['id'])):
            row.updated_at=datetime(2026,10,23)
        db.commit()
    first=c.get('/api/v1/submissions',params={'taskId':growth['id'],'size':1}).json()
    second=c.get('/api/v1/submissions',params={'taskId':growth['id'],'size':1,'page':2}).json()
    assert first['items'][0]['status']=='待审核'
    assert first['items'][0]['id']!=second['items'][0]['id']
    assert c.get('/api/v1/submissions',params={'taskId':growth['id'],'size':1}).json()['items'][0]['id']==first['items'][0]['id']
    lines=list(csv.reader(io.StringIO(c.get(O+'/tasks/export.csv').text.lstrip('\ufeff'))));assert len(lines)==3 and lines[1][0]=="'=成长记录"
    with Session(engine) as db:
        db.get(Student,'p1').school_id='s2';db.get(Student,'p1').class_id='c2';db.commit()
    assert c.get('/api/v1/submissions?taskId='+growth['id']).json()['total']==1
    assert c.get(O+'/tasks').json()['summary']['review']==0
    assert c.post('/api/v1/tasks/'+work['id']+'/transition',json=dict(action='完成任务',note='已完成班会',expectedVersion=1)).status_code==200
    assert c.get(O+'/tasks').json()['summary']['done']==1


def test_conversation_owner_current_scope_pagination_read_and_draft_contract(harness):
    engine,login=harness;c=login('teacher');student=login('student')
    for n in range(105):
        with Session(engine) as db:
            db.add(Message(id=f'm{n:03}',thread_id='thread1',sender_id='student',recipient_id='teacher',body=f'消息{n}',created_at=datetime(2026,10,20,0,0,n%60)));db.commit()
    data=c.get(O+'/threads').json();assert data['summary']['unread']==105 and data['summary']['messages']==106
    assert c.get('/api/v1/threads/thread1/messages?size=100&page=2').json()['total']==106
    assert c.post('/api/v1/threads/thread1/messages',json={'text':'   '}).status_code==422
    assert c.post('/api/v1/threads/thread1/read').json()['updated']==105
    assert c.get(O+'/threads?read=unread').json()['total']==0
    assert c.get(O+'/contacts?size=1').json()['total']==2
    with Session(engine) as db:
        base=db.get(User,'teacher');db.add(User(id='other',account='other',password_hash=base.password_hash,name='其他教师',role='teacher',region_id='region',school_id='s1'));db.flush();db.add(TeacherClass(user_id='other',class_id='c1'));db.commit()
    other=login('other');assert other.get(O+'/threads').json()['total']==0
    assert other.post('/api/v1/threads?studentId=p1').status_code==409
    with Session(engine) as db:
        db.execute(delete(TeacherClass).where(TeacherClass.user_id=='teacher'));db.commit()
    assert c.get(O+'/threads').json()['total']==0
    assert c.get('/api/v1/threads').json()==[]
    assert c.get('/api/v1/threads/thread1/messages').status_code==404
    assert c.post('/api/v1/threads/thread1/messages',json={'text':'撤权后'}).status_code==404
    assert c.post('/api/v1/threads/thread1/read').status_code==404


def test_collection_tasks_count_authorized_class_records_and_link_shared_page(harness):
    engine,login=harness;c=login('teacher');school=login('school')
    from datetime import date
    task=school.post('/api/v1/tasks',json=dict(name='采集待办',kind='report',schoolId='s1',note='填写说明',dueDate=date.today().isoformat())).json()
    listing=c.get(O+'/tasks?kind=report&classId=c1').json()
    assert listing['total']==1 and listing['summary']['review']==0
    row=listing['items'][0]
    assert row['collectionId'] and row['classId']=='c1' and row['displayStatus']=='待提交' and row['actionable']
    sub=c.get('/api/v1/submissions?taskId='+task['id']).json()['items'][0]
    response=c.post('/api/v1/tasks/'+task['id']+'/transition',json=dict(action='提交学校',targetId=sub['id'],expectedVersion=sub['version'],note='已核对说明'))
    assert response.status_code==200,response.text
    waiting=c.get(O+'/tasks?kind=report').json()
    assert waiting['items'][0]['displayStatus']=='待审核' and not waiting['items'][0]['actionable'] and waiting['summary']['review']==0
    with Session(engine) as db:
        db.get(Task,task['id']).status='已关闭';db.commit()
    assert c.get(O+'/tasks?kind=report').json()['items'][0]['displayStatus']=='已关闭'
