"""Teacher-owned plan adjustments preserve review state and immutable before/after."""
from datetime import date, datetime
from uuid import UUID
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from .db import get_db
from .models import AuditLog, CaseEvent, CasePlanEditEvent, InterventionCase, User
from .security import current_user, new_id, require_role

router=APIRouter(prefix='/api/v1/cases',tags=['case-plan-editing'])


def visible(db,user,ident,lock=False):
    from .main import case_query
    require_role(user,'teacher','school','bureau')
    q=case_query(db,user).where(InterventionCase.id==ident)
    row=db.scalar(q.with_for_update().execution_options(populate_existing=True) if lock else q)
    if not row:raise HTTPException(404,'个案不存在或不在当前范围')
    return row


def snapshot(row):return dict(owner=row.owner,dueDate=row.due_date,plan=row.plan)


class PlanEditInput(BaseModel):
    model_config=ConfigDict(extra='forbid',str_strip_whitespace=True)
    owner:str=Field(min_length=1,max_length=100)
    dueDate:date
    plan:str=Field(min_length=1,max_length=10000)
    reason:str=Field(min_length=1,max_length=4000)
    expectedVersion:int=Field(ge=1)
    requestId:UUID


@router.get('/{ident}/plan-history')
def history(ident:str,page:int=Query(1,ge=1),user:User=Depends(current_user),db:Session=Depends(get_db)):
    row=visible(db,user,ident)
    q=select(CasePlanEditEvent).where(CasePlanEditEvent.case_id==ident)
    total=db.scalar(select(func.count()).select_from(q.subquery()))
    events=db.scalars(q.order_by(CasePlanEditEvent.version.desc()).offset((page-1)*5).limit(5))
    return dict(current={**snapshot(row),'version':row.version,'status':row.status},editable=user.role=='teacher' and row.status in ('方案已制定','跟踪中'),page=page,size=5,total=total,
                items=[dict(id=e.id,actor=e.actor_name,reason=e.reason,before=e.before,after=e.after,version=e.version,createdAt=e.created_at.isoformat()+'Z') for e in events])


@router.patch('/{ident}/plan')
def edit(ident:str,body:PlanEditInput,user:User=Depends(current_user),db:Session=Depends(get_db)):
    require_role(user,'teacher');row=visible(db,user,ident,True)
    after=dict(owner=body.owner,dueDate=body.dueDate.isoformat(),plan=body.plan)
    previous=db.scalar(select(CasePlanEditEvent).where(CasePlanEditEvent.case_id==ident,CasePlanEditEvent.request_id==str(body.requestId)))
    if previous:
        if previous.actor_id!=user.id or previous.after!=after or previous.reason!=body.reason or previous.version!=body.expectedVersion+1:raise HTTPException(409,'相同请求编号已用于其他调整')
        return dict(version=row.version,savedVersion=previous.version,status=row.status)
    if row.status not in ('方案已制定','跟踪中'):raise HTTPException(409,'当前阶段不能调整方案，请等待退回跟踪或核对状态')
    if row.version!=body.expectedVersion:raise HTTPException(409,'个案已变化，草稿已保留，请核对最新方案后重试')
    if after['dueDate']!=row.due_date and body.dueDate<datetime.now(ZoneInfo('Asia/Shanghai')).date():raise HTTPException(422,'新的截止日期不能早于今天')
    before=snapshot(row)
    if before==after:raise HTTPException(422,'方案内容没有变化')
    row.owner,row.due_date,row.plan=body.owner,after['dueDate'],body.plan;row.version+=1
    db.add(CasePlanEditEvent(id=new_id(),case_id=ident,actor_id=user.id,actor_name=user.name,request_id=str(body.requestId),reason=body.reason,before=before,after=after,version=row.version))
    db.add(CaseEvent(id=new_id(),case_id=ident,actor_id=user.id,action='调整方案',note=body.reason,version=row.version))
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='case.plan.edit',target_id=ident));db.commit()
    return dict(version=row.version,savedVersion=row.version,status=row.status)
