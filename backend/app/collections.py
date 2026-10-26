"""Real collection coordination; assessment imports remain an independent wave workflow."""
import csv
import hashlib
import io
import json
from datetime import date
from typing import Literal
from zoneinfo import ZoneInfo
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.orm import Session

from .db import get_db
from .models import Assessment, DynamicAssessment, AuditLog, ClassRoom, CollectionEvent, CollectionStudent, CollectionTask, School, Student, Submission, Task, TeacherClass, User, Wave, WaveSchool, WaveStudent, utcnow
from .scopes import class_ids
from .security import current_user, new_id, require_role
from .waves import guard_write, paginate, wave_scope

router = APIRouter(prefix='/api/v1', tags=['collections'])


class Config(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(min_length=1, max_length=180)
    note: str = Field(min_length=1, max_length=4000)
    waveId: str
    startsAt: date
    endsAt: date
    schoolIds: list[str] = Field(min_length=1)
    stages: list[Literal['小学','初中','高中']] = Field(min_length=1, max_length=3)

    @model_validator(mode='after')
    def valid(self):
        self.name, self.note = self.name.strip(), self.note.strip()
        if not self.name or not self.note: raise ValueError('任务名称和要求不能为空')
        if self.endsAt < self.startsAt: raise ValueError('截止日期不得早于开始日期')
        if len(set(self.schoolIds)) != len(self.schoolIds) or len(set(self.stages)) != len(self.stages): raise ValueError('学校或学段不能重复')
        return self


class Edit(Config):
    expectedVersion: int = Field(ge=1)


class Version(BaseModel):
    expectedVersion: int = Field(ge=1)


class Publish(Version):
    token: str


class Close(Version):
    reason: str = Field(min_length=1, max_length=2000)


def scope(db, user):
    require_role(user, 'bureau','school','teacher')
    q = select(CollectionTask).where(CollectionTask.region_id == user.region_id)
    if user.role == 'bureau':
        return q.where(or_(CollectionTask.status != '草稿', CollectionTask.owner_id == user.id))
    children = select(Task.collection_id).where(Task.school_id == user.school_id)
    if user.role == 'teacher':
        children = children.where(Task.id.in_(select(Submission.task_id).where(Submission.class_id.in_(class_ids(db,user)))))
        return q.where(CollectionTask.status != '草稿', CollectionTask.id.in_(children))
    return q.where(or_(and_(CollectionTask.status == '草稿', CollectionTask.owner_id == user.id), and_(CollectionTask.status != '草稿', CollectionTask.id.in_(children))))


def get(db,user,ident,lock=False):
    row=db.scalar(scope(db,user).where(CollectionTask.id==ident))
    if not row: raise HTTPException(404,'采集任务不存在或无权访问')
    if lock:
        if row.wave_id: guard_write(db,user,row.wave_id)
        row=db.scalar(select(CollectionTask).where(CollectionTask.id==ident).with_for_update().execution_options(populate_existing=True))
    return row


def manage(db,user,row):
    owner=db.get(User,row.owner_id)
    if user.role not in ('bureau','school') or user.role != owner.role or (user.role=='school' and owner.school_id!=user.school_id):
        raise HTTPException(403,'只能管理创建方范围内的采集任务')
    if row.status=='草稿' and row.owner_id!=user.id: raise HTTPException(403,'只能编辑自己创建的草稿')


def check_version(row,expected):
    if row.version!=expected: raise HTTPException(409,'状态或配置已变化，请刷新后重试')


def event(db,user,row,action,changes=None,school_id=None,class_id=None):
    db.add(CollectionEvent(id=new_id(),collection_id=row.id,actor_id=user.id,school_id=school_id,class_id=class_id,action=action,changes=changes or {}))
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='collection.'+action,target_id=row.id))


def config_dict(row):
    return {'name':row.name,'note':row.note,'waveId':row.wave_id,'startsAt':row.starts_at.isoformat(),'endsAt':row.ends_at.isoformat(),**row.config}


def validate_config(db,user,body):
    require_role(user,'bureau','school')
    wave=guard_write(db,user,body.waveId)
    if not wave or wave.legacy: raise HTTPException(422,'请选择已发布且历史配置已补齐的波次')
    if not set(body.stages).issubset(set(wave.stages)): raise HTTPException(422,'学段不在波次范围内')
    allowed=set(db.scalars(select(WaveSchool.school_id).where(WaveSchool.wave_id==wave.id)).all())
    if not set(body.schoolIds).issubset(allowed): raise HTTPException(422,'学校不在波次目标范围内')
    if user.role=='school' and body.schoolIds!=[user.school_id]: raise HTTPException(403,'学校只能创建本校任务')
    return wave


def child_query(db,user,row):
    q=select(Task).where(Task.collection_id==row.id)
    if user.role!='bureau': q=q.where(Task.school_id==user.school_id)
    if user.role=='teacher': q=q.where(Task.id.in_(select(Submission.task_id).where(Submission.class_id.in_(class_ids(db,user)))))
    return q


def submissions_query(db,user,row):
    q=select(Submission).join(Task).where(Task.collection_id==row.id)
    if user.role!='bureau': q=q.where(Task.school_id==user.school_id)
    if user.role=='teacher': q=q.where(Submission.class_id.in_(class_ids(db,user)))
    return q


def counts(rows):
    total=len(rows); approved=sum(s.status=='已通过' for s in rows)
    return {'classCount':total,'submittedClasses':sum(s.status in ('待审核','已通过') for s in rows),'approvedClasses':approved,'pendingClasses':sum(s.status=='待审核' for s in rows),'returnedClasses':sum(s.status=='已退回' for s in rows),'completionRate':round(100*approved/total,2) if total else None}


def serialize(db,user,row):
    subs=db.scalars(submissions_query(db,user,row)).all()
    children=db.scalars(child_query(db,user,row)).all()
    wave=db.get(Wave,row.wave_id) if row.wave_id else None
    owner=db.get(User,row.owner_id)
    students=select(func.count()).select_from(CollectionStudent).where(CollectionStudent.collection_id==row.id)
    if user.role!='bureau': students=students.where(CollectionStudent.school_id==user.school_id)
    if user.role=='teacher': students=students.where(CollectionStudent.class_id.in_(class_ids(db,user)))
    assessment_rate=None
    if wave and not wave.legacy:
        targets=select(WaveStudent.student_id).where(WaveStudent.wave_id==wave.id)
        if user.role!='bureau': targets=targets.where(WaveStudent.school_id==user.school_id)
        if user.role=='teacher': targets=targets.join(Student,Student.id==WaveStudent.student_id).where(Student.class_id.in_(class_ids(db,user)),Student.school_id==user.school_id)
        target_ids=set(db.scalars(targets).all())
        if wave.assessment_mode=='indicators':
            completed=set(db.scalars(select(DynamicAssessment.student_id).where(DynamicAssessment.wave_id==wave.id,DynamicAssessment.valid.is_(True),DynamicAssessment.student_id.in_(target_ids))).all())
        else:
            from .waves import valid_result
            completed={r.student_id for r in db.scalars(select(Assessment).where(Assessment.wave_id==wave.id,Assessment.student_id.in_(target_ids))).all() if valid_result(r)}
        assessment_rate=round(100*len(completed)/len(target_ids),2) if target_ids else None
    config=config_dict(row)
    if user.role!='bureau': config['schoolIds']=[user.school_id]
    return {'id':row.id,**config,'status':row.status,'version':row.version,'legacy':row.legacy,'owner':owner.name,'ownerRole':owner.role,'manageable':user.role in ('bureau','school') and user.role==owner.role and (user.role=='bureau' or owner.school_id==user.school_id) and (row.status!='草稿' or row.owner_id==user.id), 'wave':wave.name if wave else '', 'waveStatus':wave.status if wave else '', 'assessmentMode':wave.assessment_mode if wave else 'fixed','assessmentCompletionRate':assessment_rate,'studentCount':None if row.legacy or row.status=='草稿' else db.scalar(students),'schoolCount':len(children) if row.status!='草稿' else len(config['schoolIds']),'completedSchools':sum(t.status=='已完成' for t in children),'schoolTaskId':children[0].id if len(children)==1 else None,'schoolVersion':children[0].version if len(children)==1 else None,'publishedAt':row.published_at,'closedAt':row.closed_at,'closeReason':row.close_reason,'overdue':row.ends_at<datetime.now(ZoneInfo('Asia/Shanghai')).date() and row.status=='已发布',**counts(subs)}


def filtered(db,user,q='',year='',waveId='',schoolId='',stage='',status='',overdue=False):
    statement=scope(db,user)
    if q: statement=statement.where(CollectionTask.name.contains(q.strip(),autoescape=True))
    if waveId: statement=statement.where(CollectionTask.wave_id==waveId)
    if status: statement=statement.where(CollectionTask.status==status)
    if year:
        try: first=int(year.split('-')[0]); start=date(first,9,1); end=date(first+1,9,1)
        except ValueError: raise HTTPException(422,'学年格式无效')
        statement=statement.where(CollectionTask.starts_at>=start,CollectionTask.starts_at<end)
    if overdue: statement=statement.where(CollectionTask.ends_at<datetime.now(ZoneInfo('Asia/Shanghai')).date(),CollectionTask.status=='已发布')
    for field,value in [('schoolIds',schoolId),('stages',stage)]:
        if not value: continue
        if field=='schoolIds' and user.role!='bureau' and value!=user.school_id:
            statement=statement.where(False); continue
        if db.bind.dialect.name=='mysql':
            statement=statement.where(func.json_contains(func.json_extract(CollectionTask.config,'$.'+field),json.dumps(value))==1)
        else:
            elements=func.json_each(CollectionTask.config,'$.'+field).table_valued('value').alias()
            statement=statement.where(select(elements.c.value).where(elements.c.value==value).exists())
    return statement.order_by(CollectionTask.created_at.desc(),CollectionTask.id)


def list_page(items,page,size):
    return {'items':items[(page-1)*size:page*size],'total':len(items),'page':page,'size':size}


@router.get('/collection-options/waves')
def eligible_waves(q:str='',page:int=Query(1,ge=1),size:int=Query(20,ge=1,le=200),user:User=Depends(current_user),db:Session=Depends(get_db)):
    require_role(user,'bureau','school')
    statement=wave_scope(user).where(Wave.status=='已发布',Wave.legacy.is_(False))
    if q: statement=statement.where(or_(Wave.name.contains(q,autoescape=True),Wave.code.contains(q,autoescape=True)))
    return paginate(db,statement.order_by(Wave.starts_at.desc(),Wave.id),page,size,lambda w:{'id':w.id,'name':w.name,'stages':w.stages,'assessmentMode':w.assessment_mode})


@router.get('/collection-options/schools')
def eligible_schools(waveId:str,q:str='',page:int=Query(1,ge=1),size:int=Query(20,ge=1,le=200),user:User=Depends(current_user),db:Session=Depends(get_db)):
    require_role(user,'bureau','school')
    wave=db.scalar(wave_scope(user).where(Wave.id==waveId,Wave.status=='已发布',Wave.legacy.is_(False)))
    if not wave: raise HTTPException(404,'波次不存在或不可用于采集')
    statement=select(School).join(WaveSchool,WaveSchool.school_id==School.id).where(WaveSchool.wave_id==waveId,School.region_id==user.region_id)
    if user.role=='school': statement=statement.where(School.id==user.school_id)
    if q: statement=statement.where(or_(School.name.contains(q,autoescape=True),School.code.contains(q,autoescape=True)))
    return paginate(db,statement.order_by(School.name,School.id),page,size,lambda s:{'id':s.id,'name':s.name,'code':s.code})


@router.get('/collection-tasks')
def listing(q:str='',year:str='',waveId:str='',schoolId:str='',stage:str='',status:str='',overdue:bool=False,page:int=Query(1,ge=1),size:int=Query(20,ge=1,le=200),user:User=Depends(current_user),db:Session=Depends(get_db)):
    return paginate(db,filtered(db,user,q,year,waveId,schoolId,stage,status,overdue),page,size,lambda r:serialize(db,user,r))


@router.get('/collection-tasks/summary')
def summary(q:str='',year:str='',waveId:str='',schoolId:str='',stage:str='',status:str='',overdue:bool=False,user:User=Depends(current_user),db:Session=Depends(get_db)):
    ids=filtered(db,user,q,year,waveId,schoolId,stage,status,overdue).with_only_columns(CollectionTask.id).order_by(None)
    task_count=db.scalar(select(func.count()).select_from(ids.subquery())) or 0
    children=select(Task).where(Task.collection_id.in_(ids))
    submissions=select(Submission).join(Task).where(Task.collection_id.in_(ids))
    if user.role!='bureau':
        children=children.where(Task.school_id==user.school_id)
        submissions=submissions.where(Task.school_id==user.school_id)
    if user.role=='teacher':
        allowed=class_ids(db,user)
        children=children.where(Task.id.in_(select(Submission.task_id).where(Submission.class_id.in_(allowed))))
        submissions=submissions.where(Submission.class_id.in_(allowed))
    child_rows=children.subquery(); sub_rows=submissions.subquery()
    schools,complete=db.execute(select(func.count(child_rows.c.id),func.sum(case((child_rows.c.status=='已完成',1),else_=0)))).one()
    total,approved,pending,returned=db.execute(select(func.count(sub_rows.c.id),*[func.sum(case((sub_rows.c.status==state,1),else_=0)) for state in ('已通过','待审核','已退回')])).one()
    return {'taskCount':task_count,'schoolTaskCount':schools,'completedSchools':complete or 0,'pendingClasses':pending or 0,'returnedClasses':returned or 0,'classCount':total,'approvedClasses':approved or 0,'completionRate':round(100*(approved or 0)/total,2) if total else None}



@router.get('/collection-tasks/export')
def export(q:str='',year:str='',waveId:str='',schoolId:str='',stage:str='',status:str='',overdue:bool=False,user:User=Depends(current_user),db:Session=Depends(get_db)):
    out=io.StringIO(); writer=csv.writer(out)
    writer.writerow(['任务名称','波次','类型','开始日期','截止日期','目标学生','目标班级','已通过班级','审核完成率','状态','负责人'])
    def safe(v):
        text='' if v is None else str(v)
        return "'"+text if text.startswith(('=','+','-','@','\t','\r')) else text
    for r in db.scalars(filtered(db,user,q,year,waveId,schoolId,stage,status,overdue)):
        v=serialize(db,user,r); writer.writerow([safe(i) for i in [v['name'],v['wave'],'班级说明填报',v['startsAt'],v['endsAt'],v['studentCount'],v['classCount'],v['approvedClasses'],v['completionRate'],v['status'],v['owner']]])
    return Response('\ufeff'+out.getvalue(),media_type='text/csv; charset=utf-8',headers={'Content-Disposition':'attachment; filename="collection-tasks.csv"'})


@router.post('/collection-tasks',status_code=201)
def create(body:Config,user:User=Depends(current_user),db:Session=Depends(get_db)):
    validate_config(db,user,body)
    row=CollectionTask(id=new_id(),region_id=user.region_id,owner_id=user.id,wave_id=body.waveId,name=body.name,note=body.note,starts_at=body.startsAt,ends_at=body.endsAt,config={'schoolIds':body.schoolIds,'stages':body.stages})
    db.add(row); db.flush(); event(db,user,row,'创建草稿',config_dict(row)); db.commit()
    return serialize(db,user,row)


@router.get('/collection-tasks/{ident}')
def detail(ident:str,user:User=Depends(current_user),db:Session=Depends(get_db)):
    return serialize(db,user,get(db,user,ident))


@router.patch('/collection-tasks/{ident}')
def edit(ident:str,body:Edit,user:User=Depends(current_user),db:Session=Depends(get_db)):
    row=get(db,user,ident); manage(db,user,row)
    # Lock both wave rows in stable order when changing a draft's wave.
    for wave_id in sorted(set([row.wave_id,body.waveId])-{None}):
        db.scalar(select(Wave).where(Wave.id==wave_id,Wave.region_id==user.region_id).with_for_update().execution_options(populate_existing=True))
    row=db.scalar(select(CollectionTask).where(CollectionTask.id==ident).with_for_update().execution_options(populate_existing=True))
    check_version(row,body.expectedVersion)
    if row.status!='草稿': raise HTTPException(409,'只有草稿可编辑')
    validate_config(db,user,body); before=config_dict(row)
    row.name,row.note,row.wave_id,row.starts_at,row.ends_at=body.name,body.note,body.waveId,body.startsAt,body.endsAt
    row.config={'schoolIds':body.schoolIds,'stages':body.stages}; row.version+=1
    event(db,user,row,'编辑草稿',{'before':before,'after':config_dict(row)}); db.commit()
    return serialize(db,user,row)


def publication_preview(db,row):
    targets=[]; errors=[]; warnings=[]; classes={}
    statement=select(WaveStudent,Student,ClassRoom).join(Student,Student.id==WaveStudent.student_id).join(ClassRoom,ClassRoom.id==Student.class_id).where(WaveStudent.wave_id==row.wave_id,WaveStudent.school_id.in_(row.config['schoolIds']),WaveStudent.stage.in_(row.config['stages'])).order_by(WaveStudent.student_id)
    for target,student,cls in db.execute(statement.with_for_update()):
        if cls.school_id!=target.school_id or student.school_id!=target.school_id:
            errors.append(f'目标学生 {student.student_no} 无法分配到发布学校的班级'); continue
        targets.append({'studentId':student.id,'schoolId':target.school_id,'classId':cls.id,'stage':target.stage})
        if cls.id not in classes:
            teachers=list(db.scalars(select(TeacherClass.user_id).join(User,User.id==TeacherClass.user_id).where(TeacherClass.class_id==cls.id,User.active.is_(True),User.role=='teacher',User.school_id==cls.school_id)).all())
            classes[cls.id]={'id':cls.id,'name':cls.name,'grade':cls.grade,'stage':target.stage,'schoolId':cls.school_id,'studentCount':0,'teacherIds':sorted(teachers),'stages':[]}
            if not teachers: warnings.append(f'{db.get(School,cls.school_id).name} · {cls.name} 暂无启用的负责教师，请到账号管理补充')
        classes[cls.id]['studentCount']+=1
        classes[cls.id]['stages']=sorted(set(classes[cls.id]['stages']+[target.stage]))
        classes[cls.id]['stage']='、'.join(classes[cls.id]['stages'])
    schools=[]
    for ident in row.config['schoolIds']:
        number=sum(t['schoolId']==ident for t in targets)
        schools.append({'id':ident,'name':db.get(School,ident).name,'studentCount':number,'classCount':sum(c['schoolId']==ident for c in classes.values())})
        if not number: errors.append(f'{db.get(School,ident).name} 没有符合学段且可分配到本校班级的波次目标学生')
    wave=db.get(Wave,row.wave_id)
    payload={'version':row.version,'config':config_dict(row),'waveVersion':wave.version,'targets':targets,'classes':list(classes.values())}
    token=hashlib.sha256(json.dumps(payload,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    return {'token':token,'schools':schools,'schoolCount':len(schools),'classCount':len(classes),'studentCount':len(targets),'classes':list(classes.values()),'targets':targets,'errors':errors,'warnings':warnings}


@router.post('/collection-tasks/{ident}/publish-preview')
def preview(ident:str,body:Version,user:User=Depends(current_user),db:Session=Depends(get_db)):
    row=get(db,user,ident,True); manage(db,user,row); check_version(row,body.expectedVersion)
    if row.status!='草稿': raise HTTPException(409,'只有草稿可发布')
    validate_config(db,user,Config(**config_dict(row)))
    result=publication_preview(db,row); result.pop('targets'); return result


@router.post('/collection-tasks/{ident}/publish')
def publish(ident:str,body:Publish,user:User=Depends(current_user),db:Session=Depends(get_db)):
    row=get(db,user,ident,True); manage(db,user,row); check_version(row,body.expectedVersion)
    if row.status!='草稿': raise HTTPException(409,'只有草稿可发布')
    validate_config(db,user,Config(**config_dict(row))); result=publication_preview(db,row)
    if result['token']!=body.token: raise HTTPException(409,'目标名单或配置已变化，请重新预览')
    if result['errors']: raise HTTPException(422,{'message':'发布范围校验失败','errors':result['errors']})
    for school_id in row.config['schoolIds']:
        child=Task(id=new_id(),region_id=row.region_id,school_id=school_id,wave_id=row.wave_id,collection_id=row.id,kind='report',name=row.name,note=row.note,due_date=row.ends_at.isoformat(),owner_id=row.owner_id,status='已发布')
        db.add(child); db.flush()
        for cls in result['classes']:
            if cls['schoolId']==school_id:
                db.add(Submission(id=new_id(),task_id=child.id,class_id=cls['id'],target_key=cls['id'],snapshot={k:cls[k] for k in ('name','grade','stage','stages','studentCount')}))
    for target in result['targets']:
        db.add(CollectionStudent(collection_id=row.id,student_id=target['studentId'],school_id=target['schoolId'],class_id=target['classId'],stage=target['stage']))
    row.status='已发布'; row.version+=1; row.published_at=utcnow()
    event(db,user,row,'发布任务',{'schoolCount':result['schoolCount'],'classCount':result['classCount'],'studentCount':result['studentCount']}); db.commit()
    return serialize(db,user,row)


@router.post('/collection-tasks/{ident}/close')
def close(ident:str,body:Close,user:User=Depends(current_user),db:Session=Depends(get_db)):
    row=get(db,user,ident); manage(db,user,row)
    # Closing a collection remains possible after its wave has closed.
    if row.wave_id: db.scalar(select(Wave).where(Wave.id==row.wave_id).with_for_update().execution_options(populate_existing=True))
    row=db.scalar(select(CollectionTask).where(CollectionTask.id==ident).with_for_update().execution_options(populate_existing=True))
    check_version(row,body.expectedVersion)
    if row.status!='已发布': raise HTTPException(409,'只有已发布任务可提前关闭')
    if not body.reason.strip(): raise HTTPException(422,'请填写关闭原因')
    row.status='已关闭'; row.close_reason=body.reason.strip(); row.closed_at=utcnow(); row.version+=1
    event(db,user,row,'关闭任务',{'reason':row.close_reason}); db.commit(); return serialize(db,user,row)


@router.get('/collection-tasks/{ident}/classes')
def class_records(ident:str,status:str='',q:str='',page:int=Query(1,ge=1),size:int=Query(20,ge=1,le=200),user:User=Depends(current_user),db:Session=Depends(get_db)):
    from .views import submission_row
    row=get(db,user,ident); statement=submissions_query(db,user,row)
    if status: statement=statement.where(Submission.status==status)
    if q: statement=statement.join(ClassRoom).where(ClassRoom.name.contains(q,autoescape=True))
    def render(s):
        value=submission_row(db,s); child=db.get(Task,s.task_id)
        return {**value,'taskId':child.id,'school':db.get(School,child.school_id).name,'studentCount':(s.snapshot or {}).get('studentCount'),'submittedAt':s.submitted_at,'reviewedAt':s.reviewed_at,'writable':row.status=='已发布' and child.status!='已完成' and (not row.wave_id or db.get(Wave,row.wave_id).status=='已发布')}
    return paginate(db,statement.order_by(Submission.class_id,Submission.id),page,size,render)


@router.get('/collection-tasks/{ident}/progress')
def progress(ident:str,group:Literal['school','stage']='school',page:int=Query(1,ge=1),size:int=Query(20,ge=1,le=200),user:User=Depends(current_user),db:Session=Depends(get_db)):
    row=get(db,user,ident); children=db.scalars(child_query(db,user,row)).all(); subs=db.scalars(submissions_query(db,user,row)).all()
    result=[]
    keys=sorted({stage for s in subs for stage in (s.snapshot or {}).get('stages',[(s.snapshot or {}).get('stage',db.get(ClassRoom,s.class_id).stage)])}) if group=='stage' else [t.school_id for t in children]
    for key in keys:
        selected=[s for s in subs if (key in (s.snapshot or {}).get('stages',[(s.snapshot or {}).get('stage',db.get(ClassRoom,s.class_id).stage)]) if group=='stage' else db.get(Task,s.task_id).school_id==key)]
        child=next((t for t in children if t.school_id==key),None) if group=='school' else None
        missing=sum(not db.scalar(select(TeacherClass.user_id).join(User).where(TeacherClass.class_id==s.class_id,User.active.is_(True),User.role=='teacher',User.school_id==db.get(Task,s.task_id).school_id).limit(1)) for s in selected)
        result.append({'id':key,'name':key if group=='stage' else db.get(School,key).name,**counts(selected),'studentCount':None if row.legacy else (db.scalar(select(func.count()).select_from(CollectionStudent).where(CollectionStudent.collection_id==row.id,CollectionStudent.stage==key,CollectionStudent.class_id.in_([s.class_id for s in selected]))) if group=='stage' else sum((s.snapshot or {}).get('studentCount',0) or 0 for s in selected)),'unassignedClasses':missing,'taskId':child.id if child else None,'version':child.version if child else None,'status':child.status if child else '', 'submittedAt':child.submitted_at if child else None})
    return list_page(result,page,size)


@router.get('/collection-tasks/{ident}/events')
def events(ident:str,page:int=Query(1,ge=1),size:int=Query(20,ge=1,le=200),user:User=Depends(current_user),db:Session=Depends(get_db)):
    row=get(db,user,ident); statement=select(CollectionEvent).where(CollectionEvent.collection_id==row.id)
    if user.role!='bureau': statement=statement.where(or_(CollectionEvent.school_id==user.school_id,CollectionEvent.school_id.is_(None)))
    if user.role=='teacher': statement=statement.where(or_(CollectionEvent.class_id.in_(class_ids(db,user)),CollectionEvent.class_id.is_(None)))
    def render(e):
        changes=e.changes if user.role=='bureau' or e.school_id else {k:v for k,v in e.changes.items() if k in ('reason',)}
        return {'id':e.id,'actor':db.get(User,e.actor_id).name if user.role=='bureau' or db.get(User,e.actor_id).role=='bureau' or db.get(User,e.actor_id).school_id==user.school_id else '状态更新','action':e.action,'changes':changes,'createdAt':e.created_at,'classId':e.class_id,'schoolId':e.school_id}
    return paginate(db,statement.order_by(CollectionEvent.created_at.desc(),CollectionEvent.id),page,size,render)


def wrap_legacy(db,task):
    """Compatibility adapter; never infer a historical student roster."""
    subs=db.scalars(select(Submission).where(Submission.task_id==task.id)).all()
    stages=[]
    for s in subs:
        cls=db.get(ClassRoom,s.class_id); stages.append(cls.stage)
        s.snapshot={'name':cls.name,'grade':cls.grade,'stage':cls.stage,'studentCount':None}
    row=CollectionTask(id=task.id,region_id=task.region_id,owner_id=task.owner_id,wave_id=task.wave_id,name=task.name,note=task.note,starts_at=task.created_at.date(),ends_at=date.fromisoformat(task.due_date),config={'schoolIds':[task.school_id],'stages':sorted(set(stages))},status='已完成' if task.status=='已完成' else '已发布',legacy=True)
    db.add(row); db.flush(); task.collection_id=row.id
    return row


def lock_for_transition(db,user,task):
    """All task writers acquire the wave first, then their collection, then task."""
    if task.wave_id: guard_write(db,user,task.wave_id,school_id=task.school_id,class_id=task.class_id)
    parent=None
    if task.collection_id:
        parent=db.scalar(select(CollectionTask).where(CollectionTask.id==task.collection_id).with_for_update().execution_options(populate_existing=True))
        if parent.status!='已发布': raise HTTPException(409,'采集任务未发布、已完成或已关闭，不能处理')
    task=db.scalar(select(Task).where(Task.id==task.id).with_for_update().execution_options(populate_existing=True))
    if parent and task.status=='已完成': raise HTTPException(409,'学校已汇总，记录不可修改')
    return task,parent


def record_transition(db,user,parent,task,action,note,sub=None):
    if not parent: return
    event(db,user,parent,action,{'note':note,'targetId':sub.id if sub else task.id},school_id=task.school_id,class_id=sub.class_id if sub else None)
    if action=='汇总提交':
        task.submitted_at=utcnow(); task.summary_note=note
        db.flush()
        unfinished=db.scalar(select(Task.id).where(Task.collection_id==parent.id,Task.status!='已完成').limit(1).with_for_update())
        if not unfinished:
            parent.status='已完成'; parent.version+=1
            event(db,user,parent,'任务完成')
