import csv
import io

from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.main import app
from app.models import Assessment, ClassRoom, Student, TeacherClass
from test_api import harness
from test_analysis import fill

ROOT = '/api/v1/teacher-classes'


def test_scope_roster_detail_export_and_revocation(harness):
    engine, login = harness
    fill(engine)
    teacher = login('teacher')
    assert TestClient(app).get(ROOT).status_code == 401
    for role in ['bureau', 'school', 'student']:
        client = login(role)
        for path in ['', '/options', '/students', '/students/p1', '/export.csv']:
            assert client.get(ROOT + path).status_code == 403
    with Session(engine) as db:
        db.add(ClassRoom(id='unassigned', school_id='s1', code='U', name='同校未授权班', stage='高中', grade='高一'))
        db.flush()
        db.add(Student(id='hidden', school_id='s1', class_id='unassigned', student_no='H', name='不能读取'))
        db.commit()
    for cls in ['unassigned', 'c2']:
        for path in ['', '/students', '/export.csv']:
            assert teacher.get(ROOT + path + '?classId=' + cls).status_code == 404
    assert teacher.get(ROOT + '/students/hidden?classId=c1').status_code == 404
    assert teacher.get(ROOT + '/students/p3?classId=c1').status_code == 404
    assert [c['id'] for c in teacher.get(ROOT + '/options').json()['classes']] == ['c1']
    with Session(engine) as db:
        db.execute(delete(TeacherClass).where(TeacherClass.user_id == 'teacher'))
        db.commit()
    empty = teacher.get(ROOT).json()
    assert empty['classroom'] is None and empty['summary']['students'] == 0
    assert empty['trend'] == []
    assert teacher.get(ROOT + '/students').json()['items'] == []
    assert teacher.get(ROOT + '?classId=c1').status_code == 404
    assert teacher.get(ROOT + '?waveId=w2').status_code == 404


def test_full_class_statistics_filtered_pagination_and_safe_export(harness):
    engine, login = harness
    fill(engine)
    teacher = login('teacher')
    with Session(engine) as db:
        db.get(Student, 's1-0').name = '=HYPERLINK("test")'
        db.get(Student, 's1-0').risk = '重点关注'
        db.commit()
    summary = teacher.get(ROOT + '?classId=c1&waveId=w2&q=s1-1').json()['summary']
    assert summary['students'] == 8 and summary['count'] == 6
    assert summary['average'] == 70 and summary['pairs'] == 6
    pages = [teacher.get(ROOT + f'/students?classId=c1&size=3&page={p}').json() for p in [1, 2, 3]]
    assert [len(p['items']) for p in pages] == [3, 3, 2]
    assert len({s['id'] for p in pages for s in p['items']}) == 8
    filtered = teacher.get(ROOT + '/students?classId=c1&q=s1-&size=3').json()
    assert filtered['total'] == 6
    rows = list(csv.reader(io.StringIO(teacher.get(ROOT + '/export.csv?classId=c1&q=s1-').text.lstrip('\ufeff'))))
    assert len(rows) == 7  # all matched students, not the first page
    assert rows[1][0].startswith("'=")
    assert teacher.get(ROOT + '/students?classId=c1&q=%').json()['total'] == 0
    risk = teacher.get(ROOT + '/students?classId=c1&risk=重点关注').json()
    assert any(s['id'] == 's1-0' for s in risk['items'])
    detail = teacher.get(ROOT + '/students/s1-0?classId=c1&waveId=w2').json()
    assert detail['score'] == 0 and detail['wave']['id'] == 'w2'


def test_empty_low_sample_missing_and_transferred_student(harness):
    engine, login = harness
    teacher = login('teacher')
    data = teacher.get(ROOT + '?classId=c1&waveId=w2').json()
    assert data['summary']['count'] < 5 and data['summary']['average'] is None
    with Session(engine) as db:
        db.add(ClassRoom(id='empty', school_id='s1', code='EMPTY', name='空班', stage='高中', grade='高一'))
        db.flush()
        db.add(TeacherClass(user_id='teacher', class_id='empty'))
        db.get(Student, 'p1').class_id = 'c2'
        db.get(Student, 'p1').school_id = 's2'
        db.commit()
    assert teacher.get(ROOT + '/students/p1?classId=c1').status_code == 404
    empty = teacher.get(ROOT + '?classId=empty').json()
    assert empty['summary']['students'] == 0 and empty['summary']['average'] is None
    assert teacher.get(ROOT + '/students?classId=empty').json()['total'] == 0
