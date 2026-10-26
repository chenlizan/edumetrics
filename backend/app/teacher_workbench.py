"""Read-only teacher desk scoped to current teaching assignments."""
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .analysis import themes_for
from .bureau_dashboard import Filters, result_maps, stat
from .db import get_db
from .models import CaseEvent, ClassRoom, CollectionTask, InterventionCase, Message, School, Student, Submission, Task, Thread, User, Wave, utcnow
from .scopes import classes_query, students_query
from .school_overview import year
from .security import current_user
from .student_archives import ATTENTION, wave_info
from .waves import wave_scope
from .teacher_scope import teacher_user, permitted_classes, available_waves

router = APIRouter(prefix='/api/v1/teacher-workbench', tags=['teacher-workbench'])
METHOD = '当前负责班级名册口径；0分有效，缺测不补零，有效／配对样本不足5人隐藏均值／变化。趋势与雷达只比较本人可访问且同模式同指标版本的波次；不提供全年级基准。关注来自当前名册，个案来自人工建档，未建立历史风险快照。任务、个案和消息为当前状态，不随监测波次回溯。'


@router.get('/options')
def options(user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    classes = permitted_classes(db, user); waves = available_waves(db, user, classes)
    return dict(school={'id':user.school_id,'name':db.get(School,user.school_id).name},
        classes=[dict(id=c.id,name=c.name,stage=c.stage,grade=c.grade) for c in classes],
        waves=[dict(**wave_info(w),academicYear=year(w)) for w in waves], defaultWaveId=waves[0].id if waves else '')


def work(db, user, class_ids, student_ids, cases, waves, today):
    subs_query = select(Submission).join(Task,Task.id==Submission.task_id).where(Task.region_id==user.region_id,Task.school_id==user.school_id,Submission.class_id.in_(class_ids),or_(Submission.student_id.is_(None),Submission.student_id.in_(student_ids)))
    submissions = defaultdict(list)
    for s in db.scalars(subs_query):
        submissions[s.task_id].append(s)
    tasks = list(db.scalars(select(Task).where(Task.region_id==user.region_id,Task.school_id==user.school_id,or_(Task.class_id.in_(class_ids),Task.id.in_(submissions.keys())))))
    parents = {p.id:p for p in db.scalars(select(CollectionTask).where(CollectionTask.id.in_([t.collection_id for t in tasks if t.collection_id])))}
    allowed_waves = {w.id for w in waves}
    items = []
    for t in tasks:
        if t.status in ('已完成','已关闭','草稿') or (t.wave_id and t.wave_id not in allowed_waves):
            continue
        if t.collection_id and (t.collection_id not in parents or parents[t.collection_id].status!='已发布'):
            continue
        base = dict(title=t.name,deadline=t.due_date,body=t.note,status=t.status,category='班级事务',href='?mode=live#teacher/tasks')
        if t.kind == 'report':
            for s in submissions[t.id]:
                if s.status in ('待提交','已退回'):
                    items.append(dict(**{**base,'status':s.status,'category':'数据填报','body':s.review_note or t.note,'href':'#teacher/collection'+('?record='+t.collection_id if t.collection_id else '')},id='submission:'+s.id, classId=s.class_id))
        elif t.kind == 'growth':
            pending = [s for s in submissions[t.id] if s.status=='待审核']
            if pending:
                items.append(dict(**{**base,'title':t.name+f' · {len(pending)}份待审核','status':'待审核','category':'成长审核'},id='task:'+t.id,classId=t.class_id))
        elif t.kind == 'work' and t.class_id in class_ids:
            items.append(dict(**base,id='task:'+t.id,classId=t.class_id))
    for c in cases:
        if c['status'] in ('未制定','方案已制定','跟踪中'):
            items.append(dict(id='case:'+c['id'],title=c['name']+' · '+c['topic'],deadline=c['deadline'],body=c['plan'] or c['note'],status=c['status'],category='干预跟进',href='?mode=live#teacher/intervention',classId=c['classId']))
    monday = today-timedelta(days=today.weekday()); sunday = monday+timedelta(days=6)
    for item in items:
        item['overdue'] = bool(item['deadline'] and item['deadline']<today.isoformat())
        item['thisWeek'] = bool(item['deadline'] and monday.isoformat()<=item['deadline']<=sunday.isoformat())
    return sorted(items,key=lambda r:(not r['overdue'],r['deadline'] or '9999',r['id']))


@router.get('')
def overview(waveId: str = Query('',max_length=36), classId: str = Query('',max_length=36), user: User = Depends(teacher_user), db: Session = Depends(get_db)):
    classes = permitted_classes(db,user); class_ids = [c.id for c in classes]
    if classId and classId not in class_ids:
        raise HTTPException(404, '班级不存在或无权访问')
    selected_ids = [classId] if classId else class_ids
    waves = available_waves(db,user,classes)
    wave = next((w for w in waves if w.id==waveId),None) if waveId else next(iter(waves),None)
    if waveId and not wave:
        raise HTTPException(404, '波次不存在或无权访问')
    query = students_query(db,user).join(ClassRoom,ClassRoom.id==Student.class_id).where(ClassRoom.school_id==Student.school_id,Student.class_id.in_(selected_ids))
    rows = db.execute(query.with_only_columns(Student.id,Student.name,Student.student_no,Student.risk,Student.gender,Student.class_id,ClassRoom.name.label('class_name'),ClassRoom.stage,ClassRoom.grade).order_by(Student.student_no,Student.id)).all()
    student_ids = query.with_only_columns(Student.id)
    themes = themes_for(db,wave)
    history = [w for w in waves if wave and w.starts_at<wave.starts_at and w.assessment_mode==wave.assessment_mode and w.indicator_version_id==wave.indicator_version_id][:3]
    previous_wave = next(iter(history),None); timeline = [*reversed(history),wave] if wave else []
    values = result_maps(db,user,timeline,Filters(schoolId=user.school_id),themes,student_ids=student_ids)
    current = values.get(wave.id,({},set()))[0] if wave else {}
    previous = values.get(previous_wave.id,({},set()))[0] if previous_wave else {}
    last_events = select(CaseEvent.case_id,func.max(CaseEvent.created_at).label('last_at')).group_by(CaseEvent.case_id).subquery()
    case_rows = db.execute(select(InterventionCase,last_events.c.last_at).outerjoin(last_events,InterventionCase.id==last_events.c.case_id).where(InterventionCase.student_id.in_(student_ids),InterventionCase.status!='已结案')).all()
    pupils = {r.id:r for r in rows}; cases=[]
    for c,last_at in case_rows:
        s=pupils[c.student_id]
        cases.append(dict(id=c.id,studentId=s.id,name=s.name,studentNo=s.student_no,classId=s.class_id,className=s.class_name,topic=c.kind,risk=c.risk,status=c.status,note=c.note or '尚未登记原因',plan=c.plan or '尚未制定方案',owner=c.owner or '尚未指定',deadline=c.due_date,lastAt=last_at.isoformat()+'Z' if last_at else ''))
    cases.sort(key=lambda r:(r['lastAt'],r['id']),reverse=True)
    by_student = {c['studentId']:c for c in cases}
    attention = [dict(id=s.id,name=s.name,studentNo=s.student_no,className=s.class_name,stage=s.stage,grade=s.grade,risk=s.risk,topic=by_student.get(s.id,{}).get('topic','名册关注'),note=by_student.get(s.id,{}).get('note','当前名册标记，无进行中的个案'),status=by_student.get(s.id,{}).get('status','未建档'),caseId=by_student.get(s.id,{}).get('id','')) for s in rows if s.risk in ATTENTION]
    messages = db.execute(select(Message,Student.name,Student.student_no,ClassRoom.name.label('class_name')).join(Thread,Thread.id==Message.thread_id).join(Student,Student.id==Thread.student_id).join(ClassRoom,ClassRoom.id==Student.class_id).where(Thread.teacher_id==user.id,Thread.student_id.in_(student_ids),Message.recipient_id==user.id).order_by(Message.created_at.desc(),Message.id.desc())).all()
    inbox = [dict(id=m.id,name=name,studentNo=no,className=cls,body=m.body,createdAt=m.created_at.isoformat()+'Z',unread=m.read_at is None,threadId=m.thread_id) for m,name,no,cls in messages]
    today = datetime.now(ZoneInfo('Asia/Shanghai')).date()
    items = work(db,user,selected_ids,student_ids,cases,waves,today)
    summary = stat(rows,current,'overall',previous)
    summary.update(classes=len(selected_ids),male=sum(s.gender=='男' for s in rows),female=sum(s.gender=='女' for s in rows),unknownGender=sum(s.gender not in ('男','女') for s in rows),todayTodos=sum(i['deadline']==today.isoformat() for i in items),todos=len(items),unread=sum(m['unread'] for m in inbox))
    return dict(school={'id':user.school_id,'name':db.get(School,user.school_id).name},asOf=utcnow().isoformat()+'Z',today=today.isoformat(),method=METHOD,
        filters={'waveId':wave.id if wave else '', 'classId':classId,'theme':'overall'},wave=wave_info(wave),previousWave=wave_info(previous_wave),themes=themes,summary=summary,
        trend=[dict(wave=wave_info(w),values=[dict(**t,**stat(rows,values[w.id][0],t['id'])) for t in ([dict(id='overall',name='综合指数')]+themes)]) for w in timeline],
        radar=[dict(**t,current=stat(rows,current,t['id']),previous=stat(rows,previous,t['id']),region=stat(rows,previous,t['id'])) for t in themes],attention=attention,cases=cases,work=items,messages=inbox)
