from datetime import date,datetime,timedelta
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import Assessment,CaseEvent,ClassRoom,CollectionTask,DynamicAssessment,IndicatorVersion,InterventionCase,Region,School,Student,Wave,WaveEvent
from test_api import harness
ROOT='/api/v1/bureau-dashboard'


def expand(engine):
    with Session(engine) as db:
        for i in range(4,10):
            db.add(Student(id=f'p{i}',school_id='s1',class_id='c1',student_no=str(i),name=f'学生{i}'))
            db.flush()
            for wid,score in [('w1',60),('w2',70)]:db.add(Assessment(id=f'a{i}-{wid}',student_id=f'p{i}',wave_id=wid,score=score,dimensions=[score]*6,subjects=[score]*6))
        db.commit()


def test_consistent_scope_valid_zero_missing_samples_and_history(harness):
    engine,login=harness;c=login('bureau');expand(engine)
    with Session(engine) as db:
        a=db.scalar(select(Assessment).where(Assessment.student_id=='p1',Assessment.wave_id=='w2'));a.score=0;a.dimensions=[None,0,101,90,90,90];db.commit()
    r=c.get(ROOT+'?waveId=w2&schoolId=s1');assert r.status_code==200,r.text;data=r.json()
    assert data['summary']['students']==8 and data['summary']['schools']==1
    assert data['summary']['count']==7 and data['summary']['average']==60 and data['summary']['completed']==7
    assert data['summary']['missing']==1 and data['summary']['pairs']==7
    assert data['summary']['attention']==1 and data['risks']['school'][0]['count']==1
    assert [t['wave']['id'] for t in data['trend']]==['w1','w2']
    assert data['radar'][2]['current']['count']==6 # 101 is not a valid score.
    assert data['radar'][0]['current']['count']==6 # null stays missing.
    assert data['radar'][1]['current']['count']==7 # zero is valid.
    assert data['heat'][0]['values'][1]['count']==7
    empty=c.get(ROOT+'?schoolId=s2').json();assert empty['summary']['average'] is None and empty['summary']['completionRate']==0
    filtered=c.get(ROOT+'?stage=小学').json();assert filtered['summary']['students']==0 and filtered['summary']['completionRate'] is None
    assert c.get(ROOT+'?q=%25').json()['summary']['schools']==0


def test_radar_baseline_removes_only_school_and_pairing_rejects_other_mode(harness):
    engine,login=harness;c=login('bureau');expand(engine)
    with Session(engine) as db:
        db.add(Assessment(id='s2-result',student_id='p3',wave_id='w2',score=100,dimensions=[100]*6,subjects=[]))
        db.add(Wave(id='different',region_id='region',code='different',name='其他模式',starts_at=datetime(2025,9,1),assessment_mode='indicators'));db.commit()
    d=c.get(ROOT+'?schoolId=s1&stage=高中&grade=高一&waveId=w2').json()
    assert d['previousWave']['id']=='w1' and d['radar'][0]['region']['count']==8 and d['radar'][0]['current']['count']==7
    assert d['geography']['available'] is False


def test_dynamic_valid_bound_version_and_themes(harness):
    engine,login=harness;c=login('bureau');expand(engine)
    with Session(engine) as db:
        for ident in ['v1','v2']:db.add(IndicatorVersion(id=ident,region_id='region',code=ident,name=ident,revision=1,actor_id='bureau',snapshot={'themes':[{'id':'theme','name':'发布主题'}]}))
        db.flush();w=db.get(Wave,'w2');w.assessment_mode='indicators';w.indicator_version_id='v1'
        for i in range(4,10):db.add(DynamicAssessment(student_id=f'p{i}',wave_id='w2',indicator_version_id='v1' if i<9 else 'v2',valid=i!=8,raw={},calculated={'score':0,'themes':[{'id':'theme','score':60}]}))
        db.commit()
    d=c.get(ROOT+'?waveId=w2&theme=theme').json();assert d['summary']['count']==4 and d['summary']['average'] is None and d['summary']['completed']==4
    assert len(d['trend'])==1 and d['previousWave'] is None and d['themes'][0]['name']=='发布主题'
    assert c.get(ROOT+'?waveId=w2&theme=dimension-0').status_code==422
    assert c.get(ROOT+'/options').json()['themes']['w2'][1]['id']=='theme'


def test_feed_metadata_pagination_details_and_reminders(harness):
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:
        db.add(CollectionTask(id='collect',region_id='region',owner_id='bureau',name='逾期采集',note='真实说明',starts_at=date(2020,1,1),ends_at=date(2020,2,1),config={},status='已发布',published_at=datetime(2020,1,1)))
        db.add(CollectionTask(id='closed',region_id='region',owner_id='bureau',name='关闭采集',note='',starts_at=date(2020,1,1),ends_at=date(2020,2,1),config={},status='已关闭',published_at=datetime(2020,1,1)))
        db.add(WaveEvent(id='ev',wave_id='w1',actor_id='bureau',version=1,action='发布',changes={}))
        db.get(InterventionCase,'case1').due_date='2020-01-01'
        db.add(CaseEvent(id='ce',case_id='case1',actor_id='bureau',action='记录行动',note='真实处理记录'))
        db.get(Wave,'w1').ends_at=date(2020,3,1);db.get(Wave,'w2').status='已关闭';db.get(Wave,'w2').ends_at=date(2020,3,1);db.commit()
    r=c.get(ROOT+'/activity?size=2').json();assert r['total']==4 and len(r['items'])==2 and r['counts']['数据采集']==2
    assert c.get(ROOT+'/activity?category=系统动态').json()['items'][0]['id']=='ev'
    assert c.get(ROOT+'/activity/collection/collect').json()['body']=='真实说明'
    assert c.get(ROOT+'/activity/case/ce').json()['body']=='真实处理记录'
    reminders=c.get(ROOT+'/reminders?size=50').json();assert {r['id'] for r in reminders['items']}=={'collect','w1','case1'}
    assert not reminders['announcementAvailable']
    assert c.get(ROOT+'/reminders/collection/closed').status_code==404
    with Session(engine) as db:db.get(CollectionTask,'collect').status='已关闭';db.commit()
    assert c.get(ROOT+'/reminders/collection/collect').status_code==404


def test_roles_regions_export_escaping_and_empty_without_waves(harness):
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:
        db.get(School,'s1').name=' =HYPERLINK<script>'
        db.add(Region(id='out',name='外区'));db.add(School(id='out',region_id='out',code='out',name='外区学校'))
        db.add(Wave(id='out',region_id='out',code='out',name='外区波次',starts_at=datetime(2026,1,1)))
        db.add(WaveEvent(id='external',wave_id='out',actor_id='bureau',version=1,action='发布',changes={}));db.commit()
    for role in ['school','teacher','student']:
        actor=login(role)
        for path in ['', '/options','/activity','/reminders','/export.csv','/export.html']:assert actor.get(ROOT+path).status_code==403
    for query in ['?schoolId=out','?waveId=out']:assert c.get(ROOT+query).status_code==404
    assert c.get(ROOT+'/activity/wave/external').status_code==404
    assert c.get(ROOT+'/reminders/wave/out').status_code==404
    assert '外区学校' not in c.get(ROOT).text
    assert "' =HYPERLINK" in c.get(ROOT+'/export.csv').text
    text=c.get(ROOT+'/export.html').text;assert '<script>' not in text and '&lt;script&gt;' in text
    with Session(engine) as db:
        for w in db.scalars(select(Wave).where(Wave.region_id=='region')):w.status='草稿'
        db.commit()
    data=c.get(ROOT).json();assert data['wave'] is None and data['summary']['completionRate'] is None and data['trend']==[]


def test_grade_order_empty_schools_and_no_read_side_effect(harness):
    from app.models import AuditLog
    engine,login=harness;c=login('bureau')
    with Session(engine) as db:
        db.add(School(id='empty',region_id='region',code='empty',name='空校'))
        db.get(ClassRoom,'c1').stage='小学';db.get(ClassRoom,'c1').grade='二年级';db.get(ClassRoom,'c2').stage='小学';db.get(ClassRoom,'c2').grade='一年级';db.commit()
    d=c.get(ROOT).json();assert d['summary']['schools']==3 and [h['grade'] for h in d['heat']]==['一年级','二年级']
    assert c.get(ROOT+'?stage=小学').json()['summary']['schools']==2
    before=c.get('/api/v1/audit-logs').json()['total'];c.get(ROOT+'/activity');c.get(ROOT+'/reminders');assert c.get('/api/v1/audit-logs').json()['total']==before


def test_school_chart_stage_recalculates_members(harness):
    engine,login=harness;c=login('bureau');expand(engine)
    with Session(engine) as db:
        db.add(ClassRoom(id='junior',school_id='s1',code='junior',name='初中班',grade='初一',stage='初中'))
        db.flush();db.get(Student,'p1').class_id='junior';db.commit()
    d=c.get(ROOT+'?waveId=w2').json()
    high=next(s for s in d['schoolsByStage']['高中'] if s['id']=='s1')
    assert high['students']==7 and high['count']==6 and high['average']==70
    assert d['schoolsByStage']['初中'][0]['average'] is None
