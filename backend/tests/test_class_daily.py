from datetime import date, timedelta
from uuid import uuid4

from test_api import harness

ROOT = '/api/v1/class-management'


def login(harness):
    _, login_as = harness
    return login_as('teacher')


def test_daily_read_write_summary_and_idempotency(harness):
    client = login(harness)
    record_date = date.today().isoformat()
    initial = client.get(f'{ROOT}/c1/daily', params={'recordDate': record_date})
    assert initial.status_code == 200, initial.text
    state = initial.json()
    assert state['version'] == 0 and len(state['items']) == 2
    body = {
        'recordDate': record_date,
        'expectedVersion': state['version'],
        'rosterToken': state['rosterToken'],
        'requestId': str(uuid4()),
        'records': [
            {'studentId': 'p1', 'attendance': '出勤', 'performance': 5, 'note': '积极发言'},
            {'studentId': 'p2', 'attendance': '迟到', 'performance': 3, 'note': ''},
        ],
    }
    saved = client.put(f'{ROOT}/c1/daily', json=body)
    assert saved.status_code == 200, saved.text
    assert saved.json()['version'] == 1
    assert saved.json()['summary']['attendanceRate'] == 100.0
    retry = client.put(f'{ROOT}/c1/daily', json=body)
    assert retry.status_code == 200 and retry.json()['version'] == 1
    summary = client.get(f'{ROOT}/c1/daily/summary').json()
    assert summary['attendanceRate'] == 100.0 and summary['performanceAverage'] == 4.0
    stale = {**body, 'requestId': str(uuid4()), 'expectedVersion': 0}
    assert client.put(f'{ROOT}/c1/daily', json=stale).status_code == 409


def test_daily_scope_validation_and_future_date(harness):
    _, login_as = harness
    teacher = login_as('teacher')
    student = login_as('student')
    future = (date.today() + timedelta(days=1)).isoformat()
    assert teacher.get(f'{ROOT}/c1/daily', params={'recordDate': future}).status_code == 422
    assert student.get(f'{ROOT}/c1/daily', params={'recordDate': date.today().isoformat()}).status_code == 403
    state = teacher.get(f'{ROOT}/c1/daily', params={'recordDate': date.today().isoformat()}).json()
    bad = {'recordDate': date.today().isoformat(), 'expectedVersion': 0, 'rosterToken': state['rosterToken'], 'requestId': str(uuid4()), 'records': []}
    assert teacher.put(f'{ROOT}/c1/daily', json=bad).status_code == 422
    assert teacher.get(f'{ROOT}/c2/daily', params={'recordDate': date.today().isoformat()}).status_code == 404


def test_daily_trend_and_csv_export(harness):
    client = login(harness)
    record_date = date.today().isoformat()
    state = client.get(f'{ROOT}/c1/daily', params={'recordDate': record_date}).json()
    body = {'recordDate': record_date, 'expectedVersion': 0, 'rosterToken': state['rosterToken'], 'requestId': str(uuid4()),
            'records': [{'studentId': 'p1', 'attendance': '出勤', 'performance': 4, 'note': ''}, {'studentId': 'p2', 'attendance': '缺勤', 'performance': 2, 'note': ''}]}
    assert client.put(f'{ROOT}/c1/daily', json=body).status_code == 200
    trend = client.get(f'{ROOT}/c1/daily/trend', params={'days': 3})
    assert trend.status_code == 200 and len(trend.json()['items']) == 3
    assert trend.json()['items'][-1]['attendanceRate'] == 50.0
    exported = client.get(f'{ROOT}/c1/daily/export.csv', params={'days': 3})
    assert exported.status_code == 200 and '日期' in exported.text and record_date in exported.text
