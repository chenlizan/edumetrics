from uuid import uuid4

from sqlalchemy import select

from app.models import TaskAttachment
from test_api import harness

ROOT = "/api/v1/tasks"


def create_task(client):
    response = client.post("/api/v1/tasks", json={"name": "阅读材料", "note": "完成本周阅读并记录收获", "kind": "growth", "classId": "c1", "dueDate": "2099-11-20"})
    assert response.status_code == 201, response.text
    return response.json()


def upload(client, task, *, name="说明.pdf", content=b"%PDF-1.4\nmaterial\n%%EOF", request_id=None, version=None):
    return client.post(f"{ROOT}/{task['id']}/attachments", data={"id": request_id or str(uuid4()), "expectedVersion": str(version or task["version"])}, files={"file": (name, content, "application/pdf")})


def test_teacher_upload_download_and_delete(harness):
    engine, login = harness
    teacher, student = login("teacher"), login("student")
    task = create_task(teacher)
    listing = teacher.get(f"{ROOT}/{task['id']}/attachments")
    assert listing.status_code == 200 and listing.json()["items"] == []
    saved = upload(teacher, task)
    assert saved.status_code == 201, saved.text
    state = saved.json(); item = state["items"][0]
    assert state["taskVersion"] == task["version"] + 1 and item["filename"] == "说明.pdf"
    assert student.get(f"{ROOT}/{task['id']}/attachments").json()["items"][0]["id"] == item["id"]
    downloaded = student.get(f"{ROOT}/{task['id']}/attachments/{item['id']}/download")
    assert downloaded.status_code == 200 and downloaded.content.endswith(b"%%EOF") and downloaded.headers["cache-control"] == "no-store"
    removed = teacher.delete(f"{ROOT}/{task['id']}/attachments/{item['id']}", params={"expectedVersion": state["taskVersion"]})
    assert removed.status_code == 200 and removed.json()["items"] == []
    assert student.get(f"{ROOT}/{task['id']}/attachments/{item['id']}/download").status_code == 404
    with engine.connect() as connection:
        assert connection.execute(select(TaskAttachment.deleted).where(TaskAttachment.id == item["id"])).scalar_one()


def test_attachment_scope_and_version(harness):
    _, login = harness
    teacher, school, bureau, student = [login(role) for role in ("teacher", "school", "bureau", "student")]
    task = create_task(teacher)
    assert teacher.post(f"{ROOT}/{task['id']}/attachments", data={"id": str(uuid4()), "expectedVersion": "0"}, files={"file": ("x.pdf", b"%PDF-1.4\na\n%%EOF")}).status_code == 422
    saved = upload(teacher, task).json()
    assert teacher.delete(f"{ROOT}/{task['id']}/attachments/{saved['items'][0]['id']}", params={"expectedVersion": 1}).status_code == 409
    assert school.get(f"{ROOT}/{task['id']}/attachments").status_code == 200
    assert bureau.get(f"{ROOT}/{task['id']}/attachments").status_code == 200
    assert student.post(f"{ROOT}/{task['id']}/attachments", data={"id": str(uuid4()), "expectedVersion": "2"}, files={"file": ("x.pdf", b"%PDF-1.4\na\n%%EOF")}).status_code == 403
    assert teacher.get(f"{ROOT}/missing/attachments").status_code == 404


def test_attachment_idempotency_and_limits(harness):
    _, login = harness
    teacher = login("teacher")
    task = create_task(teacher)
    request_id = str(uuid4())
    first = upload(teacher, task, request_id=request_id).json()
    retry = upload(teacher, task, request_id=request_id)
    assert retry.status_code == 201 and retry.json() == first
    assert upload(teacher, task, request_id=request_id, name="other.pdf").status_code == 409
    current = {"id": task["id"], "version": first["taskVersion"]}
    assert upload(teacher, current, name="bad.exe", content=b"MZ").status_code == 422
    assert upload(teacher, current, name="empty.pdf", content=b"").status_code == 422


def test_attachment_filename_and_capacity_limits(harness):
    _, login = harness
    teacher = login("teacher")
    task = create_task(teacher)
    assert upload(teacher, task, name="../secret.pdf").status_code == 422
    assert upload(teacher, task, name="x.exe", content=b"MZ").status_code == 422
    assert upload(teacher, task, name="large.pdf", content=b"x" * (5 * 1024 * 1024 + 1)).status_code == 413
