import csv
import io
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import AnalysisReport, Assessment, AuditLog, ClassRoom, InterventionCase, Student, User
from test_api import harness
from test_analysis import fill

ROOT='/api/v1/school-reports'


def test_library_merges_analysis_history_and_snapshots(harness):
    engine,login=harness;fill(engine);c=login('school')
    old=c.post('/api/v1/school-analysis/reports',json={'waveId':'w2'}).json()
    assert c.get(ROOT).json()['items'][0]['id']==old['id']
    r=c.post(ROOT,json={'kind':'school-analysis','analysis':{'waveId':'w2'}})
    assert r.status_code==201,r.text
    saved=r.json();ident=saved['id']
    assert saved['document']['stats'][-1]==['均分',70]
    assert c.get('/api/v1/school-analysis/reports?waveId=w2').json()['total']==2
    assert c.get(ROOT+'?size=1&page=2').json()['items'][0]['id']==old['id']
    assert c.get(ROOT+'?page=3&size=1').json()['items']==[]
    assert c.get(ROOT+'?q=不存在').json()['total']==0
    with Session(engine) as db:
        for a in db.scalars(select(Assessment).where(Assessment.wave_id=='w2')):a.score=0
        db.commit()
    assert c.get(ROOT+'/'+ident).json()==saved
    assert '70' in c.get(ROOT+'/'+ident+'/export.csv').text
    assert c.post(ROOT,json={'kind':'school-analysis','analysis':{'theme':'dimension-1'}}).status_code==422


def test_intervention_is_immutable_and_exports_are_safe(harness):
    engine,login=harness;c=login('school')
    with Session(engine) as db:
        db.get(Student,'p2').name='<script>alert(1)</script>'
        db.get(Student,'p2').student_no='=FORMULA'
        db.add(InterventionCase(id='outside',student_id='p3'));db.commit()
    r=c.post(ROOT,json={'kind':'school-intervention-report','intervention':{'classId':'c1'}})
    assert r.status_code==201,r.text
    saved=r.json();ident=saved['id']
    assert len(saved['document']['rows'])==1
    assert saved['snapshot']['summary']=={'total':1,'plans':0,'review':0,'closed':0}
    with Session(engine) as db:
        db.get(InterventionCase,'case1').status='已结案';db.get(Student,'p2').name='新姓名';db.commit()
    assert c.get(ROOT+'/'+ident).json()==saved
    html=c.get(ROOT+'/'+ident+'/export.html')
    assert '&lt;script&gt;' in html.text and '<script>' not in html.text and '新姓名' not in html.text
    rows=list(csv.reader(io.StringIO(c.get(ROOT+'/'+ident+'/export.csv').text.lstrip('\ufeff'))))
    assert len(rows)==2 and "'=FORMULA" in rows[1]
    assert c.get(ROOT+'?kind=school-intervention-report').json()['summary']['school-intervention-report']==1
    assert c.post(ROOT,json={'kind':'school-intervention-report','intervention':{'grade':'空年级'}}).status_code==422
    with Session(engine) as db:
        assert {'school.report.create','school.report.export.html','school.report.export.csv'}<=set(db.scalars(select(AuditLog.action)))


def test_permissions_types_csrf_and_school_transfer(harness):
    engine,login=harness;c=login('school');b=login('bureau')
    ident=c.post(ROOT,json={'kind':'school-intervention-report'}).json()['id']
    for role in ['bureau','teacher','student']:
        denied=login(role)
        for suffix in ['', '/options','/'+ident,'/'+ident+'/export.html','/'+ident+'/export.csv']:
            assert denied.get(ROOT+suffix).status_code==403
        assert denied.post(ROOT,json={'kind':'school-analysis'}).status_code==403
    for payload in [{'kind':'school-analysis','schoolId':'s2'},{'kind':'invalid'},{'kind':'school-intervention-report','analysis':{}},{'kind':'school-analysis','intervention':{}}]:
        assert c.post(ROOT,json=payload).status_code==422
    assert c.post(ROOT,json={'kind':'school-intervention-report','intervention':{'classId':'c2'}}).status_code==404
    assert c.post(ROOT,json={'kind':'school-analysis','analysis':{'classId':'c2'}}).status_code==404
    assert c.post(ROOT,json={'kind':'school-analysis'},headers={'X-CSRF-Token':'bad'}).status_code==403
    assert c.get(ROOT+'?size=100').status_code==422
    assert b.get('/api/v1/analysis/reports/'+ident).status_code==404
    assert b.get('/api/v1/bureau-dashboard/activity?category=评价报告').json()['total']==0
    assert b.get('/api/v1/bureau-dashboard/activity/report/'+ident).status_code==404
    bureau_id=b.post('/api/v1/analysis/reports',json={}).json()['id']
    assert c.get(ROOT+'/'+bureau_id).status_code==404
    with Session(engine) as db:
        db.get(User,'school').school_id='s2';db.commit()
    assert c.get(ROOT).json()['total']==0
    for suffix in ['','/export.html','/export.csv']:
        assert c.get(ROOT+'/'+ident+suffix).status_code==404
