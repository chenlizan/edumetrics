"""School-only overview; current roster statistics and actionable school work."""
from collections import defaultdict
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from .analysis import themes_for
from .bureau_dashboard import Filters, MIN_SAMPLE, grade_key, result_maps, stat
from .db import get_db
from .models import ClassRoom, CollectionTask, InterventionCase, School, Student, Submission, Task, User, Wave, utcnow
from .security import current_user
from .student_archives import ATTENTION, wave_info
from .waves import wave_scope

router = APIRouter(prefix='/api/v1/school-overview', tags=['school-overview'])
METHOD = '当前本校名册口径；完成率为有效测评记录人数／名册人数，不是采集审核进度。0分有效，缺测不补零；均分及分布少于5人隐藏。趋势仅同模式同版本，变化按同学生配对。风险来自当前名册，非自动预测，无历史风险同比。'


def school_user(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.role != 'school':
        raise HTTPException(403, '仅学校管理员可访问学校总览')
    if not db.scalar(select(School.id).where(School.id == user.school_id, School.region_id == user.region_id)):
        raise HTTPException(403, '账号未关联有效学校')
    return user


def year(wave):
    start = wave.starts_at.year - (wave.starts_at.month < 9)
    return f'{start}-{start+1}'


def available_waves(db, user):
    return list(db.scalars(wave_scope(user).order_by(Wave.starts_at.desc(), Wave.id.desc())))


@router.get('/options')
def options(user: User = Depends(school_user), db: Session = Depends(get_db)):
    waves = available_waves(db, user)
    classes = db.scalars(select(ClassRoom).where(ClassRoom.school_id == user.school_id).order_by(ClassRoom.grade, ClassRoom.name, ClassRoom.id)).all()
    return dict(school=dict(id=user.school_id, name=db.get(School, user.school_id).name),
                classes=[dict(id=c.id, name=c.name, stage=c.stage, grade=c.grade) for c in classes],
                waves=[dict(**wave_info(w), academicYear=year(w)) for w in waves],
                defaultWaveId=waves[0].id if waves else '',
                themes={w.id:[dict(id='overall', name='综合指数')]+themes_for(db,w) for w in waves})


@router.get('')
def overview(waveId: str = Query('', max_length=36), stage: str = Query('', max_length=30), grade: str = Query('', max_length=30), theme: str = Query('overall', max_length=100), q: str = Query('', max_length=100), classId: str = Query('', max_length=36), user: User = Depends(school_user), db: Session = Depends(get_db)):
    waves = available_waves(db, user)
    wave = next((w for w in waves if w.id == waveId), None) if waveId else next(iter(waves), None)
    if waveId and not wave:
        raise HTTPException(404, '波次不存在或无权访问')
    themes = themes_for(db, wave)
    if theme != 'overall' and theme not in {t['id'] for t in themes}:
        raise HTTPException(422, '该波次不支持所选主题')
    if classId and not db.scalar(select(ClassRoom.id).where(ClassRoom.id == classId, ClassRoom.school_id == user.school_id)):
        raise HTTPException(404, '班级不存在或无权访问')
    cq = select(ClassRoom).where(ClassRoom.school_id == user.school_id)
    if classId:
        cq = cq.where(ClassRoom.id == classId)
    if stage: cq = cq.where(ClassRoom.stage == stage)
    if grade: cq = cq.where(ClassRoom.grade == grade)
    if q.strip(): cq = cq.where(ClassRoom.name.contains(q.strip(), autoescape=True))
    classes = sorted(db.scalars(cq).all(), key=lambda c:(grade_key((c.stage,c.grade)),c.name,c.id))
    rows = db.execute(select(Student.id, Student.name, Student.student_no, Student.risk, Student.class_id, ClassRoom.name.label('class_name'), ClassRoom.stage, ClassRoom.grade).join(ClassRoom, ClassRoom.id == Student.class_id).where(Student.school_id == user.school_id, ClassRoom.id.in_([c.id for c in classes]))).all()
    history = [w for w in waves if wave and w.starts_at < wave.starts_at and w.assessment_mode == wave.assessment_mode and w.indicator_version_id == wave.indicator_version_id][:3]
    previous_wave = next(iter(history), None)
    timeline = [*reversed(history), wave] if wave else []
    # Shared scoring primitives receive a mandatory school filter; no regional baseline is returned.
    values = result_maps(db, user, timeline, Filters(schoolId=user.school_id), themes)
    current, complete = values.get(wave.id, ({},set())) if wave else ({},set())
    previous = values.get(previous_wave.id, ({},set()))[0] if previous_wave else {}
    by_class, by_grade = defaultdict(list), defaultdict(list)
    for r in rows:
        by_class[r.class_id].append(r); by_grade[(r.stage,r.grade)].append(r)
    for c in classes: by_grade[(c.stage,c.grade)]  # Empty classes remain part of school inventory.
    summary = stat(rows,current,theme,previous)
    completed = sum(r.id in complete for r in rows)
    summary.update(classes=len(classes), completed=completed, completionRate=round(100*completed/len(rows),1) if rows and wave else None)
    grades = [dict(id=s+'|'+g, name=g or '未登记年级', stage=s, **stat(members,current,theme,previous), previous=stat(members,previous,theme)['average']) for (s,g),members in sorted(by_grade.items(),key=lambda item:grade_key(item[0]))]
    class_rows = [dict(id=c.id,name=c.name,stage=c.stage,grade=c.grade,**stat(by_class[c.id],current,theme,previous)) for c in classes]
    return dict(school=dict(id=user.school_id,name=db.get(School,user.school_id).name), asOf=utcnow().isoformat()+'Z', filters=dict(waveId=wave.id if wave else '',stage=stage,grade=grade,theme=theme,q=q.strip(),classId=classId),
                wave=wave_info(wave),previousWave=wave_info(previous_wave),themes=themes,themeName=next((t['name'] for t in themes if t['id']==theme),'综合指数'),method=METHOD,minSample=MIN_SAMPLE,summary=summary,grades=grades,
                trend=[dict(wave=wave_info(w),values=[dict(**t,**stat(rows,values[w.id][0],t['id'])) for t in (themes or [dict(id='overall',name='综合指数')]) if theme=='overall' or theme==t['id']]) for w in timeline],
                radar=[dict(**t,current=stat(rows,current,t['id']),previous=stat(rows,previous,t['id']),region=stat(rows,current,t['id'])) for t in themes],
                heat=[dict(id=c.id,name=c.name,stage=c.stage,grade=c.grade,values=[dict(**t,**stat(by_class[c.id],current,t['id'])) for t in ([dict(id='overall',name='综合指数')]+themes)]) for c in classes],
                risks=dict(classes=[c for c in class_rows if c['attention']],students=[dict(id=r.id,name=r.name,studentNo=r.student_no,className=r.class_name,risk=r.risk) for r in rows if r.risk in ATTENTION]))


def work_items(db, user):
    """Only current school records, with collection/wave closure guards matching workflow."""
    activity, todos = [], []
    today = datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat()
    tasks = list(db.scalars(select(Task).where(Task.school_id == user.school_id, Task.region_id == user.region_id, Task.kind == 'report').order_by(Task.created_at.desc(),Task.id)))
    submissions = defaultdict(list)
    for s in db.scalars(select(Submission).join(Task,Task.id==Submission.task_id).join(ClassRoom,ClassRoom.id==Submission.class_id).where(Task.school_id==user.school_id,Task.region_id==user.region_id,Task.kind=='report',ClassRoom.school_id==user.school_id)):
        submissions[s.task_id].append(s)
    parents = {p.id:p for p in db.scalars(select(CollectionTask).where(CollectionTask.id.in_([t.collection_id for t in tasks if t.collection_id])))}
    waves = {w.id:w for w in available_waves(db,user)}
    for t in tasks:
        parent = parents.get(t.collection_id)
        if parent and parent.status == '草稿': continue
        href = '#school/collection' + ('?record='+t.collection_id if t.collection_id else '')
        item = dict(id='task:'+t.id,title=t.name,category='数据填报',status=t.status,date=t.created_at.isoformat()+'Z',deadline=t.due_date,body=t.note,href=href)
        activity.append(item)
        if t.status in ('已完成','已关闭') or (parent and parent.status!='已发布') or (t.wave_id and (t.wave_id not in waves or waves[t.wave_id].status!='已发布')): continue
        subs=submissions[t.id]
        pending=sum(s.status=='待审核' for s in subs)
        if pending: todos.append({**item,'category':'需审核','title':f'{t.name} · {pending}班待审核','status':'待审核'})
        elif subs and all(s.status=='已通过' for s in subs): todos.append({**item,'category':'待汇总','title':t.name+' · 学校汇总','status':'待汇总'})
    for w in waves.values():
        activity.append(dict(id='wave:'+w.id,title=w.name,category='监测安排',status=w.status,date=(w.published_at or w.starts_at).isoformat()+'Z',deadline=w.ends_at.isoformat() if w.ends_at else '',body=w.note or '本校参与的监测波次；进度请在波次管理查看。',href='#school/waves'))
    cases=db.execute(select(InterventionCase,Student.name).join(Student,Student.id==InterventionCase.student_id).join(ClassRoom,ClassRoom.id==Student.class_id).where(Student.school_id==user.school_id,ClassRoom.school_id==user.school_id,InterventionCase.status!='已结案'))
    for c,name in cases:
        todos.append(dict(id='case:'+c.id,title=name+' · '+c.kind,category='干预支持',status=c.status,date='',deadline=c.due_date,body=c.plan or '尚未制定支持方案',href='#school/intervention?record='+c.id))
    for item in todos: item['overdue']=bool(item['deadline'] and item['deadline']<today)
    activity.sort(key=lambda r:(r['date'],r['id']),reverse=True)
    todos.sort(key=lambda r:(not r['overdue'],r['deadline'] or '9999',r['id']))
    return activity,todos


@router.get('/work')
def work(view: Literal['activity','todo']='activity',category: Literal['','数据填报','监测安排','需审核','待汇总','干预支持','已逾期']='',page: int=Query(1,ge=1),size: int=Query(4,ge=1,le=50),user: User=Depends(school_user),db: Session=Depends(get_db)):
    activity,todos=work_items(db,user); rows=activity if view=='activity' else todos
    counts={key:sum(r['category']==key for r in rows) for key in {r['category'] for r in rows}}
    if view=='todo': counts['已逾期']=sum(r['overdue'] for r in rows)
    total_all=len(rows)
    if category:
        rows = [r for r in rows if r.get('overdue')] if category == '已逾期' else [r for r in rows if r['category'] == category]
    return dict(items=rows[(page-1)*size:page*size],total=len(rows),allTotal=total_all,counts=counts,page=page,size=size)
