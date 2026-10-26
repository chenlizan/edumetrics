import csv
import io
from datetime import datetime
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import AnalysisReport, Assessment, AuditLog, ClassRoom, DynamicAssessment, IndicatorVersion, School, Student, User, Wave, WaveSchool
from test_api import harness
from test_analysis import fill

ROOT = '/api/v1/school-analysis'


def test_school_scopes_options_and_rejected_parameters(harness):
    engine, login = harness
    c = login('school')
    for role in ['bureau', 'teacher', 'student']:
        denied = login(role)
        for suffix in ['', '/options', '/export.csv', '/reports', '/reports/x', '/reports/x/export.html']:
            assert denied.get(ROOT+suffix).status_code == 403
        assert denied.post(ROOT+'/reports', json={}).status_code == 403
    with Session(engine) as db:
        db.add(Wave(id='other', region_id='region', code='other', name='其他学校波次', starts_at=datetime(2030,1,1), legacy=False))
        db.flush(); db.add(WaveSchool(wave_id='other', school_id='s2')); db.commit()
    options = c.get(ROOT+'/options').json()
    assert options['school']['id'] == 's1'
    assert [r['id'] for r in options['classes']] == ['c1']
    assert {w['id'] for w in options['waves']} == {'w1', 'w2'}
    for suffix in ['?classId=c2', '?waveId=other', '/export.csv?classId=c2', '/reports?waveId=other']:
        assert c.get(ROOT+suffix).status_code == 404
    assert c.post(ROOT+'/reports', json={'classId':'c2'}).status_code == 404
    assert c.post(ROOT+'/reports', json={'schoolId':'s2'}).status_code == 422
    assert c.get(ROOT+'?schoolId=s2').json()['school']['id'] == 's1'
    assert c.get(ROOT+'?theme=bad').status_code == 422
    with Session(engine) as db:
        db.get(User,'school').school_id = None; db.commit()
    assert c.get(ROOT).status_code == 403


def test_zero_missing_small_sample_empty_class_and_same_cohort(harness):
    engine, login = harness; fill(engine); c = login('school')
    with Session(engine) as db:
        db.add(ClassRoom(id='empty', school_id='s1', code='empty', name='空班', stage='高中', grade='高二')); db.commit()
    data = c.get(ROOT+'?waveId=w2').json(); summary = data['summary']
    assert (summary['students'],summary['count'],summary['missing'],summary['pairs']) == (8,6,2,6)
    assert (summary['average'],summary['delta'],summary['classes']) == (70,8.33,2)
    assert data['classes'][0]['distribution'] == [16.7,16.7,16.7,50.0]
    assert data['classes'][1]['average'] is None and data['classes'][1]['rank'] is None
    assert data['groups']['grade'][0]['name'] == '高中 · 高一'
    assert c.get(ROOT+'?grade=高二').json()['summary']['classes'] == 1
    assert c.get(ROOT+'?classId=empty').json()['summary']['students'] == 0
    assert c.get(ROOT+'?theme=dimension-1').json()['summary']['average'] is None
    assert c.get(ROOT+'?waveId=w1').json()['summary']['delta'] is None
    assert c.post(ROOT+'/reports',json={'classId':'empty'}).status_code == 422
    with Session(engine) as db:
        for a in db.scalars(select(Assessment).where(Assessment.wave_id=='w2')): a.score=0
        db.get(ClassRoom,'c1').name='=FORMULA'; db.commit()
    data = c.get(ROOT+'?classId=c1').json()
    assert data['summary']['average']==0 and data['summary']['dispersion']==0
    lines=list(csv.reader(io.StringIO(c.get(ROOT+'/export.csv?classId=c1').text.lstrip('\ufeff'))))
    assert len(lines)==2 and lines[1][0]=="'=FORMULA" and float(lines[1][8])==0


def test_report_snapshot_cross_school_same_region_and_export(harness):
    engine,login=harness; fill(engine); c=login('school'); b=login('bureau')
    with Session(engine) as db:
        db.get(ClassRoom,'c1').name='<script>alert(1)</script>';db.commit()
    res=c.post(ROOT+'/reports',json={'waveId':'w2'})
    assert res.status_code==201,res.text
    report=res.json();ident=report['id']
    assert report['snapshot']['summary']['average']==70
    assert c.get(ROOT+'/reports?waveId=w2').json()['total']==1
    assert c.get(ROOT+'/reports?waveId=w2&page=2').json()['items']==[]
    assert c.get(ROOT+'?waveId=w2').json()['summary']['reports']==1
    assert c.get(ROOT+'?waveId=w1').json()['summary']['reports']==0
    assert c.post(ROOT+'/reports',json={},headers={'X-CSRF-Token':'bad'}).status_code==403
    with Session(engine) as db:
        for a in db.scalars(select(Assessment).where(Assessment.wave_id=='w2')):a.score=20
        db.commit()
    assert c.get(ROOT+'/reports/'+ident).json()==report
    exported=c.get(ROOT+'/reports/'+ident+'/export.html')
    assert exported.status_code==200 and '<script>' not in exported.text and '&lt;script&gt;' in exported.text
    assert b.get('/api/v1/analysis/reports/'+ident).status_code==404
    assert b.get('/api/v1/bureau-dashboard/activity?category=评价报告').json()['total']==0
    assert b.get('/api/v1/bureau-dashboard/activity/report/'+ident).status_code==404
    bureau_report=b.post('/api/v1/analysis/reports',json={'waveId':'w2'}).json()['id']
    assert c.get(ROOT+'/reports/'+bureau_report).status_code==404
    assert b.get('/api/v1/bureau-dashboard/activity?category=评价报告').json()['items'][0]['id']==bureau_report
    assert b.get('/api/v1/bureau-dashboard/activity/report/'+bureau_report).status_code==200
    with Session(engine) as db:
        db.get(User,'school').school_id='s2';db.commit()
    for suffix in [f'/reports/{ident}',f'/reports/{ident}/export.html']:
        assert c.get(ROOT+suffix).status_code==404
    assert c.get(ROOT+'/reports?waveId=w2').json()['total']==0
    with Session(engine) as db:
        assert {'school.analysis.report.create','school.analysis.report.export'}<=set(db.scalars(select(AuditLog.action)))


def test_dynamic_validity_versions_nearest_wave_and_low_sample(harness):
    engine,login=harness;fill(engine);c=login('school')
    with Session(engine) as db:
        for ident in ['v1','v2']:
            db.add(IndicatorVersion(id=ident,region_id='region',code=ident,name=ident,revision=1,snapshot={'themes':[{'id':'t','name':'素养'}]},actor_id='bureau'))
        db.flush()
        for i,version in [(1,'v1'),(2,'v2'),(3,'v2'),(4,'v2')]:
            wid=f'd{i}';db.add(Wave(id=wid,region_id='region',code=wid,name=wid,starts_at=datetime(2026,i,1),assessment_mode='indicators',indicator_version_id=version,legacy=False));db.flush();db.add(WaveSchool(wave_id=wid,school_id='s1'))
            if i==3:continue
            for k in range(6):
                db.add(DynamicAssessment(wave_id=wid,student_id=f's1-{k}',indicator_version_id=version,raw={},calculated={'score':i*10,'themes':[{'id':'t','score':i*20}]},valid=k!=5))
        db.commit()
    d=c.get(ROOT+'?waveId=d2&theme=t').json()
    assert d['previousWave'] is None and d['summary']['average']==40 and d['summary']['count']==5
    assert c.get(ROOT+'?waveId=d4').json()['previousWave']['id']=='d3'
    assert c.get(ROOT+'?waveId=d4').json()['summary']['delta'] is None
    assert c.get(ROOT+'?waveId=d2&theme=dimension-0').status_code==422
    with Session(engine) as db:
        for a in db.scalars(select(DynamicAssessment).where(DynamicAssessment.wave_id=='d2')):
            a.valid=a.student_id!='s1-4' and a.student_id!='s1-5'
        db.commit()
    d=c.get(ROOT+'?waveId=d2').json()
    assert d['summary']['count']==4 and d['summary']['distribution'] is None and d['classes'][0]['rank'] is None
