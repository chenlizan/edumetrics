"""Bureau warning rollups, explicit support plans and evidence-based manual reviews."""
import csv
import html
import io
from collections import defaultdict
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .analysis import number
from .case_workflow import apply_transition
from .db import get_db
from .exports import safe_cell
from .models import Assessment, AuditLog, CaseEvent, ClassRoom, DynamicAssessment, IndicatorVersion, InterventionCase, InterventionEvaluation, InterventionGroup, InterventionGroupEvent, Region, School, Student, User, Wave
from .scopes import get_student, students_query
from .security import new_id
from .student_archives import DIMENSIONS, at, avg, bureau, options as archive_options, wave_for, wave_info

router = APIRouter(prefix='/api/v1/intervention', tags=['intervention'])
Kind = Literal['school', 'class', 'student']
KIND_LABELS = {'school': '学校', 'class': '班级', 'student': '学生'}
RISK_ORDER = {'正常': 0, '低风险': 1, '重点关注': 2, '中风险': 3, '高风险': 4}
METHOD = '测评按当前名册、同模式同版本比较；0分有效，缺测不补零；群体有效或配对样本不足5不展示。测评前后差异不代表干预因果效果。预警来自已有人工建档，自动触发阈值未配置。'


def filters(risk: str = '', schoolId: str = '', grade: str = '', classId: str = '', topic: str = '', status: str = '', q: str = Query('', max_length=100)):
    return dict(risk=risk, schoolId=schoolId, grade=grade, classId=classId, topic=topic, status=status, q=q.strip())


def catalogue(db, user, f):
    schools = {s.id: s for s in db.scalars(select(School).where(School.region_id == user.region_id))}
    classes = {c.id: c for c in db.scalars(select(ClassRoom).join(School).where(School.region_id == user.region_id))}
    if f.get('schoolId') and f['schoolId'] not in schools: raise HTTPException(404, '学校不存在或无权访问')
    if f.get('classId') and f['classId'] not in classes: raise HTTPException(404, '班级不存在或无权访问')
    records = db.execute(select(InterventionCase, Student).join(Student, InterventionCase.student_id == Student.id).join(School).where(School.region_id == user.region_id)).all()
    plans = {(p.kind, p.target_id): p for p in db.scalars(select(InterventionGroup).where(InterventionGroup.region_id == user.region_id))}
    reviews = latest_reviews(db, user)
    items = {kind: {} for kind in ['school', 'class', 'student']}
    def add(kind, ident, s, c, case=None, student=None):
        plan = case if kind == 'student' else plans.get((kind, ident))
        item = items[kind].setdefault(ident, {'id': ident, 'kind': kind, 'name': student.name if kind == 'student' else c.name if kind == 'class' else s.name,
            'schoolId': s.id, 'school': s.name, 'grade': c.grade if c else '', 'classId': c.id if c else '', 'className': c.name if c else '',
            'risk': '未标注', 'topics': set(), '_students': set(), '_classes': set(), 'status': plan.status if plan else '未制定', 'version': plan.version if plan else 0,
            'owner': plan.owner if plan else '', 'dueDate': plan.due_date if plan else '', 'hasPlan': bool(plan and plan.plan.strip()),
            'outcome': reviews.get((kind, ident)).outcome if (kind, ident) in reviews else None})
        if case and student:
            item['_students'].add(student.id); item['_classes'].add(student.class_id); item['topics'].add(case.kind)
            if RISK_ORDER.get(case.risk, -1) > RISK_ORDER.get(item['risk'], -2): item['risk'] = case.risk
    def fits(school_id, cls):
        return not ((f.get('schoolId') and school_id != f['schoolId']) or (f.get('classId') and cls.id != f['classId']) or (f.get('grade') and cls.grade != f['grade']))
    for case, student in records:
        cls = classes[student.class_id]; school = schools[student.school_id]
        if not fits(school.id, cls) or (f.get('risk') and case.risk != f['risk']) or (f.get('topic') and case.kind != f['topic']): continue
        add('student', student.id, school, cls, case, student); add('class', cls.id, school, cls, case, student); add('school', school.id, school, None, case, student)
        items['school'][school.id]['_classes'].add(cls.id)
    # Retain existing group plans even if a school/class no longer has case members.
    if not f.get('risk') and not f.get('topic'):
        for (kind, ident), plan in plans.items():
            if kind == 'class' and ident in classes:
                cls = classes[ident]
                if fits(cls.school_id, cls): add(kind, ident, schools[cls.school_id], cls)
            elif kind == 'school' and ident in schools and not f.get('grade') and not f.get('classId') and (not f.get('schoolId') or f['schoolId'] == ident):
                add(kind, ident, schools[ident], None)
    for kind in items:
        values=[]
        for item in items[kind].values():
            if f.get('status') and item['status'] != f['status']: continue
            if f.get('q') and not any(f['q'].lower() in item[k].lower() for k in ['name','school','grade','className']): continue
            item['count'] = len(item['_students']); item['topics'] = sorted(item['topics'])
            values.append(item)
        items[kind] = sorted(values, key=lambda r: (-RISK_ORDER.get(r['risk'], -1), r['school'], r['name'], r['id']))
    return items


def latest_reviews(db, user):
    result={}
    for r in db.scalars(select(InterventionEvaluation).where(InterventionEvaluation.region_id == user.region_id).order_by(InterventionEvaluation.version.desc(), InterventionEvaluation.created_at.desc(), InterventionEvaluation.id.desc())):
        result.setdefault((r.kind, r.target_id), r)
    return result


def public(item):
    return {k:v for k,v in item.items() if not k.startswith('_')}


def summary(rows):
    assessed=[r for r in rows if r['outcome'] in ['有效','无明显改善','效果不佳']]
    planned=sum(r['hasPlan'] for r in rows)
    return {'students': len(set().union(*(r['_students'] for r in rows))), 'classes': len(set().union(*(r['_classes'] for r in rows))),
            'plans': planned, 'coverage': round(planned/len(rows)*100,1) if rows else None, 'tracking': sum(r['status']=='跟踪中' for r in rows),
            'evaluated': len(assessed), 'effective': sum(r['outcome']=='有效' for r in assessed), 'effectRate': round(sum(r['outcome']=='有效' for r in assessed)/len(assessed)*100,1) if assessed else None}


@router.get('/options')
def options(user: User = Depends(bureau), db: Session = Depends(get_db)):
    data=archive_options(user,db)
    kinds=db.scalars(select(InterventionCase.kind).join(Student).join(School).where(School.region_id==user.region_id).distinct()).all()
    data.update({'topics': sorted(kinds), 'risks': list(RISK_ORDER), 'statuses': ['未制定','方案已制定','跟踪中','待复核','待结案','已结案']})
    return data


@router.get('')
def listing(kind: Kind = 'class', f: dict = Depends(filters), page: int = Query(1,ge=1), size: int = Query(8,ge=1,le=100), user: User = Depends(bureau), db: Session = Depends(get_db)):
    all_rows=catalogue(db,user,f); rows=all_rows[kind]
    return {'items': [public(r) for r in rows[(page-1)*size:page*size]], 'total':len(rows), 'page':page, 'size':size,
            'counts':{k:len(v) for k,v in all_rows.items()}, 'summary':summary(rows), 'asOf':datetime.now(timezone.utc).isoformat()}


def target(db,user,kind,ident,lock=False):
    cohort=students_query(db,user)
    if kind=='student':
        student=get_student(db,user,ident); cls=db.get(ClassRoom,student.class_id); school=db.get(School,student.school_id)
        statement=select(InterventionCase).where(InterventionCase.student_id==ident)
        plan=db.scalar(statement.with_for_update() if lock else statement)
        if not plan: raise HTTPException(404,'该学生尚未建立干预档案')
        name=student.name; cohort=cohort.where(Student.id==ident)
    else:
        if kind=='class':
            cls=db.scalar(select(ClassRoom).join(School).where(ClassRoom.id==ident,School.region_id==user.region_id))
            if not cls: raise HTTPException(404,'班级不存在或无权访问')
            school=db.get(School,cls.school_id); name=cls.name; cohort=cohort.where(Student.class_id==ident)
        else:
            school=db.scalar(select(School).where(School.id==ident,School.region_id==user.region_id))
            if not school: raise HTTPException(404,'学校不存在或无权访问')
            cls=None; name=school.name; cohort=cohort.where(Student.school_id==ident)
        statement=select(InterventionGroup).where(InterventionGroup.region_id==user.region_id,InterventionGroup.kind==kind,InterventionGroup.target_id==ident)
        plan=db.scalar(statement)
        if lock and plan is not None: plan=db.scalar(statement.with_for_update().execution_options(populate_existing=True))
    return {'id':ident,'kind':kind,'name':name,'school':school.name,'schoolId':school.id,'grade':cls.grade if cls else '', 'stage':cls.stage if cls else '', 'className':cls.name if cls else ''},plan,cohort


def results(db,user,wave):
    if not wave: return {},[]
    ids=students_query(db,user).with_only_columns(Student.id)
    if wave.assessment_mode=='indicators':
        version=db.get(IndicatorVersion,wave.indicator_version_id)
        themes=version.snapshot.get('themes',[]) if version else []
        names=[t['name'] for t in themes]
        rows=db.scalars(select(DynamicAssessment).where(DynamicAssessment.wave_id==wave.id,DynamicAssessment.indicator_version_id==wave.indicator_version_id,DynamicAssessment.valid.is_(True),DynamicAssessment.student_id.in_(ids)))
        return {r.student_id:{'score':number(r.calculated.get('score')),'values':[number(next((v.get('score') for v in r.calculated.get('themes',[]) if v['id']==t['id']),None)) for t in themes]} for r in rows},names
    rows=db.scalars(select(Assessment).where(Assessment.wave_id==wave.id,Assessment.student_id.in_(ids)))
    return {r.student_id:{'score':number(r.score),'values':[number(at(r.dimensions,i)) for i in range(6)]} for r in rows},DIMENSIONS


def comparison(db,user,kind,info,cohort,wave_id,allowed_waves=None):
    if allowed_waves is None:
        wave=wave_for(db,user,wave_id)
    else:
        wave=next((w for w in allowed_waves if w.id==wave_id),None) if wave_id else next(iter(allowed_waves),None)
        if wave_id and not wave: raise HTTPException(404,'波次不存在或无权访问')
    ids=set(db.scalars(cohort.with_only_columns(Student.id)))
    minimum=1 if kind=='student' else 5
    if not wave: return {'wave':None,'previousWave':None,'trend':[],'metrics':[],'method':METHOD}
    history=db.scalars(select(Wave).where(Wave.region_id==user.region_id,Wave.status.in_(['已发布','已关闭']),Wave.assessment_mode==wave.assessment_mode,Wave.indicator_version_id==wave.indicator_version_id,Wave.starts_at<=wave.starts_at).order_by(Wave.starts_at.desc(),Wave.id.desc())).all()
    if allowed_waves is not None: history=[w for w in history if w.id in {a.id for a in allowed_waves}]
    older=[w for w in history if w.starts_at<wave.starts_at][:3]
    chosen=[*reversed(older),wave]; previous=older[0] if older else None
    roster=db.execute(students_query(db,user).join(ClassRoom,Student.class_id==ClassRoom.id).with_only_columns(Student.id,ClassRoom.grade,ClassRoom.stage)).all()
    # Reference cohorts are current membership, same stage where known; no fabricated normative scores.
    regional={r.id for r in roster if not info['stage'] or r.stage==info['stage']}
    peers={r.id for r in roster if r.id in regional and (not info['grade'] or r.grade==info['grade'])}
    trend=[]; cache={};names=[]
    def average(group,data,threshold):
        values=[data[i]['score'] for i in group if i in data and data[i]['score'] is not None]
        return {'score':avg(values) if len(values)>=threshold else None,'count':len(values)}
    for w in chosen:
        data,names=results(db,user,w);cache[w.id]=data
        trend.append({'wave':wave_info(w),'target':average(ids,data,minimum),'peers':average(peers,data,5),'region':average(regional,data,5)})
    current=cache[wave.id];old=cache.get(previous.id,{}) if previous else {}; metrics=[]
    for i,name in enumerate(names):
        values=[at(current[s]['values'],i) for s in ids if s in current]; values=[v for v in values if v is not None]
        pairs=[(at(old[s]['values'],i),at(current[s]['values'],i)) for s in ids if s in old and s in current]
        pairs=[(a,b) for a,b in pairs if a is not None and b is not None]
        metrics.append({'name':name,'current':avg(values) if len(values)>=minimum else None,'count':len(values),'pairs':len(pairs),
                        'before':avg([a for a,b in pairs]) if len(pairs)>=minimum else None,'after':avg([b for a,b in pairs]) if len(pairs)>=minimum else None,
                        'delta':avg([b-a for a,b in pairs]) if len(pairs)>=minimum else None})
    return {'wave':wave_info(wave),'previousWave':wave_info(previous),'trend':trend,'metrics':metrics,'method':METHOD}


def review_row(r,actor):
    return {'id':r.id,'outcome':r.outcome,'note':r.note,'version':r.version,'createdAt':r.created_at.isoformat()+'Z','actor':actor,'snapshot':r.snapshot}


def detail_data(db,user,kind,ident,wave_id=''):
    info,plan,cohort=target(db,user,kind,ident)
    members=db.execute(select(InterventionCase,Student).join(Student).where(Student.id.in_(cohort.with_only_columns(Student.id))).order_by(Student.name,Student.id)).all()
    ids=list(db.scalars(cohort.with_only_columns(Student.id)))
    info.update({'students':len(ids),'count':len(members),'risk':max((c.risk for c,s in members),key=lambda r:RISK_ORDER.get(r,-1),default='未标注'),'topics':sorted({c.kind for c,s in members})})
    events=[]
    if plan:
        model=CaseEvent if kind=='student' else InterventionGroupEvent
        fk=model.case_id if kind=='student' else model.group_id
        for e,actor in db.execute(select(model,User.name).join(User,model.actor_id==User.id).where(fk==plan.id).order_by(model.version,model.created_at,model.id)):
            events.append({'id':e.id,'action':e.action,'note':e.note,'actor':actor,'createdAt':e.created_at.isoformat()+'Z'})
    reviews=[review_row(r,actor) for r,actor in db.execute(select(InterventionEvaluation,User.name).join(User,InterventionEvaluation.actor_id==User.id).where(InterventionEvaluation.region_id==user.region_id,InterventionEvaluation.kind==kind,InterventionEvaluation.target_id==ident).order_by(InterventionEvaluation.version.desc()))]
    return {'target':info,'plan':{'id':plan.id if plan else None,'status':plan.status if plan else '未制定','version':plan.version if plan else 0,'owner':plan.owner if plan else '', 'dueDate':plan.due_date if plan else '', 'content':plan.plan if plan else ''},
            'members':[{'id':s.id,'name':s.name,'status':c.status,'risk':c.risk,'topic':c.kind} for c,s in members], 'events':events,'evaluations':reviews,'comparison':comparison(db,user,kind,info,cohort,wave_id)}


@router.get('/targets/{kind}/{ident}')
def detail(kind:Kind,ident:str,waveId:str='',user:User=Depends(bureau),db:Session=Depends(get_db)):
    return detail_data(db,user,kind,ident,waveId)


class Transition(BaseModel):
    action: Literal['制定方案','开始跟踪','记录行动','提交复核','退回跟踪','复核通过','结案']
    expectedVersion:int=Field(ge=0)
    note:str=Field(min_length=1,max_length=4000)
    owner:str|None=Field(default=None,max_length=100)
    plan:str|None=Field(default=None,max_length=10000)
    dueDate:date|None=None


@router.post('/targets/{kind}/{ident}/transition')
def transition(kind:Kind,ident:str,body:Transition,user:User=Depends(bureau),db:Session=Depends(get_db)):
    info,plan,_=target(db,user,kind,ident,True)
    if not plan:
        if body.expectedVersion!=0 or body.action!='制定方案': raise HTTPException(409,'对象方案已变化或尚未制定，请刷新后重试')
        plan=InterventionGroup(id=new_id(),region_id=user.region_id,kind=kind,target_id=ident,status='未制定',owner='',due_date='',plan='',version=0)
        db.add(plan)
        try: db.flush()
        except IntegrityError:
            db.rollback();raise HTTPException(409,'方案已由其他人创建，请刷新后重试')
    apply_transition(plan,body,user)
    event=CaseEvent(id=new_id(),case_id=plan.id,actor_id=user.id,action=body.action,note=body.note.strip(),version=plan.version) if kind=='student' else InterventionGroupEvent(id=new_id(),group_id=plan.id,actor_id=user.id,action=body.action,note=body.note.strip(),version=plan.version)
    db.add(event);db.add(AuditLog(id=new_id(),actor_id=user.id,action='intervention.'+body.action,target_id=plan.id));db.commit()
    return {'version':plan.version,'status':plan.status}


class Evaluation(BaseModel):
    expectedVersion:int=Field(ge=1)
    outcome:Literal['有效','无明显改善','效果不佳','待观察']
    note:str=Field(min_length=1,max_length=4000)
    waveId:str=Field(default='',max_length=36)


@router.post('/targets/{kind}/{ident}/evaluations',status_code=201)
def evaluate(kind:Kind,ident:str,body:Evaluation,user:User=Depends(bureau),db:Session=Depends(get_db)):
    info,plan,cohort=target(db,user,kind,ident,True)
    if not plan or not plan.plan.strip(): raise HTTPException(409,'请先制定支持方案')
    if plan.version!=body.expectedVersion: raise HTTPException(409,'状态已变化，请刷新后重试')
    if not body.note.strip(): raise HTTPException(422,'请填写评估依据')
    snapshot=comparison(db,user,kind,info,cohort,body.waveId)
    plan.version+=1
    row=InterventionEvaluation(id=new_id(),region_id=user.region_id,kind=kind,target_id=ident,actor_id=user.id,outcome=body.outcome,note=body.note.strip(),snapshot=snapshot,version=plan.version)
    db.add(row);db.add(AuditLog(id=new_id(),actor_id=user.id,action='intervention.evaluate',target_id=plan.id));db.commit()
    return review_row(row,user.name)


@router.get('/examples')
def examples(user:User=Depends(bureau),db:Session=Depends(get_db)):
    items=catalogue(db,user,{})
    return {'items':[public(r) for kind in items for r in items[kind] if r['status']=='已结案' and r['outcome']=='有效']}


def export_rows(db,user,f,kind,selected):
    rows=catalogue(db,user,f)[kind]
    if selected:
        ids=set(selected.split(','));authorized={r['id'] for r in rows}
        if not ids<=authorized: raise HTTPException(404,'勾选对象已不在当前筛选或授权范围，请刷新')
        rows=[r for r in rows if r['id'] in ids]
    if len(rows)>10000: raise HTTPException(413,'导出超过10000项，请缩小范围')
    return rows


@router.get('/export.csv')
def export_csv(kind:Kind='class',selected:str=Query('',max_length=4000),f:dict=Depends(filters),user:User=Depends(bureau),db:Session=Depends(get_db)):
    rows=export_rows(db,user,f,kind,selected);out=io.StringIO();writer=csv.writer(out)
    writer.writerow(['对象','层级','学校','年级','预警级别','预警主题','建档学生数','方案状态','责任人','截止日期','最新人工评估'])
    for r in rows: writer.writerow([safe_cell(v) for v in [r['name'],KIND_LABELS[kind],r['school'],r['grade'],r['risk'],'、'.join(r['topics']),r['count'],r['status'],r['owner'],r['dueDate'],r['outcome']]])
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='intervention.export.csv'));db.commit()
    return Response('\ufeff'+out.getvalue(),media_type='text/csv; charset=utf-8',headers={'Content-Disposition':'attachment; filename="intervention.csv"'})


@router.get('/export.html')
def export_html(kind:Kind='class',f:dict=Depends(filters),user:User=Depends(bureau),db:Session=Depends(get_db)):
    rows=export_rows(db,user,f,kind,'');s=summary(rows);esc=lambda v:html.escape('—' if v is None else str(v))
    criteria=[]
    for key,label in [('risk','预警级别'),('schoolId','学校'),('grade','年级'),('classId','班级'),('topic','预警主题'),('status','状态'),('q','搜索')]:
        value=f.get(key)
        if not value: continue
        if key=='schoolId': value=db.get(School,value).name
        if key=='classId': value=db.get(ClassRoom,value).name
        criteria.append(f'{label}：{value}')
    filter_label='；'.join(criteria) or '全部对象'
    rate='—' if s['effectRate'] is None else str(s['effectRate'])+'%'
    table=''.join('<tr>'+''.join(f'<td>{esc(v)}</td>' for v in [r['name'],r['school'],r['risk'],r['count'],r['status'],r['owner'],r['outcome']])+'</tr>' for r in rows)
    document=f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>区域干预反馈报告</title><style>body{{font:15px/1.8 system-ui;max-width:1100px;margin:40px auto;color:#203454}}table{{width:100%;border-collapse:collapse}}td,th{{padding:8px;border:1px solid #dce6f4}}th{{background:#edf5ff}}</style><h1>区域干预反馈报告</h1><p>{esc(db.get(Region,user.region_id).name)} · {esc(datetime.now(timezone.utc).isoformat())} · 对象层级：{esc(KIND_LABELS[kind])}</p><p>筛选：{esc(filter_label)}</p><p>建档学生{s['students']}人；涉及班级{s['classes']}个；已制定方案{s['plans']}项；跟踪中{s['tracking']}项；人工评估有效率{esc(rate)}（{s['effective']}/{s['evaluated']}）。</p><table><thead><tr><th>对象</th><th>学校</th><th>风险标签</th><th>人数</th><th>状态</th><th>责任人</th><th>人工评估</th></tr></thead><tbody>{table}</tbody></table><p>{esc(METHOD)}</p><p>本报告为当前数据快照，不是正式签发文件；人工评估有效率不代表因果效果。</p></html>'''
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='intervention.export.html'));db.commit()
    return Response(document,media_type='text/html; charset=utf-8',headers={'Content-Disposition':'attachment; filename="intervention-report.html"','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"})
