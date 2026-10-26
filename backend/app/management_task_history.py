"""Management discovery of scoped teacher tasks; detailed history uses existing APIs."""
from typing import Literal
from fastapi import APIRouter, Depends, Query
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from .db import get_db
from .models import Task, User, ClassRoom, School
from .security import current_user, require_role
from .scopes import get_class, schools_query
from .views import task_row
router=APIRouter(prefix='/api/v1/management-task-history',tags=['management-task-history'])


@router.get('')
def listing(q:str=Query('',max_length=180),kind:Literal['','growth','work']='',schoolId:str='',classId:str='',page:int=Query(1,ge=1),user:User=Depends(current_user),db:Session=Depends(get_db)):
    from .main import task_query
    require_role(user,'school','bureau')
    query=task_query(db,user).join(User,Task.owner_id==User.id).where(User.role=='teacher',Task.kind.in_(['growth','work']))
    if q.strip():query=query.where(Task.name.contains(q.strip(),autoescape=True))
    if kind:query=query.where(Task.kind==kind)
    if schoolId:query=query.where(Task.school_id.in_(schools_query(user).where(School.id==schoolId).with_only_columns(School.id)))
    if classId:
        get_class(db,user,classId);query=query.where(Task.class_id==classId)
    total=db.scalar(select(func.count()).select_from(query.subquery()))
    rows=db.scalars(query.order_by(Task.created_at.desc(),Task.id).offset((page-1)*10).limit(10))
    return dict(items=[task_row(db,t) for t in rows],page=page,size=10,total=total)


@router.get('/options')
def options(user:User=Depends(current_user),db:Session=Depends(get_db)):
    from .scopes import classes_query
    require_role(user,'school','bureau')
    return dict(schools=[dict(id=s.id,name=s.name) for s in db.scalars(schools_query(user).order_by(School.name))],classes=[dict(id=c.id,name=c.name,grade=c.grade,schoolId=c.school_id) for c in db.scalars(classes_query(db,user).order_by(ClassRoom.grade,ClassRoom.name,ClassRoom.id))])
