"""Bounded, private file storage. Downloads never expose a public object URL."""
from hashlib import sha256
from io import BytesIO
from pathlib import PurePath
import re
import unicodedata
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response
from PIL import Image, UnidentifiedImageError
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from .db import get_db
from .models import PersonalGrowthAttachment as Attachment, PersonalGrowthEntry as Entry, User, utcnow
from .personal_growth import get_entry, scope, serialize
from .student_portal import student_user

router = APIRouter(prefix='/api/v1/student-portal/entries', tags=['private-growth-attachments'])
MAX_FILE = 5 * 1024 * 1024
MAX_REQUEST = 6 * 1024 * 1024
MAX_FILES = 5
MAX_ACCOUNT = 50 * 1024 * 1024


class PrivateAttachmentBodyLimit:
    """Bound multipart input before its parser spools files, including chunked bodies."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or scope['method'] != 'POST' or not (
                scope['path'].startswith('/api/v1/student-portal/entries/') and scope['path'].endswith('/attachments')):
            return await self.app(scope, receive, send)
        parts, size = [], 0
        while True:
            message = await receive()
            if message['type'] == 'http.disconnect':
                return
            chunk = message.get('body', b'')
            size += len(chunk)
            if size > MAX_REQUEST:
                return await JSONResponse({'detail': '上传请求过大，单个附件不得超过5MiB'}, status_code=413)(scope, receive, send)
            parts.append(chunk)
            if not message.get('more_body', False):
                break
        body = b''.join(parts)
        delivered = False

        async def bounded_receive():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {'type': 'http.request', 'body': body, 'more_body': False}
            return await receive()

        await self.app(scope, bounded_receive, send)


def validate_file(filename, content):
    filename = (filename or '').strip()
    if not filename or len(filename) > 160 or any(c in '/\\' or unicodedata.category(c).startswith('C') for c in filename):
        raise HTTPException(422, '文件名须为1–160字，不能包含路径或控制字符')
    if not content:
        raise HTTPException(422, '不能上传空文件')
    if len(content) > MAX_FILE:
        raise HTTPException(413, '单个附件不得超过5MiB')
    suffix = PurePath(filename).suffix.lower()
    if suffix == '.pdf':
        if not re.match(rb'%PDF-[12]\.\d(?:\r|\n)', content) or not content.rstrip().endswith(b'%%EOF'):
            raise HTTPException(422, 'PDF内容与文件格式不匹配')
        return filename, 'application/pdf'
    if suffix not in ('.png', '.jpg', '.jpeg'):
        raise HTTPException(422, '仅支持PNG、JPG和PDF附件')
    try:
        with Image.open(BytesIO(content)) as img:
            expected = 'PNG' if suffix == '.png' else 'JPEG'
            if img.format != expected or img.width * img.height > 20_000_000:
                raise ValueError()
            img.verify()
        with Image.open(BytesIO(content)) as img:
            img.load()
    except (ValueError, OSError, UnidentifiedImageError, Image.DecompressionBombError):
        raise HTTPException(422, '图片无法读取、格式不匹配或超过2000万像素')
    return filename, 'image/png' if suffix == '.png' else 'image/jpeg'


def metadata(row):
    return dict(id=row.id, filename=row.filename, mediaType=row.media_type, size=row.size,
                createdAt=row.created_at.isoformat()+'Z')


def state(db, entry, locked=False):
    stmt = select(Attachment).where(Attachment.entry_id == entry.id, Attachment.deleted.is_(False)).order_by(Attachment.created_at, Attachment.id)
    rows = db.scalars(stmt.with_for_update() if locked else stmt).all()
    return dict(entry=serialize(entry), items=[metadata(row) for row in rows],
                limits=dict(maxFileBytes=MAX_FILE, maxFiles=MAX_FILES, maxAccountBytes=MAX_ACCOUNT))


def bump(db, user, entry_id, version, count_delta):
    result = db.execute(update(Entry).where(Entry.id == entry_id, *scope(user), Entry.deleted.is_(False),
        Entry.version == version).values(version=Entry.version+1, attachment_count=Entry.attachment_count+count_delta,
                                        updated_at=utcnow()))
    if not result.rowcount:
        db.rollback()
        raise HTTPException(409, '记录或附件已变化，请载入最新记录后重试')


@router.get('/{entry_id}/attachments')
def listing(entry_id: str, user: User = Depends(student_user), db: Session = Depends(get_db)):
    return state(db, get_entry(db, user, entry_id))


@router.post('/{entry_id}/attachments', status_code=201)
def upload(entry_id: str, id: UUID = Form(...), expectedVersion: int = Form(..., ge=1),
           file: UploadFile = File(...), user: User = Depends(student_user), db: Session = Depends(get_db)):
    get_entry(db, user, entry_id)
    try:
        content = file.file.read(MAX_FILE+1)
    finally:
        file.file.close()
    filename, media_type = validate_file(file.filename, content)
    digest = sha256(content).hexdigest()
    # All uploads for one account serialize the quota check. Locking reads see current
    # committed rows even under MySQL's repeatable-read isolation.
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    entry = db.scalar(select(Entry).where(Entry.id == entry_id, *scope(user), Entry.deleted.is_(False))
                      .with_for_update().execution_options(populate_existing=True))
    if not entry:
        raise HTTPException(404, '记录不存在或无权访问')
    old = db.scalar(select(Attachment).where(Attachment.id == str(id)).with_for_update())
    if old:
        if old.entry_id != entry.id:
            raise HTTPException(404, '附件不存在或无权访问')
        if old.deleted or old.digest != digest or old.filename != filename:
            raise HTTPException(409, '该上传请求已使用，请重新选择文件')
        return state(db, entry, locked=True)
    # Deduplicate the same file even when reselected after a lost response.
    duplicate = db.scalar(select(Attachment).where(Attachment.entry_id == entry.id, Attachment.deleted.is_(False),
        Attachment.digest == digest, Attachment.filename == filename).with_for_update())
    if duplicate:
        return state(db, entry, locked=True)
    if entry.version != expectedVersion:
        raise HTTPException(409, '记录或附件已变化，请载入最新记录后重试')
    if entry.attachment_count >= MAX_FILES:
        raise HTTPException(422, '每条记录最多保留5个附件，请先删除不需要的文件')
    # A locking read avoids a stale snapshot established by authentication.
    sizes = db.scalars(select(Attachment.size).join(Entry, Entry.id == Attachment.entry_id).where(
        Entry.owner_id == user.id, Attachment.deleted.is_(False)).with_for_update()).all()
    if sum(sizes)+len(content) > MAX_ACCOUNT:
        raise HTTPException(422, '个人附件总容量不能超过50MiB，请先删除不需要的文件')
    bump(db, user, entry.id, expectedVersion, 1)
    db.add(Attachment(id=str(id), entry_id=entry.id, filename=filename, media_type=media_type,
                      size=len(content), digest=digest, content=content))
    db.commit()
    return state(db, get_entry(db, user, entry_id))


@router.get('/{entry_id}/attachments/{attachment_id}/download')
def download(entry_id: str, attachment_id: str, user: User = Depends(student_user), db: Session = Depends(get_db)):
    get_entry(db, user, entry_id)
    # Read the content and live parent in one statement, so a committed parent deletion
    # cannot leave a separately authorized stale object available for download.
    row = db.execute(select(Attachment.filename, Attachment.content).join(Entry, Entry.id == Attachment.entry_id)
                     .where(Attachment.id == attachment_id, Attachment.entry_id == entry_id, Attachment.deleted.is_(False),
                            Entry.deleted.is_(False), *scope(user)).with_for_update()).first()
    if not row:
        raise HTTPException(404, '附件不存在或已删除')
    return Response(row.content, media_type='application/octet-stream', headers={
        'Content-Disposition': "attachment; filename=download; filename*=UTF-8''"+quote(row.filename, safe=''),
        'Cache-Control': 'no-store', 'Pragma': 'no-cache', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'"})


@router.delete('/{entry_id}/attachments/{attachment_id}')
def remove(entry_id: str, attachment_id: str, expectedVersion: int,
           user: User = Depends(student_user), db: Session = Depends(get_db)):
    entry = get_entry(db, user, entry_id)
    row = db.scalar(select(Attachment).where(Attachment.id == attachment_id, Attachment.entry_id == entry_id))
    if not row:
        raise HTTPException(404, '附件不存在或无权访问')
    if row.deleted:
        return state(db, entry)
    if expectedVersion < 1:
        raise HTTPException(422, '无效数据版本')
    bump(db, user, entry_id, expectedVersion, -1)
    db.execute(update(Attachment).where(Attachment.id == row.id).values(deleted=True, filename='', media_type='', size=0, content=b''))
    db.commit()
    return state(db, get_entry(db, user, entry_id))
