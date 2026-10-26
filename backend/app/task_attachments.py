"""Private teacher task materials shared with users who can access the task."""
from hashlib import sha256
from pathlib import PurePath
import re
import unicodedata
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .collections import lock_for_transition
from .db import get_db
from .models import AuditLog, Task, TaskAttachment, User, utcnow
from .security import current_user, new_id, require_role

router = APIRouter(prefix="/api/v1/tasks", tags=["task-attachments"])
MAX_FILE = 5 * 1024 * 1024
MAX_FILES = 5
MAX_TASK = 25 * 1024 * 1024
ALLOWED = {
    ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


class TaskAttachmentBodyLimit:
    """Bound multipart requests before the parser keeps large task files in memory."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST" or not re.match(r"^/api/v1/(?:tasks|submissions)/[^/]+/attachments$", scope["path"]):
            return await self.app(scope, receive, send)
        chunks, total = [], 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            total += len(chunk)
            if total > MAX_FILE + 1024 * 1024:
                return await JSONResponse({"detail": "上传请求过大，单个任务附件不得超过5MiB"}, status_code=413)(scope, receive, send)
            chunks.append(chunk)
            if not message.get("more_body", False):
                break
        body = b"".join(chunks)
        delivered = False
        async def bounded_receive():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()
        await self.app(scope, bounded_receive, send)


def visible_task(db: Session, user: User, task_id: str) -> Task:
    from .main import task_query
    task = db.scalar(task_query(db, user).where(Task.id == task_id))
    if not task:
        raise HTTPException(404, "任务不存在或无权访问")
    return task


def metadata(row: TaskAttachment) -> dict:
    return {"id": row.id, "filename": row.filename, "mediaType": row.media_type, "size": row.size, "createdAt": row.created_at.isoformat() + "Z"}


def state(db: Session, task: Task) -> dict:
    rows = db.scalars(select(TaskAttachment).where(TaskAttachment.task_id == task.id, TaskAttachment.deleted.is_(False)).order_by(TaskAttachment.created_at, TaskAttachment.id)).all()
    return {"taskId": task.id, "taskVersion": task.version, "items": [metadata(row) for row in rows], "limits": {"maxFileBytes": MAX_FILE, "maxFiles": MAX_FILES, "maxTaskBytes": MAX_TASK}}


def validate(filename: str, content: bytes) -> tuple[str, str]:
    filename = (filename or "").strip()
    if not filename or len(filename) > 160 or any(c in "/\\" or unicodedata.category(c).startswith("C") for c in filename):
        raise HTTPException(422, "文件名须为1–160字，不能包含路径或控制字符")
    if not content:
        raise HTTPException(422, "不能上传空文件")
    if len(content) > MAX_FILE:
        raise HTTPException(413, "单个任务附件不得超过5MiB")
    suffix = PurePath(filename).suffix.lower()
    if suffix not in ALLOWED:
        raise HTTPException(422, "仅支持PDF、PNG、JPG、Word或Excel附件")
    return filename, ALLOWED[suffix]


@router.get("/{task_id}/attachments")
def listing(task_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return state(db, visible_task(db, user, task_id))


@router.post("/{task_id}/attachments", status_code=201)
async def upload(task_id: str, id: UUID = Form(...), expectedVersion: int = Form(..., ge=1), file: UploadFile = File(...), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "teacher")
    task = visible_task(db, user, task_id)
    task, _ = lock_for_transition(db, user, task)
    if task.kind not in ("growth", "work"):
        raise HTTPException(422, "只有成长任务和班级事务支持任务附件")
    if task.status in ("已完成", "已关闭", "草稿"):
        raise HTTPException(409, "当前任务已结束，不能修改附件")
    content = await file.read() if hasattr(file, "read") else b""
    filename, media_type = validate(file.filename or "", content)
    digest = sha256(content).hexdigest()
    existing = db.scalar(select(TaskAttachment).where(TaskAttachment.task_id == task.id, TaskAttachment.request_id == str(id)).with_for_update())
    if existing:
        if existing.deleted or existing.digest != digest or existing.filename != filename:
            raise HTTPException(409, "相同请求编号已提交不同附件")
        return state(db, task)
    locked = task
    if not locked or locked.version != expectedVersion:
        raise HTTPException(409, "任务已变化，请刷新详情后重试")
    rows = db.scalars(select(TaskAttachment).where(TaskAttachment.task_id == task.id, TaskAttachment.deleted.is_(False)).with_for_update()).all()
    if len(rows) >= MAX_FILES:
        raise HTTPException(422, "每项任务最多保留5个附件，请先删除不需要的文件")
    if sum(row.size for row in rows) + len(content) > MAX_TASK:
        raise HTTPException(422, "单项任务附件总容量不能超过25MiB，请先删除不需要的文件")
    locked.version += 1
    db.add(TaskAttachment(id=str(id), task_id=locked.id, uploader_id=user.id, request_id=str(id), filename=filename, media_type=media_type, size=len(content), digest=digest, content=content, created_at=utcnow()))
    db.add(AuditLog(id=new_id(), actor_id=user.id, action="teacher.tasks.attachment.upload", target_id=locked.id))
    db.commit()
    return state(db, locked)


@router.get("/{task_id}/attachments/{attachment_id}/download")
def download(task_id: str, attachment_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    visible_task(db, user, task_id)
    row = db.execute(select(TaskAttachment.filename, TaskAttachment.media_type, TaskAttachment.content).where(TaskAttachment.id == attachment_id, TaskAttachment.task_id == task_id, TaskAttachment.deleted.is_(False))).first()
    if not row:
        raise HTTPException(404, "附件不存在或已删除")
    return Response(row.content, media_type=row.media_type, headers={"Content-Disposition": "attachment; filename=download; filename*=UTF-8''" + quote(row.filename, safe=""), "Cache-Control": "no-store", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'"})


@router.delete("/{task_id}/attachments/{attachment_id}")
def remove(task_id: str, attachment_id: str, expectedVersion: int = Query(..., ge=1), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "teacher")
    task = visible_task(db, user, task_id)
    task, _ = lock_for_transition(db, user, task)
    if task.kind not in ("growth", "work") or task.status in ("已完成", "已关闭", "草稿"):
        raise HTTPException(409, "当前任务已结束，不能修改附件")
    locked = task
    row = db.scalar(select(TaskAttachment).where(TaskAttachment.id == attachment_id, TaskAttachment.task_id == task.id).with_for_update())
    if not row:
        raise HTTPException(404, "附件不存在或已删除")
    if row.deleted:
        return state(db, task)
    if locked.version != expectedVersion:
        raise HTTPException(409, "任务已变化，请刷新详情后重试")
    locked.version += 1
    row.deleted = True
    row.filename, row.media_type, row.size, row.content = "", "", 0, b""
    db.add(AuditLog(id=new_id(), actor_id=user.id, action="teacher.tasks.attachment.delete", target_id=task.id))
    db.commit()
    return state(db, locked)
