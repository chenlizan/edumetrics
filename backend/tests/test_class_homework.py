from datetime import date
from uuid import uuid4

from sqlalchemy.orm import Session

from app.models import Submission, Task
from test_api import harness


def test_class_homework_rate_uses_current_growth_targets(harness):
    engine, login_as = harness
    with Session(engine) as db:
        task = Task(id=str(uuid4()), region_id='region', school_id='s1', class_id='c1', kind='growth',
                    name='本周阅读', note='提交阅读记录', due_date=date.today().isoformat(), owner_id='teacher', status='已发布')
        db.add(task)
        db.flush()
        db.add_all([
            Submission(id=str(uuid4()), task_id=task.id, class_id='c1', student_id='p1', target_key='p1', status='待审核'),
            Submission(id=str(uuid4()), task_id=task.id, class_id='c1', student_id='p2', target_key='p2', status='已通过'),
        ])
        db.commit()
    teacher = login_as('teacher')
    data = teacher.get('/api/v1/teacher-classes?classId=c1').json()
    assert data['homework'] == {'taskCount': 1, 'targetCount': 2, 'submittedCount': 2, 'completionRate': 100.0}
    assert teacher.get('/api/v1/teacher-classes?classId=c2').status_code == 404
