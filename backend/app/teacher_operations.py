"""Teacher task and conversation read models; writes reuse existing lifecycles."""
import csv
import io
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select, or_, func
from sqlalchemy.orm import Session
from .db import get_db
from .exports import safe_cell
from .models import AuditLog, ClassRoom, CollectionTask, Message, Student, Submission, Task, Thread, User
from .scopes import get_class, students_query
from .security import new_id
from .teacher_scope import teacher_user
from .views import task_row
from .waves import wave_scope

router = APIRouter(prefix='/api/v1/teacher-operations', tags=['teacher-operations'])


def task_filters(classId: str = '', q: str = Query('', max_length=100), kind: str = '', status: str = '', overdue: bool = False, start: date | None = None, end: date | None = None):
    if start and end and start > end:
        raise HTTPException(422, '开始日期不能晚于结束日期')
    return dict(classId=classId,q=q.strip(),kind=kind,status=status,overdue=overdue,start=start,end=end)


def task_data(db,user,f):
    from .main import task_query, submission_query
    if f['classId']:
        get_class(db,user,f['classId'])
    query = task_query(db,user)
    if f['kind']: query=query.where(Task.kind==f['kind'])
    if f['classId']:
        query=query.where(or_(Task.class_id==f['classId'], Task.id.in_(submission_query(db,user).where(Submission.class_id==f['classId']).with_only_columns(Submission.task_id))))
    if f['q']: query=query.where(Task.name.contains(f['q'],autoescape=True))
    if f['start']: query=query.where(Task.due_date>=f['start'].isoformat())
    if f['end']: query=query.where(Task.due_date<=f['end'].isoformat())
    tasks = list(db.scalars(query.order_by(Task.due_date,Task.id)))
    grouped=defaultdict(list)
    for sub in db.scalars(submission_query(db,user).where(Submission.task_id.in_([t.id for t in tasks]))): grouped[sub.task_id].append(sub)
    today=datetime.now(ZoneInfo('Asia/Shanghai')).date(); monday=today-timedelta(days=today.weekday()); sunday=monday+timedelta(days=6)
    allowed_waves={w.id for w in db.scalars(wave_scope(user))}
    parents={p.id:p for p in db.scalars(select(CollectionTask).where(CollectionTask.id.in_([t.collection_id for t in tasks if t.collection_id])))}
    rows=[]
    for task in tasks:
        subs=grouped[task.id]
        if f['classId']: subs=[s for s in subs if s.class_id==f['classId']]
        if task.kind=='report':
            for sub in subs:
                cls=db.get(ClassRoom,sub.class_id)
                parent=parents.get(task.collection_id)
                open_task=task.status not in ('已关闭','已完成','草稿') and (not task.wave_id or task.wave_id in allowed_waves) and (not task.collection_id or parent and parent.status=='已发布')
                state='已关闭' if task.status=='已关闭' or parent and parent.status=='已关闭' else '已完成' if sub.status=='已通过' else sub.status
                item={**task_row(db,task),'classId':cls.id,'class':cls.name,'displayStatus':state,'submissionCount':1,'approved':int(sub.status=='已通过'),'pending':0,'actionable':bool(open_task and sub.status in ('待提交','已退回')),'overdue':bool(open_task and task.due_date<today.isoformat() and sub.status in ('待提交','已退回'))}
                if f['status'] and state!=f['status'] or f['overdue'] and not item['overdue']: continue
                rows.append(item)
            continue
        approved=sum(s.status=='已通过' for s in subs); pending=sum(s.status=='待审核' for s in subs)
        done=task.status=='已完成' or (task.kind=='growth' and bool(subs) and approved==len(subs))
        state='已完成' if done else '已关闭' if task.status=='已关闭' else '待审核' if pending else '进行中' if task.kind=='growth' else task.status
        actionable=not done and task.status not in ('已关闭','草稿') and (not task.wave_id or task.wave_id in allowed_waves)
        row={**task_row(db,task),'displayStatus':state,'submissionCount':len(subs),'approved':approved,'pending':pending,'actionable':actionable,
            'overdue':bool(task.due_date and task.due_date<today.isoformat() and not done and task.status!='已关闭')}
        if f['status'] and state!=f['status']: continue
        if f['overdue'] and not row['overdue']: continue
        rows.append(row)
    return dict(items=rows,today=today.isoformat(),summary=dict(today=sum(r['dueDate']==today.isoformat() and r['actionable'] and (r['kind'] in ('work','report') or r['pending']>0) for r in rows),
        week=sum(monday.isoformat()<=r['dueDate']<=sunday.isoformat() for r in rows),done=sum(r['displayStatus']=='已完成' for r in rows),overdue=sum(r['overdue'] for r in rows),review=sum(r['pending'] for r in rows if r['actionable'])),
        week=[dict(date=(monday+timedelta(days=i)).isoformat(),items=[dict(id=r['id'],name=r['name'],status=r['displayStatus'],kind=r['kind'],classId=r['classId'],collectionId=r['collectionId']) for r in rows if r['dueDate']==(monday+timedelta(days=i)).isoformat()]) for i in range(7)],asOf=datetime.now(timezone.utc).isoformat())


@router.get('/tasks')
def tasks(f:dict=Depends(task_filters),page:int=Query(1,ge=1),size:int=Query(8,ge=1,le=100),user:User=Depends(teacher_user),db:Session=Depends(get_db)):
    data=task_data(db,user,f); rows=data.pop('items')
    return dict(**data,items=rows[(page-1)*size:page*size],total=len(rows),page=page,size=size)


@router.get('/tasks/export.csv')
def export_tasks(f:dict=Depends(task_filters),user:User=Depends(teacher_user),db:Session=Depends(get_db)):
    rows=task_data(db,user,f)['items']
    if len(rows)>10000: raise HTTPException(413,'导出超过10000条，请缩小范围')
    out=io.StringIO();writer=csv.writer(out);writer.writerow(['任务','类型','班级','截止日期','状态','逾期','通过数','提交目标数','待审核数'])
    for r in rows: writer.writerow([safe_cell(v) for v in [r['name'],{'growth':'成长任务','work':'班级事务','report':'数据填报'}[r['kind']],r['class'],r['dueDate'],r['displayStatus'],'是' if r['overdue'] else '否',r['approved'],r['submissionCount'],r['pending']]])
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='teacher.tasks.export',target_id=user.school_id));db.commit()
    return Response('\ufeff'+out.getvalue(),media_type='text/csv; charset=utf-8',headers={'Content-Disposition':'attachment; filename="teacher-tasks.csv"'})


@router.get('/contacts')
def contacts(classId:str='',q:str=Query('',max_length=100),page:int=Query(1,ge=1),size:int=Query(15,ge=1,le=100),user:User=Depends(teacher_user),db:Session=Depends(get_db)):
    if classId: get_class(db,user,classId)
    query=students_query(db,user).join(ClassRoom,Student.class_id==ClassRoom.id)
    if classId: query=query.where(Student.class_id==classId)
    if q.strip(): query=query.where(or_(Student.name.contains(q.strip(),autoescape=True),Student.student_no.contains(q.strip(),autoescape=True)))
    total=db.scalar(select(func.count()).select_from(query.subquery()))
    rows=db.execute(query.with_only_columns(Student,ClassRoom.name).order_by(Student.student_no,Student.id).offset((page-1)*size).limit(size))
    return dict(items=[dict(id=s.id,name=s.name,studentNo=s.student_no,className=c) for s,c in rows],total=total,page=page,size=size)


@router.get('/threads')
def threads(classId:str='',q:str=Query('',max_length=100),read:str='',start:date|None=None,end:date|None=None,page:int=Query(1,ge=1),size:int=Query(10,ge=1,le=100),user:User=Depends(teacher_user),db:Session=Depends(get_db)):
    if classId: get_class(db,user,classId)
    if start and end and start>end: raise HTTPException(422,'开始日期不能晚于结束日期')
    query=students_query(db,user).join(ClassRoom,Student.class_id==ClassRoom.id).join(Thread,Thread.student_id==Student.id).where(Thread.teacher_id==user.id)
    if classId: query=query.where(Student.class_id==classId)
    if q.strip(): query=query.where(or_(Student.name.contains(q.strip(),autoescape=True),Student.student_no.contains(q.strip(),autoescape=True)))
    records=list(db.execute(query.with_only_columns(Student,ClassRoom.name,Thread.id)))
    messages=defaultdict(list)
    for m in db.scalars(select(Message).where(Message.thread_id.in_([r[2] for r in records])).order_by(Message.created_at,Message.id)):
        local=m.created_at.replace(tzinfo=timezone.utc).astimezone(ZoneInfo('Asia/Shanghai')).date()
        if start and local<start or end and local>end: continue
        messages[m.thread_id].append(m)
    rows=[]; now=datetime.now(ZoneInfo('Asia/Shanghai')); month=now.strftime('%Y-%m')
    for s,c,ident in records:
        ms=messages[ident];unread=sum(m.recipient_id==user.id and m.read_at is None for m in ms)
        if read=='unread' and not unread or read=='read' and unread or (start or end) and not ms: continue
        last=ms[-1] if ms else None
        rows.append(dict(id=ident,studentId=s.id,name=s.name,studentNo=s.student_no,className=c,unread=unread,count=len(ms),lastMessage=last.body if last else '',lastAt=last.created_at.isoformat()+'Z' if last else None,
            month=sum(m.created_at.replace(tzinfo=timezone.utc).astimezone(ZoneInfo('Asia/Shanghai')).strftime('%Y-%m')==month for m in ms)))
    rows.sort(key=lambda r:(r['lastAt'] or '',r['id']),reverse=True)
    summary=dict(threads=len(rows),messages=sum(r['count'] for r in rows),unread=sum(r['unread'] for r in rows),unreadThreads=sum(r['unread']>0 for r in rows),month=sum(r['month'] for r in rows))
    return dict(items=rows[(page-1)*size:page*size],total=len(rows),page=page,size=size,summary=summary)
