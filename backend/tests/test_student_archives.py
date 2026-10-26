import csv
import io
from datetime import datetime
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import Assessment, ClassRoom, DynamicAssessment, IndicatorVersion, Region, School, Student, Wave
from test_api import harness

ROOT = '/api/v1/student-archives'


def test_scope_paging_export_and_complete(harness):
    engine, login = harness
    b = login('bureau')
    for role in ['student']:
        c = login(role)
        for path in ['', '/options', '/p1', '/export.csv']:
            assert c.get(ROOT + path).status_code == 403
    school = login('school')
    assert school.get(ROOT).json()['total'] == 2
    assert school.get(ROOT + '/options').json()['schools'] == [{'id': 's1', 'name': '第一学校'}]
    assert school.get(ROOT + '/p1').status_code == 200
    assert school.get(ROOT + '/p1').json()['groups'][-1]['name'] == '本校整体平均'
    assert school.get(ROOT + '/p3').status_code == 404
    assert school.get(ROOT, params={'schoolId': 's2'}).json()['total'] == 0
    with Session(engine) as db:
        db.add(Region(id='other', name='另一地区'))
        db.add(School(id='outside', region_id='other', code='X', name='外区学校'))
        db.add(ClassRoom(id='outside-class', school_id='outside', code='X', name='外区班级', grade='高一', stage='高中'))
        db.add(Student(id='outside-student', school_id='outside', class_id='outside-class', student_no='OUT', name='外区学生'))
        db.add(Wave(id='outside-wave', region_id='other', code='X', name='外区波次', starts_at=datetime(2030,1,1)))
        db.commit()
    r = b.get(ROOT, params={'size':1}).json()
    assert (r['total'], len(r['items']), r['summary']['attention'], r['wave']['id']) == (3,1,1,'w2')
    assert r['summary']['average'] == 85 and r['summary']['completeRate'] == 0
    assert b.get(ROOT+'/p1?waveId=w1').json()['current']['score'] == 80
    assert b.get(ROOT+'/outside-student').status_code == 404
    assert b.get(ROOT+'?waveId=outside-wave').status_code == 404
    assert b.get(ROOT+'?schoolId=outside').json()['total'] == 0
    options = b.get(ROOT+'/options').json()
    assert len(options['schools']) == 2 and len(options['waves']) == 2
    for params in ({'q':'1002'}, {'schoolId':'s1','risk':'关注'}, {'grade':'高一','stage':'高中','classId':'c1','q':'乙'}):
        data = b.get(ROOT, params=params).json()
        export = b.get(ROOT+'/export.csv', params=params)
        lines = list(csv.reader(io.StringIO(export.text.lstrip('\ufeff'))))
        assert data['total'] == 1 and len(lines) == 2 and lines[1][0] == '1002'
    assert b.get(ROOT+'?q=%25').json()['total'] == 0  # literal percent, not SQL wildcard


def test_zero_missing_ties_groups_and_safe_export(harness):
    engine, login = harness
    with Session(engine) as db:
        a = db.scalar(select(Assessment).where(Assessment.student_id=='p1', Assessment.wave_id=='w2'))
        a.score=0; a.dimensions=[0]*6; a.subjects=[0,None,80,80,80,80]
        db.add_all([Assessment(id='tie',student_id='p2',wave_id='w2',score=0,dimensions=[0]*6,subjects=[0]*6), Assessment(id='higher',student_id='p3',wave_id='w2',score=90,dimensions=[90]*6,subjects=[90]*6)])
        db.get(Student,'p1').name='=FORMULA'
        db.commit()
    b=login('bureau')
    r=b.get(ROOT+'?waveId=w2').json()
    assert r['summary']['average']==30 and r['summary']['scoreCount']==3
    assert r['summary']['completeRate']==66.7
    d=b.get(ROOT+'/p1?waveId=w2').json()
    assert d['ranking']=={'rank':2,'count':3} and d['delta']==-80
    assert d['subjects'][1]['score'] is None and d['subjects'][1]['rank'] is None
    assert [g['score'] for g in d['groups']]==[0,0,0,30]
    assert b.get(ROOT+'?q=1001').json()['summary']['average']==0
    assert b.get(ROOT+'/p1?waveId=w1').json()['delta'] is None
    lines=list(csv.reader(io.StringIO(b.get(ROOT+'/export.csv?q=1001&waveId=w2').text.lstrip('\ufeff'))))
    assert lines[1][1]=="'=FORMULA" and lines[1][8]=='0.0'
    assert b.get(ROOT+'/p2?waveId=w1').json()['current']['score'] is None


def test_dynamic_version_boundary_and_empty_states(harness):
    engine,login=harness
    with Session(engine) as db:
        for ident in ['v1','v2']:
            db.add(IndicatorVersion(id=ident,region_id='region',code=ident,name=ident,revision=1,snapshot={},actor_id='bureau'))
        db.flush()
        for ident,version in [('d1','v1'),('d2','v2')]:
            db.add(Wave(id=ident,region_id='region',code=ident,name=ident,starts_at=datetime(2026,1 if ident=='d1' else 2,1),assessment_mode='indicators',indicator_version_id=version))
            db.add(DynamicAssessment(wave_id=ident,student_id='p1',indicator_version_id=version,raw={},calculated={'score':70,'complete':True},valid=True))
        db.commit()
    b=login('bureau')
    d=b.get(ROOT+'/p1?waveId=d2').json()
    assert d['delta'] is None and len(d['trend'])==1 and d['subjects']==[]
    assert b.get(ROOT+'?q=不存在').json()['summary']['completeRate'] is None
    assert b.get(ROOT+'?waveId=missing').status_code==404
    assert b.get(ROOT+'/missing').status_code==404


def test_pagination_uses_full_scope_summary(harness):
    engine,login=harness
    with Session(engine) as db:
        for i in range(20):
            db.add(Student(id=f'paging-{i}',school_id='s1',class_id='c1',student_no=f'PAGE-{i:02d}',name=f'分页学生{i}'))
        db.commit()
    b=login('bureau')
    first=b.get(ROOT+'?q=分页学生&page=1').json()
    second=b.get(ROOT+'?q=分页学生&page=2').json()
    assert first['total']==second['total']==20
    assert len(first['items'])==15 and len(second['items'])==5
    assert first['summary']==second['summary']
    assert not ({r['id'] for r in first['items']} & {r['id'] for r in second['items']})
    assert b.get(ROOT+'?q=分页学生&page=3').json()['items']==[]
