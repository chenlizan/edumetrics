"""Versioned student submission materials, frozen when submitted and reviewed."""
from hashlib import sha256
from uuid import UUID
from urllib.parse import quote
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session
from .db import get_db
from .models import AuditLog, Submission, SubmissionAttachment, User
from .security import current_user, new_id, require_role
from .scopes import get_student
from .collections import lock_for_transition
from .task_attachments import visible_task, validate, metadata, MAX_FILE, MAX_FILES, MAX_TASK
from .waves import guard_write

router = APIRouter(prefix='/api/v1/submissions', tags=['submission-attachments'])
MAX_RETAINED = 100 * 1024 * 1024


def permitted(db, user, ident, lock=False):
    from .main import submission_query
    row = db.scalar(submission_query(db,user).where(Submission.id == ident))
    if not row or not row.student_id:
        raise HTTPException(404, '提交不存在或无权访问')
    task = visible_task(db,user,row.task_id)
    student = get_student(db,user,row.student_id)
    if task.kind != 'growth' or task.school_id != student.school_id or task.class_id != student.class_id or row.class_id != student.class_id:
        raise HTTPException(404, '提交已不在当前班级范围')
    if lock:
        task, _ = lock_for_transition(db,user,task)
        row = db.scalar(select(Submission).where(Submission.id == ident).with_for_update().execution_options(populate_existing=True))
        guard_write(db,user,task.wave_id,school_id=task.school_id,student_id=row.student_id)
    return task,row


def editable(task,row):
    return task.status not in ('已完成','已关闭','草稿') and row.status in ('待开始','进行中','已退回')


def submitted_files(row):
    return (row.snapshot or {}).get('attachments', [])


def state(db,user,task,row):
    files = list(db.scalars(select(SubmissionAttachment).where(SubmissionAttachment.submission_id==row.id,SubmissionAttachment.deleted.is_(False)).order_by(SubmissionAttachment.created_at,SubmissionAttachment.id))) if user.role=='student' else []
    can_edit = user.role=='student' and editable(task,row)
    if can_edit and task.wave_id:
        try: guard_write(db,user,task.wave_id,school_id=task.school_id,student_id=row.student_id)
        except HTTPException: can_edit=False
    return dict(submissionId=row.id,version=row.version,status=row.status,editable=can_edit,
                items=[metadata(f) for f in files] if user.role=='student' else submitted_files(row),
                limits=dict(maxFileBytes=MAX_FILE,maxFiles=MAX_FILES,maxTaskBytes=MAX_TASK,maxRetainedBytes=MAX_RETAINED))


def freeze(db,row):
    files=list(db.scalars(select(SubmissionAttachment).where(SubmissionAttachment.submission_id==row.id,SubmissionAttachment.deleted.is_(False)).order_by(SubmissionAttachment.created_at,SubmissionAttachment.id).with_for_update()))
    for item in files: item.retained=True
    row.snapshot={**(row.snapshot or {}),'attachments':[metadata(f) for f in files]}


@router.get('/{ident}/attachments')
def listing(ident:str,user:User=Depends(current_user),db:Session=Depends(get_db)):
    task,row=permitted(db,user,ident)
    return state(db,user,task,row)


@router.post('/{ident}/attachments',status_code=201)
async def upload(ident:str,id:UUID=Form(...),expectedVersion:int=Form(...,ge=1),file:UploadFile=File(...),user:User=Depends(current_user),db:Session=Depends(get_db)):
    require_role(user,'student')
    task,row=permitted(db,user,ident,True)
    if not editable(task,row): raise HTTPException(409,'当前提交或任务已锁定，不能修改附件')
    content=await file.read(MAX_FILE+1)
    filename,media_type=validate(file.filename or '',content)
    digest=sha256(content).hexdigest()
    previous=db.scalar(select(SubmissionAttachment).where(SubmissionAttachment.submission_id==row.id,SubmissionAttachment.request_id==str(id)).with_for_update())
    if previous:
        if previous.deleted or previous.digest!=digest or previous.filename!=filename: raise HTTPException(409,'相同请求编号已用于其他附件')
        return state(db,user,task,row)
    if row.version!=expectedVersion: raise HTTPException(409,'提交版本已变化，请刷新核对后重试')
    files=list(db.scalars(select(SubmissionAttachment).where(SubmissionAttachment.submission_id==row.id).with_for_update()))
    active=[f for f in files if not f.deleted]
    if len(active)>=MAX_FILES or sum(f.size for f in active)+len(content)>MAX_TASK: raise HTTPException(422,'每份提交最多5个有效附件、合计25MiB')
    if sum(f.size for f in files)+len(content)>MAX_RETAINED: raise HTTPException(422,'该提交累计保留材料已达100MiB上限')
    db.add(SubmissionAttachment(id=str(id),submission_id=row.id,uploader_id=user.id,request_id=str(id),filename=filename,media_type=media_type,size=len(content),digest=digest,content=content))
    row.version+=1
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='submission.attachment.upload',target_id=row.id));db.commit()
    return state(db,user,task,row)


@router.delete('/{ident}/attachments/{attachment_id}')
def remove(ident:str,attachment_id:str,expectedVersion:int=Query(...,ge=1),user:User=Depends(current_user),db:Session=Depends(get_db)):
    require_role(user,'student')
    task,row=permitted(db,user,ident,True)
    if not editable(task,row): raise HTTPException(409,'当前提交或任务已锁定，不能修改附件')
    item=db.scalar(select(SubmissionAttachment).where(SubmissionAttachment.id==attachment_id,SubmissionAttachment.submission_id==row.id).with_for_update())
    if not item: raise HTTPException(404,'附件不存在')
    if item.deleted:return state(db,user,task,row)
    if row.version!=expectedVersion:raise HTTPException(409,'提交版本已变化，请刷新核对后重试')
    item.deleted=True
    if not item.retained:item.content=b'';item.size=0
    row.version+=1
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='submission.attachment.delete',target_id=row.id));db.commit()
    return state(db,user,task,row)


@router.get('/{ident}/attachments/{attachment_id}/download')
def download(ident:str,attachment_id:str,user:User=Depends(current_user),db:Session=Depends(get_db)):
    permitted(db,user,ident)
    item=db.scalar(select(SubmissionAttachment).where(SubmissionAttachment.id==attachment_id,SubmissionAttachment.submission_id==ident))
    if not item or (item.deleted and not item.retained) or (user.role!='student' and not item.retained):raise HTTPException(404,'附件不存在或尚未正式提交')
    return Response(item.content,media_type=item.media_type,headers={'Content-Disposition':"attachment; filename=download; filename*=UTF-8''"+quote(item.filename,safe=''),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"})
