from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import Assessment, Captcha, ClassRoom, InterventionCase, Region, School, Student, Submission, Task, TeacherClass, Thread, User, Wave, Message
from app.security import hasher, new_id, token_hash


@pytest.fixture
def harness():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)

    def session_override():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[get_db] = session_override
    with Session(engine) as db:
        db.add(Region(id="region", name="测试区"))
        db.add_all([School(id="s1", region_id="region", code="S1", name="第一学校"), School(id="s2", region_id="region", code="S2", name="第二学校")])
        db.flush()
        db.add_all([ClassRoom(id="c1", school_id="s1", code="C1", name="一班", grade="高一", stage="高中"), ClassRoom(id="c2", school_id="s2", code="C2", name="二班", grade="高一", stage="高中")])
        db.flush()
        db.add_all([Student(id="p1", school_id="s1", class_id="c1", student_no="1001", name="甲同学"), Student(id="p2", school_id="s1", class_id="c1", student_no="1002", name="乙同学", risk="重点关注"), Student(id="p3", school_id="s2", class_id="c2", student_no="2001", name="丙同学")])
        db.add_all([User(id="bureau", account="bureau", password_hash=hasher.hash("SecretPass123!"), name="局管理员", role="bureau", region_id="region"), User(id="school", account="school", password_hash=hasher.hash("SecretPass123!"), name="学校管理员", role="school", region_id="region", school_id="s1"), User(id="teacher", account="teacher", password_hash=hasher.hash("SecretPass123!"), name="老师", role="teacher", region_id="region", school_id="s1"), User(id="student", account="student", password_hash=hasher.hash("SecretPass123!"), name="甲同学", role="student", region_id="region", school_id="s1", student_id="p1")])
        db.add(TeacherClass(user_id="teacher", class_id="c1"))
        db.add_all([Wave(id="w1", region_id="region", code="W1", name="春季", starts_at=datetime(2025, 5, 1)), Wave(id="w2", region_id="region", code="W2", name="秋季", starts_at=datetime(2025, 11, 1))])
        db.add_all([Assessment(id=new_id(), student_id="p1", wave_id="w1", score=80, dimensions=[80, None, 70, 80, 80, 80], subjects=[80, 90, None, 70, 80, 90]), Assessment(id=new_id(), student_id="p1", wave_id="w2", score=85, dimensions=[85, None, 75, 85, 85, 85], subjects=[85, 95, None, 75, 85, 95])])
        db.add(InterventionCase(id="case1", student_id="p2"))
        db.add(Thread(id="thread1", student_id="p1", teacher_id="teacher"))
        db.add(Message(id="message1", thread_id="thread1", sender_id="teacher", recipient_id="student", body="学习有进步"))
        db.commit()

    def login_as(role):
        client = TestClient(app)
        with Session(engine) as db:
            challenge_id = f"captcha-{new_id()}"
            db.add(Captcha(id=challenge_id, code_hash=token_hash("ABCDE"), expires_at=datetime(2099, 1, 1)))
            db.commit()
        result = client.post("/api/v1/auth/login", json={"account": role, "password": "SecretPass123!", "challengeId": challenge_id, "code": "ABCDE"})
        assert result.status_code == 200, result.text
        client.headers.update({"X-CSRF-Token": result.json()["csrfToken"]})
        return client

    yield engine, login_as
    app.dependency_overrides.clear()
    engine.dispose()


def test_roles_scope_and_auth(harness):
    _, login_as = harness
    bureau, school, teacher, student = [login_as(role) for role in ("bureau", "school", "teacher", "student")]
    assert bureau.get("/api/v1/students").json()["total"] == 3
    assert school.get("/api/v1/students").json()["total"] == 2
    assert teacher.get("/api/v1/students").json()["total"] == 2
    assert student.get("/api/v1/students").json()["total"] == 1
    assert teacher.get("/api/v1/students/p3").status_code == 404
    assert bureau.get("/api/v1/schools/s2").json()["code"] == "S2"
    assert school.get("/api/v1/schools/s2").status_code == 404
    assert teacher.get("/api/v1/classes/c1").json()["code"] == "C1"
    assert teacher.get("/api/v1/classes/c2").status_code == 404
    assert student.get("/api/v1/classes/c1").status_code == 200
    assert student.get("/api/v1/classes/c2").status_code == 404
    assert student.get("/api/v1/cases").status_code == 403
    assert student.patch("/api/v1/students/p2", json={"name": "篡改"}).status_code == 403
    assert student.get("/api/v1/auth/me").json()["user"]["studentId"] == "p1"
    assert student.post("/api/v1/auth/logout", headers={"X-CSRF-Token": "wrong"}).status_code == 403
    assert student.post("/api/v1/auth/logout").status_code == 200
    assert student.get("/api/v1/students").status_code == 401


def test_collection_growth_cases_messages_and_version(harness):
    _, login_as = harness
    bureau, school, teacher, student = [login_as(role) for role in ("bureau", "school", "teacher", "student")]
    report = bureau.post("/api/v1/tasks", json={"name": "采集", "note": "填报数据", "kind": "report", "schoolId": "s1", "dueDate": "2026-11-20"}).json()
    assert report["kind"] == "report"
    assert teacher.post(f"/api/v1/tasks/{report['id']}/transition", json={"action": "汇总提交", "note": "越权", "expectedVersion": 1}).status_code == 403
    sub = teacher.get("/api/v1/submissions", params={"taskId": report["id"]}).json()["items"][0]
    submitted = teacher.post(f"/api/v1/tasks/{report['id']}/transition", json={"action": "提交学校", "note": "已核对", "targetId": sub["id"], "expectedVersion": 1})
    assert submitted.status_code == 200, submitted.text
    assert teacher.post(f"/api/v1/tasks/{report['id']}/transition", json={"action": "提交学校", "note": "重复", "targetId": sub["id"], "expectedVersion": 1}).status_code == 409
    approved = school.post(f"/api/v1/tasks/{report['id']}/transition", json={"action": "学校审核通过", "note": "通过", "targetId": sub["id"], "expectedVersion": 2})
    assert approved.status_code == 200, approved.text
    assert school.post(f"/api/v1/tasks/{report['id']}/transition", json={"action": "汇总提交", "note": "汇总", "expectedVersion": 1}).json()["status"] == "已完成"

    growth = teacher.post("/api/v1/tasks", json={"name": "阅读", "note": "写感想", "kind": "growth", "classId": "c1", "dueDate": "2026-11-20"}).json()
    own = student.get("/api/v1/submissions", params={"taskId": growth["id"]}).json()["items"][0]
    before = student.get("/api/v1/students/p1").json()["score"]
    assert student.post(f"/api/v1/tasks/{growth['id']}/transition", json={"action": "提交记录", "note": "读完了", "expectedVersion": 1}).status_code == 200
    assert teacher.post(f"/api/v1/tasks/{growth['id']}/transition", json={"action": "审核通过", "note": "通过", "targetId": own["id"], "expectedVersion": 2}).status_code == 200
    assert student.get("/api/v1/students/p1").json()["score"] == before

    for client, action, version, extra in [(teacher, "制定方案", 1, {"owner": "老师", "dueDate": "2026-11-30", "plan": "每周辅导"}), (teacher, "开始跟踪", 2, {}), (teacher, "提交复核", 3, {}), (school, "复核通过", 4, {}), (school, "结案", 5, {})]:
        response = client.post("/api/v1/cases/case1/transition", json={"action": action, "note": "处理说明", "expectedVersion": version, **extra})
        assert response.status_code == 200, response.text
    assert teacher.post("/api/v1/cases/case1/transition", json={"action": "记录行动", "note": "重复", "expectedVersion": 6}).status_code == 409
    assert student.get("/api/v1/threads/thread1/messages").json()["items"][0]["status"] == "未读"
    assert student.post("/api/v1/threads/thread1/read").json()["updated"] == 1
    assert student.post("/api/v1/threads/thread1/messages", json={"text": "   "}).status_code == 422
    assert student.post("/api/v1/threads/thread1/messages", json={"text": "谢谢老师"}).status_code == 201
    assert teacher.get("/api/v1/threads/thread1/messages").json()["total"] == 2


def test_import_upsert_missing_values_filter_and_export(harness):
    engine, login_as = harness
    bureau, teacher, student = [login_as(role) for role in ("bureau", "teacher", "student")]
    csv_body = "school_code,student_no,wave_code,score,dimension_1,dimension_2,dimension_3,dimension_4,dimension_5,dimension_6,subject_1,subject_2,subject_3,subject_4,subject_5,subject_6\nS1,1001,W2,88,80,,70,80,80,80,90,,70,80,80,80\n"
    preview = bureau.post("/api/v1/imports/preview?kind=assessments", files={"file": ("assessments.csv", csv_body.encode(), "text/csv")})
    assert preview.status_code == 200, preview.text
    batch_id = preview.json()["batchId"]
    assert preview.json()["errors"] == []
    assert bureau.post("/api/v1/imports/commit", json={"batchId": batch_id}).json()["count"] == 1
    assert bureau.post("/api/v1/imports/commit", json={"batchId": batch_id}).json()["count"] == 1
    points = student.get("/api/v1/students/p1/assessments").json()
    assert points[-1]["score"] == 88
    assert points[-1]["scores"][1] is None
    assert points[-1]["subjects"][1] is None
    assert teacher.get("/api/v1/students", params={"schoolId": "s2"}).json()["total"] == 0
    assert teacher.get("/api/v1/snapshot").json()["metrics"][0]["value"] == "2"
    assert student.get("/api/v1/exports/students.csv").status_code == 403
    exported = teacher.get("/api/v1/exports/students.csv")
    assert exported.status_code == 200 and "甲同学" in exported.text and "丙同学" not in exported.text
    with Session(engine) as db:
        assert db.scalar(select(Assessment).where(Assessment.student_id == "p1", Assessment.wave_id == "w2")).score == 88


def test_admin_account_creation_and_reset_are_scoped(harness):
    _, login_as = harness
    bureau, school, teacher = [login_as(role) for role in ("bureau", "school", "teacher")]
    assert teacher.get("/api/v1/users").status_code == 403
    assert school.post("/api/v1/users", json={"account": "wrong", "password": "LongPassword1!", "name": "越权", "role": "teacher", "schoolId": "s2", "classIds": ["c2"]}).status_code == 403
    created = school.post("/api/v1/users", json={"account": "newteacher", "password": "LongPassword1!", "name": "新教师", "role": "teacher", "schoolId": "s1", "classIds": ["c1"]})
    assert created.status_code == 201, created.text
    assert created.json()["classIds"] == ["c1"]
    assert school.post("/api/v1/users/bureau/reset-password", json={"password": "AnotherPass1!"}).status_code == 404
    assert school.post(f"/api/v1/users/{created.json()['id']}/reset-password", json={"password": "AnotherPass1!"}).status_code == 200
    assert bureau.get("/api/v1/users").json()["total"] == 5


def test_school_class_student_import_order_and_repeated_batch(harness):
    _, login_as = harness
    bureau = login_as("bureau")
    files = [
        ("schools", "school_code,name,stage\nS3,第三学校,高中\n"),
        ("classes", "school_code,class_code,name,grade,stage\nS3,C3,三班,高一,高中\n"),
        ("students", "school_code,class_code,student_no,name,gender\nS3,C3,3001,丁同学,女\n"),
    ]
    for kind, content in files:
        preview = bureau.post(f"/api/v1/imports/preview?kind={kind}", files={"file": (f"{kind}.csv", content.encode(), "text/csv")})
        assert preview.status_code == 200 and preview.json()["errors"] == [], preview.text
        batch_id = preview.json()["batchId"]
        assert bureau.post("/api/v1/imports/commit", json={"batchId": batch_id}).status_code == 200
        assert bureau.post("/api/v1/imports/commit", json={"batchId": batch_id}).status_code == 200
    assert bureau.get("/api/v1/students").json()["total"] == 4
    assert bureau.get("/api/v1/students", params={"q": "丁同学"}).json()["items"][0]["school"] == "第三学校"
    assert bureau.get("/api/v1/imports/template/students").status_code == 200


def test_message_scope_changes_with_student_class(harness):
    engine, login_as = harness
    old_teacher, student = login_as("teacher"), login_as("student")
    with Session(engine) as db:
        db.add(ClassRoom(id="c3", school_id="s1", code="C3", name="三班", grade="高一", stage="高中"))
        db.add(User(id="teacher2", account="teacher2", password_hash=hasher.hash("SecretPass123!"), name="新老师", role="teacher", region_id="region", school_id="s1"))
        db.flush()
        db.add(TeacherClass(user_id="teacher2", class_id="c3"))
        db.get(Student, "p1").class_id = "c3"
        db.commit()
    assert old_teacher.get("/api/v1/threads/thread1/messages").status_code == 404
    assert student.post("/api/v1/threads/thread1/messages", json={"text": "换班后消息"}).status_code == 409
    new_teacher = login_as("teacher2")
    assert new_teacher.post("/api/v1/threads", params={"studentId": "p1"}).status_code == 201
    assert student.post("/api/v1/threads/thread1/messages", json={"text": "联系新老师"}).status_code == 201


def test_failed_captcha_counts_toward_login_limit(harness):
    engine, _ = harness
    client = TestClient(app)
    for index in range(6):
        with Session(engine) as db:
            challenge_id = f"failed-captcha-{index}"
            db.add(Captcha(id=challenge_id, code_hash=token_hash("ABCDE"), expires_at=datetime(2099, 1, 1)))
            db.commit()
        response = client.post("/api/v1/auth/login", json={"account": "teacher", "password": "SecretPass123!", "challengeId": challenge_id, "code": "WRONG" if index < 5 else "ABCDE"})
        assert response.status_code == (400 if index < 5 else 429)
