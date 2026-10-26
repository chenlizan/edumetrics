import csv
import io
from datetime import datetime
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from fastapi.testclient import TestClient
from app.main import app
from app.models import AnalysisReport, Assessment, AuditLog, ClassRoom, DynamicAssessment, IndicatorVersion, Region, School, Student, User, Wave
from test_api import harness

ROOT = '/api/v1/analysis'


def fill(engine):
    with Session(engine) as db:
        db.execute(delete(Assessment))
        for school, values in [('s1', [0,60,75,85,100,100]), ('s2', [80]*6)]:
            for i, value in enumerate(values):
                ident=f'{school}-{i}'
                db.add(Student(id=ident, school_id=school, class_id='c1' if school=='s1' else 'c2', student_no=ident, name=ident))
                for wave, score in [('w1', max(0,value-10)), ('w2', value)]:
                    db.add(Assessment(id=f'{ident}-{wave}',student_id=ident,wave_id=wave,score=score,dimensions=[score,None,50,60,70,80],subjects=[score]*6))
        db.commit()


def test_aggregates_missing_zero_pairs_and_distributions(harness):
    engine,login=harness; fill(engine); b=login('bureau')
    d=b.get(ROOT+'?waveId=w2').json(); s=d['summary']
    assert (s['students'],s['count'],s['missing'],s['pairs'])==(15,12,3,12)
    assert (s['average'],s['delta'],s['attentionSchools'])==(75,9.17,1)
    first,second=d['schools']
    assert (first['id'],first['average'],first['dispersion'],first['rank'])==('s2',80,0,1)
    assert (second['id'],second['average'],second['delta'],second['rank'])==('s1',70,8.33,2)
    assert second['distribution']==[16.7,16.7,16.7,50.0]
    assert d['previousWave']['id']=='w1'
    assert b.get(ROOT+'?waveId=w1').json()['summary']['delta'] is None
    missing=b.get(ROOT+'?waveId=w2&theme=dimension-1').json()['summary']
    assert missing['count']==0 and missing['average'] is None and missing['distribution'] is None
    assert b.get(ROOT+'?waveId=w2&stage=初中').json()['schools']==[]
    assert b.get(ROOT+'?waveId=w2&theme=nope').status_code==422


def test_small_samples_ties_and_filtered_csv(harness):
    engine,login=harness; b=login('bureau')
    small=b.get(ROOT).json()
    assert small['summary']['count']==1 and small['summary']['average'] is None
    assert small['schools'][0]['rank'] is None
    fill(engine)
    with Session(engine) as db:
        for a in db.scalars(select(Assessment).where(Assessment.wave_id=='w2')): a.score=0
        db.get(School,'s1').name='=HYPERLINK("x")'; db.commit()
    d=b.get(ROOT+'?waveId=w2').json()
    assert [s['rank'] for s in d['schools']]==[1,1]
    assert d['summary']['average']==0 and d['summary']['dispersion']==0
    scoped=b.get(ROOT+'?waveId=w2&schoolId=s1').json()
    lines=list(csv.reader(io.StringIO(b.get(ROOT+'/export.csv?waveId=w2&schoolId=s1').text.lstrip('\ufeff'))))
    assert len(lines)==2 and lines[1][0].startswith("'=")
    assert int(lines[1][5])==scoped['summary']['count']==6
    assert float(lines[1][7])==0 and float(lines[1][10])==scoped['summary']['delta']


def test_role_region_and_object_authorization(harness):
    engine,login=harness; b=login('bureau')
    assert TestClient(app).get(ROOT).status_code==401
    for role in ['school','teacher','student']:
        c=login(role)
        for suffix in ['', '/options', '/reports', '/reports/x', '/reports/x/export.html','/export.csv']:
            assert c.get(ROOT+suffix).status_code==403
        assert c.post(ROOT+'/reports',json={}).status_code==403
    with Session(engine) as db:
        db.add(Region(id='outside',name='外区'))
        db.add(School(id='outside',region_id='outside',code='OUT',name='外区学校'))
        db.add(Wave(id='outside',region_id='outside',code='OUT',name='外区波次',starts_at=datetime(2030,1,1)))
        db.add(AnalysisReport(id='outside',region_id='outside',actor_id='bureau',scope_key='x',title='外区报告',snapshot={}))
        db.commit()
    for suffix in ['?waveId=outside','?schoolId=outside','/export.csv?schoolId=outside','/reports/outside','/reports/outside/export.html']:
        assert b.get(ROOT+suffix).status_code==404
    assert b.post(ROOT+'/reports',json={'schoolId':'outside'}).status_code==404
    assert all(w['id']!='outside' for w in b.get(ROOT+'/options').json()['waves'])
    assert b.post(ROOT+'/reports',json={},headers={'X-CSRF-Token':'bad'}).status_code==403


def test_persistent_report_scope_snapshot_and_html_escape(harness):
    engine,login=harness; fill(engine); b=login('bureau')
    with Session(engine) as db:
        db.get(School,'s1').name='<script>alert(1)</script>';db.commit()
    response=b.post(ROOT+'/reports',json={'waveId':'w2','schoolId':'s1'})
    assert response.status_code==201,response.text
    report=response.json(); ident=report['id']
    assert report['snapshot']['summary']['average']==70
    with Session(engine) as db:
        for a in db.scalars(select(Assessment).where(Assessment.wave_id=='w2')): a.score=20
        db.commit()
        assert db.get(AnalysisReport,ident) is not None
    assert b.get(ROOT+'/reports/'+ident).json()['snapshot']==report['snapshot']
    assert b.get(ROOT+'?waveId=w2&schoolId=s1').json()['summary']['average']==20
    assert b.get(ROOT+'?waveId=w2&schoolId=s1').json()['summary']['reports']==1
    assert b.get(ROOT+'?waveId=w2').json()['summary']['reports']==0
    assert b.get(ROOT+'/reports?waveId=w2&schoolId=s1&size=1').json()['total']==1
    assert b.get(ROOT+'/reports?waveId=w2&schoolId=s1&size=1&page=2').json()['items']==[]
    exported=b.get(ROOT+'/reports/'+ident+'/export.html')
    assert '<script>' not in exported.text and '&lt;script&gt;' in exported.text
    assert '<td>70.0</td>' in exported.text and 'attachment;' in exported.headers['content-disposition']
    assert 'student_no' not in str(report['snapshot'])
    with Session(engine) as db:
        actions=set(db.scalars(select(AuditLog.action)))
        assert {'analysis.report.create','analysis.report.export'}<=actions
    assert b.post(ROOT+'/reports',json={'waveId':'w2','stage':'初中'}).status_code==422
    assert b.post(ROOT+'/reports',json={'extra':'ignored?'}).status_code==422


def test_dynamic_themes_validity_and_version_comparison(harness):
    engine,login=harness;fill(engine)
    with Session(engine) as db:
        for ident in ['v1','v2']:
            db.add(IndicatorVersion(id=ident,region_id='region',code=ident,name=ident,revision=1,snapshot={'themes':[{'id':'theme','name':'测试主题'}]},actor_id='bureau'))
        db.flush()
        for month,version in [(1,'v1'),(2,'v2'),(3,'v2'),(4,'v2')]:
            ident=f'd{month}'
            db.add(Wave(id=ident,region_id='region',code=ident,name=ident,starts_at=datetime(2026,month,1),assessment_mode='indicators',indicator_version_id=version))
            db.flush()
            if month==4: continue  # nearest published wave can have no results
            for i in range(6):
                db.add(DynamicAssessment(wave_id=ident,student_id=f's1-{i}',indicator_version_id=version,raw={},calculated={'score':month*10,'themes':[{'id':'theme','score':month*20}]},valid=i!=5))
        db.commit()
    b=login('bureau')
    d=b.get(ROOT+'?waveId=d2&theme=theme').json()
    assert d['previousWave'] is None and d['summary']['count']==5 and d['summary']['average']==40
    d=b.get(ROOT+'?waveId=d3&theme=theme').json()
    assert d['previousWave']['id']=='d2' and d['summary']['delta']==20 and d['summary']['pairs']==5
    assert b.get(ROOT+'?waveId=d4').json()['summary']['delta'] is None
    assert b.get(ROOT+'?waveId=d3&theme=dimension-0').status_code==422
    assert b.get(ROOT+'/options').json()['themes']['d3'][1]['id']=='theme'
