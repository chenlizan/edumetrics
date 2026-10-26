"""Read-only bureau overview grounded in current roster and comparable monitoring records."""
import csv
import html
import io
import math
from collections import defaultdict
from datetime import datetime
from statistics import mean
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import exists, func, literal, select, union_all
from sqlalchemy.orm import Session

from .analysis import themes_for
from .db import get_db
from .exports import safe_cell
from .models import AnalysisReport, Assessment, AuditLog, CaseEvent, ClassRoom, CollectionTask, DynamicAssessment, InterventionCase, InterventionGroup, InterventionGroupEvent, Region, School, Student, User, Wave, WaveEvent, utcnow
from .security import new_id
from .student_archives import ATTENTION, bureau, options as archive_options, wave_for, wave_info

router=APIRouter(prefix='/api/v1/bureau-dashboard',tags=['bureau-dashboard'])
MIN_SAMPLE=5
METHOD='当前名册口径：监测完成率为有有效记录人数／筛选学生数，不是波次冻结目标进度。均分按有效学生等权，少于5人隐藏；0分有效，缺测不补零。趋势仅同模式同指标版本，变化使用同学生配对。风险来自当前名册，非自动预测；不提供历史风险同比。'

class Filters(BaseModel):
    model_config=ConfigDict(extra='forbid')
    waveId:str=Field(default='',max_length=36)
    schoolId:str=Field(default='',max_length=36)
    stage:str=Field(default='',max_length=30)
    grade:str=Field(default='',max_length=30)
    theme:str=Field(default='overall',max_length=100)
    q:str=Field(default='',max_length=100)

def filters(waveId:str=Query('',max_length=36),schoolId:str=Query('',max_length=36),stage:str=Query('',max_length=30),grade:str=Query('',max_length=30),theme:str=Query('overall',max_length=100),q:str=Query('',max_length=100)):
    return Filters(waveId=waveId,schoolId=schoolId,stage=stage,grade=grade,theme=theme,q=q.strip())

def finite(v):
    return float(v) if isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and 0<=v<=100 else None

def school_query(user,f):
    q=select(School).where(School.region_id==user.region_id)
    if f.schoolId:q=q.where(School.id==f.schoolId)
    if f.q:q=q.where(School.name.contains(f.q,autoescape=True))
    if f.stage or f.grade:
        classes=select(ClassRoom.id).where(ClassRoom.school_id==School.id)
        if f.stage:classes=classes.where(ClassRoom.stage==f.stage)
        if f.grade:classes=classes.where(ClassRoom.grade==f.grade)
        q=q.where(exists(classes))
    return q

def roster_query(user,f):
    q=select(Student.id,Student.school_id,Student.class_id,Student.risk,ClassRoom.name.label('class_name'),ClassRoom.stage,ClassRoom.grade,School.name.label('school_name')).join(School,School.id==Student.school_id).join(ClassRoom,ClassRoom.id==Student.class_id).where(School.region_id==user.region_id,ClassRoom.school_id==Student.school_id,School.id.in_(school_query(user,f).with_only_columns(School.id)))
    if f.stage:q=q.where(ClassRoom.stage==f.stage)
    if f.grade:q=q.where(ClassRoom.grade==f.grade)
    return q

def resolve(db,user,f):
    if f.schoolId and not db.scalar(select(School.id).where(School.id==f.schoolId,School.region_id==user.region_id)):raise HTTPException(404,'学校不存在或无权访问')
    wave=wave_for(db,user,f.waveId)
    if not wave:wave=db.scalar(select(Wave).where(Wave.region_id==user.region_id,Wave.status.in_(['已发布','已关闭'])).order_by(Wave.starts_at.desc(),Wave.id.desc()).limit(1))
    themes=themes_for(db,wave)
    if f.theme!='overall' and f.theme not in {t['id'] for t in themes}:raise HTTPException(422,'该波次不支持所选主题，请重新选择')
    return wave,themes

def result_maps(db,user,waves,f,themes,student_ids=None):
    ids=student_ids if student_ids is not None else roster_query(user,f).with_only_columns(Student.id);out={}
    for wave in waves:
        values={};complete=set()
        if wave.assessment_mode=='indicators':
            rows=db.scalars(select(DynamicAssessment).where(DynamicAssessment.wave_id==wave.id,DynamicAssessment.student_id.in_(ids),DynamicAssessment.valid.is_(True),DynamicAssessment.indicator_version_id==wave.indicator_version_id))
            for r in rows:
                complete.add(r.student_id);ts={t.get('id'):finite(t.get('score')) for t in r.calculated.get('themes',[])}
                values[r.student_id]={'overall':finite(r.calculated.get('score')),**{t['id']:ts.get(t['id']) for t in themes}}
        else:
            rows=db.scalars(select(Assessment).where(Assessment.wave_id==wave.id,Assessment.student_id.in_(ids)))
            for r in rows:
                dimensions=r.dimensions if isinstance(r.dimensions,list) else [];subjects=r.subjects if isinstance(r.subjects,list) else []
                if any(finite(v) is not None for v in [r.score]+dimensions+subjects):complete.add(r.student_id)
                values[r.student_id]={'overall':finite(r.score),**{t['id']:finite(dimensions[i]) if i<len(dimensions) else None for i,t in enumerate(themes)}}
        out[wave.id]=(values,complete)
    return out

def stat(rows,values,theme,previous=None):
    valid=[values.get(r.id,{}).get(theme) for r in rows];valid=[v for v in valid if v is not None]
    paired=[values[r.id][theme]-previous[r.id][theme] for r in rows if values.get(r.id,{}).get(theme) is not None and previous is not None and previous.get(r.id,{}).get(theme) is not None]
    count=len(valid);ok=count>=MIN_SAMPLE
    return dict(students=len(rows),count=count,missing=len(rows)-count,average=round(mean(valid),2) if ok else None,pairs=len(paired),delta=round(mean(paired),2) if len(paired)>=MIN_SAMPLE else None,
                attention=sum(r.risk in ATTENTION for r in rows),attentionRate=round(sum(r.risk in ATTENTION for r in rows)/len(rows)*100,1) if rows else None,
                distribution=[sum(v<60 for v in valid),sum(60<=v<75 for v in valid),sum(75<=v<85 for v in valid),sum(v>=85 for v in valid)] if ok else None)

def grade_key(g):
    ranks={v:i for i,v in enumerate(['一年级','二年级','三年级','四年级','五年级','六年级','七年级','初一','八年级','初二','九年级','初三','高一','十年级','高二','十一年级','高三','十二年级'])}
    return ({'小学':0,'初中':1,'高中':2}.get(g[0],3),ranks.get(g[1],99),g[1])

def aggregate(db,user,f):
    wave,themes=resolve(db,user,f);baseline=f.model_copy(update={'schoolId':'','q':''})
    region_rows=db.execute(roster_query(user,baseline)).all();rows=db.execute(roster_query(user,f)).all()
    history=list(db.scalars(select(Wave).where(Wave.region_id==user.region_id,Wave.status.in_(['已发布','已关闭']),Wave.assessment_mode==wave.assessment_mode,Wave.indicator_version_id==wave.indicator_version_id,Wave.starts_at<wave.starts_at).order_by(Wave.starts_at.desc(),Wave.id.desc()).limit(3))) if wave else []
    previous_wave=history[0] if history else None;waves=[*reversed(history),wave] if wave else []
    values=result_maps(db,user,waves,baseline,themes);current,completed=values.get(wave.id,({},set())) if wave else ({},set());previous=values.get(previous_wave.id,({},set()))[0] if previous_wave else {}
    by_school=defaultdict(list);by_class=defaultdict(list);by_grade=defaultdict(list)
    for r in rows:by_school[r.school_id].append(r);by_class[r.class_id].append(r);by_grade[(r.stage,r.grade)].append(r)
    schools=[dict(id=s.id,name=s.name,stages=sorted({r.stage for r in by_school[s.id]}),**stat(by_school[s.id],current,f.theme,previous)) for s in db.scalars(school_query(user,f).order_by(School.name,School.id))]
    schools.sort(key=lambda s:(s['average'] is None,-(s['average'] or 0),s['name'],s['id']))
    schools_by_stage={}
    for stage in {r.stage for r in rows}:
        grouped=[dict(id=s['id'],name=s['name'],stages=[stage],**stat([r for r in by_school[s['id']] if r.stage==stage],current,f.theme,previous)) for s in schools if stage in s['stages']]
        grouped.sort(key=lambda s:(s['average'] is None,-(s['average'] or 0),s['name'],s['id']))
        schools_by_stage[stage]=grouped
    risk_school=[dict(id=s['id'],name=s['name'],schoolId=s['id'],school=s['name'],students=s['students'],count=s['attention'],rate=s['attentionRate'],kind='school') for s in schools if s['attention']]
    risk_class=[]
    for cid,members in by_class.items():
        n=sum(r.risk in ATTENTION for r in members)
        if n:r=members[0];risk_class.append(dict(id=cid,name=r.class_name,schoolId=r.school_id,school=r.school_name,students=len(members),count=n,rate=round(n/len(members)*100,1),kind='class'))
    summary=stat(rows,current,f.theme,previous);summary.update(schools=len(schools),completed=sum(r.id in completed for r in rows),completionRate=round(sum(r.id in completed for r in rows)/len(rows)*100,1) if wave and rows else None)
    radar=[dict(**t,current=stat(rows,current,t['id']),region=stat(region_rows,current,t['id']),previous=stat(rows,previous,t['id'])) for t in themes]
    trend=[dict(wave=wave_info(w),values=[dict(**t,**stat(rows,values[w.id][0],t['id'])) for t in ([{'id':'overall','name':'综合指数'}] if f.theme=='overall' and not themes else themes) if f.theme=='overall' or t['id']==f.theme]) for w in waves]
    heat=[dict(id=stage+'|'+grade,stage=stage,grade=grade or '未登记',values=[dict(**t,**stat(members,current,t['id'])) for t in themes]) for (stage,grade),members in sorted(by_grade.items(),key=lambda item:grade_key(item[0]))]
    return dict(region=db.get(Region,user.region_id).name,asOf=utcnow().isoformat()+'Z',filters={**f.model_dump(),'waveId':wave.id if wave else ''},wave=wave_info(wave),previousWave=wave_info(previous_wave),themes=themes,themeName=next((t['name'] for t in themes if t['id']==f.theme),'综合指数'),minSample=MIN_SAMPLE,method=METHOD,summary=summary,schools=schools,schoolsByStage=schools_by_stage,trend=trend,radar=radar,heat=heat,risks={'school':risk_school,'class':risk_class},geography=dict(available=False,reason='尚未接入行政片区边界与学校片区归属，暂不展示地理分布。'))

@router.get('/options')
def options(user:User=Depends(bureau),db:Session=Depends(get_db)):
    data=archive_options(user,db);wave,_=resolve(db,user,Filters());data['defaultWaveId']=wave.id if wave else ''
    data['themes']={w.id:[{'id':'overall','name':'综合指数'}]+themes_for(db,w) for w in db.scalars(select(Wave).where(Wave.region_id==user.region_id,Wave.status.in_(['已发布','已关闭'])))}
    return data

@router.get('')
def overview(f:Filters=Depends(filters),user:User=Depends(bureau),db:Session=Depends(get_db)):
    return aggregate(db,user,f)

# Feed selects metadata only: sorting full JSON report snapshots exceeds MySQL sort buffers.
def feed_query(user):
    def fields(kind,ident,title,created,status,category):return [literal(kind).label('kind'),ident.label('id'),title.label('title'),created.label('created'),status.label('status'),literal(category).label('category')]
    collection=select(*fields('collection',CollectionTask.id,CollectionTask.name,CollectionTask.published_at,CollectionTask.status,'数据采集')).where(CollectionTask.region_id==user.region_id,CollectionTask.status!='草稿',CollectionTask.published_at.is_not(None))
    reports=select(*fields('report',AnalysisReport.id,AnalysisReport.title,AnalysisReport.created_at,literal('已生成'),'评价报告')).where(AnalysisReport.region_id==user.region_id,~func.coalesce(AnalysisReport.snapshot['scopeKind'].as_string(),'').startswith('school-'))
    cases=select(*fields('case',CaseEvent.id,CaseEvent.action,CaseEvent.created_at,literal('已记录'),'预警干预')).join(InterventionCase,InterventionCase.id==CaseEvent.case_id).join(Student,Student.id==InterventionCase.student_id).join(School,School.id==Student.school_id).where(School.region_id==user.region_id)
    groups=select(*fields('group',InterventionGroupEvent.id,InterventionGroupEvent.action,InterventionGroupEvent.created_at,literal('已记录'),'预警干预')).join(InterventionGroup,InterventionGroup.id==InterventionGroupEvent.group_id).where(InterventionGroup.region_id==user.region_id)
    waves=select(*fields('wave',WaveEvent.id,WaveEvent.action,WaveEvent.created_at,literal('已记录'),'系统动态')).join(Wave,Wave.id==WaveEvent.wave_id).where(Wave.region_id==user.region_id)
    return union_all(collection,reports,cases,groups,waves).subquery()

def feed_data(db,user,category='',page=1,size=4):
    source=feed_query(user);counts=dict(db.execute(select(source.c.category,func.count()).group_by(source.c.category)).all());q=select(source)
    if category:q=q.where(source.c.category==category)
    total=counts.get(category,0) if category else sum(counts.values())
    rows=db.execute(q.order_by(source.c.created.desc(),source.c.kind,source.c.id).offset((page-1)*size).limit(size))
    return dict(items=[dict(kind=r.kind,id=r.id,title=r.title,createdAt=r.created.isoformat()+'Z',status=r.status,category=r.category) for r in rows],total=total,page=page,size=size,counts=counts)

@router.get('/activity')
def activity(category:Literal['','数据采集','评价报告','预警干预','系统动态']='',page:int=Query(1,ge=1),size:int=Query(4,ge=1,le=50),user:User=Depends(bureau),db:Session=Depends(get_db)):
    return feed_data(db,user,category,page,size)

@router.get('/activity/{kind}/{ident}')
def activity_detail(kind:Literal['collection','report','case','group','wave'],ident:str,user:User=Depends(bureau),db:Session=Depends(get_db)):
    source=feed_query(user);meta=db.execute(select(source).where(source.c.kind==kind,source.c.id==ident)).first()
    if not meta:raise HTTPException(404,'动态不存在或无权访问')
    body='';target='';page='';link='';download=''
    if kind=='collection':
        r=db.get(CollectionTask,ident);body=r.note or '暂无任务说明';target=r.id;page='collection';link=f'#bureau/collection?record={r.id}'
    elif kind=='report':
        r=db.get(AnalysisReport,ident);body='\n'.join(r.snapshot.get('findings',[])) or '已保存区域分析报告快照';target=r.id;page='analysis';link='#bureau/analysis';download=f'/analysis/reports/{r.id}/export.html'
    elif kind=='case':
        r=db.get(CaseEvent,ident);body=r.note;target=r.case_id;page='intervention';link='#bureau/intervention'
    elif kind=='group':
        r=db.get(InterventionGroupEvent,ident);body=r.note;target=r.group_id;page='intervention';link='#bureau/intervention'
    else:
        r=db.get(WaveEvent,ident);w=db.get(Wave,r.wave_id);body=f'{w.name}：{r.action}（波次版本v{r.version}）';target=w.id;page='waves';link='#bureau/waves'
    return dict(id=ident,kind=kind,title=meta.title,createdAt=meta.created.isoformat()+'Z',status=meta.status,category=meta.category,body=body,targetId=target,page=page,href=link,download=download)

def reminder_data(db,user):
    today=datetime.now(ZoneInfo('Asia/Shanghai')).date();items=[]
    for r in db.scalars(select(CollectionTask).where(CollectionTask.region_id==user.region_id,CollectionTask.status=='已发布',CollectionTask.ends_at<today)):
        items.append(dict(id=r.id,kind='collection',title=r.name,deadline=r.ends_at.isoformat(),body='采集任务已超过截止日期，当前状态仍为已发布。',href=f'#bureau/collection?record={r.id}'))
    for r in db.scalars(select(Wave).where(Wave.region_id==user.region_id,Wave.status=='已发布',Wave.ends_at<today)):
        items.append(dict(id=r.id,kind='wave',title=r.name,deadline=r.ends_at.isoformat(),body='监测波次已超过截止日期，仍处于已发布状态。',href='#bureau/waves'))
    cases=db.execute(select(InterventionCase,Student.name).join(Student,Student.id==InterventionCase.student_id).join(School,School.id==Student.school_id).where(School.region_id==user.region_id,InterventionCase.status!='已结案'))
    for r,name in cases:
        try:due=datetime.strptime(r.due_date,'%Y-%m-%d').date()
        except (ValueError,TypeError):continue
        if due<today:items.append(dict(id=r.id,kind='case',title=f'{name} · {r.kind}',deadline=r.due_date,body=f'支持计划截止日期已过，当前状态：{r.status}。',href='#bureau/intervention'))
    schools={r.id:r.name for r in db.scalars(select(School).where(School.region_id==user.region_id))}
    classes={r.id:r.name for r in db.scalars(select(ClassRoom).where(ClassRoom.school_id.in_(schools)))}
    for r in db.scalars(select(InterventionGroup).where(InterventionGroup.region_id==user.region_id,InterventionGroup.status!='已结案')):
        try:due=datetime.strptime(r.due_date,'%Y-%m-%d').date()
        except (ValueError,TypeError):continue
        names=schools if r.kind=='school' else classes
        if due<today and r.target_id in names:items.append(dict(id=r.id,kind='group',title=names[r.target_id]+' · 支持计划',deadline=r.due_date,body=f'支持计划截止日期已过，当前状态：{r.status}。',href='#bureau/intervention'))
    items.sort(key=lambda r:(r['deadline'],r['kind'],r['id']));return items

@router.get('/reminders')
def reminders(page:int=Query(1,ge=1),size:int=Query(4,ge=1,le=50),user:User=Depends(bureau),db:Session=Depends(get_db)):
    items=reminder_data(db,user);return dict(items=items[(page-1)*size:page*size],total=len(items),page=page,size=size,asOf=utcnow().isoformat()+'Z',announcementAvailable=False)

@router.get('/reminders/{kind}/{ident}')
def reminder_detail(kind:str,ident:str,user:User=Depends(bureau),db:Session=Depends(get_db)):
    item=next((r for r in reminder_data(db,user) if r['kind']==kind and r['id']==ident),None)
    if not item:raise HTTPException(404,'提醒已解除、不存在或无权访问')
    return item

@router.get('/export.csv')
def export_csv(f:Filters=Depends(filters),user:User=Depends(bureau),db:Session=Depends(get_db)):
    data=aggregate(db,user,f)
    if len(data['schools'])>10000:raise HTTPException(413,'超过10000所学校，请缩小范围')
    out=io.StringIO();writer=csv.writer(out);writer.writerow(['学校','波次','主题','当前名册','有效数','缺测数','均分','配对数','配对变化','关注数','关注比例'])
    for r in data['schools']:writer.writerow([safe_cell(v) for v in [r['name'],(data['wave'] or {}).get('name'),data['themeName'],r['students'],r['count'],r['missing'],r['average'],r['pairs'],r['delta'],r['attention'],r['attentionRate']]])
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='dashboard.export.csv'));db.commit();return Response('\ufeff'+out.getvalue(),media_type='text/csv; charset=utf-8',headers={'Content-Disposition':'attachment; filename="bureau-dashboard.csv"'})

@router.get('/export.html')
def export_html(f:Filters=Depends(filters),user:User=Depends(bureau),db:Session=Depends(get_db)):
    data=aggregate(db,user,f)
    if len(data['schools'])>10000:raise HTTPException(413,'超过10000所学校，请缩小范围')
    esc=lambda v:html.escape('—' if v is None else str(v));summary=data['summary']
    rows=''.join('<tr>'+''.join(f'<td>{esc(r[k])}</td>' for k in ['name','students','count','average','pairs','delta','attention'])+'</tr>' for r in data['schools'])
    trend=''.join(f'<li>{esc(r["wave"]["name"])}：'+ '；'.join(esc(t['name'])+' '+esc(t['average'])+f'（有效{t["count"]}）' for t in r['values'])+'</li>' for r in data['trend'])
    text=f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>区域学生发展监测报告</title><style>body{{font:14px/1.8 system-ui;max-width:1200px;margin:32px auto;color:#1c365a}}table{{width:100%;border-collapse:collapse}}th,td{{border:1px solid #dce7f4;padding:8px}}th{{background:#eef6ff}}</style><h1>区域学生发展监测报告</h1><p>{esc(data['region'])} · {esc(data['asOf'])} · {esc((data['wave'] or {}).get('name'))}</p><p>学段：{esc(f.stage or '全部')}；年级：{esc(f.grade or '全部')}；学校：{esc(data['schools'][0]['name'] if f.schoolId and data['schools'] else '全部符合筛选学校')}；学校关键词：{esc(f.q or '无')}；主题：{esc(data['themeName'])}</p><p>当前名册{summary['students']}人，学校{summary['schools']}所，监测完成{summary['completed']}人／{esc(summary['completionRate'])}%，主题有效{summary['count']}人，均分{esc(summary['average'])}，关注{summary['attention']}人。</p><p>{esc(METHOD)}</p><h2>同口径监测趋势</h2><ul>{trend}</ul><h2>学校明细</h2><table><thead><tr><th>学校</th><th>名册</th><th>有效数</th><th>均分</th><th>配对数</th><th>变化(分)</th><th>关注数</th></tr></thead><tbody>{rows}</tbody></table><p>片区地理数据、全市基准及正式公告未接入。本文件是当前筛选的即时报告，不是正式签发文件。</p></html>'''
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='dashboard.export.html'));db.commit();return Response(text,media_type='text/html; charset=utf-8',headers={'Content-Disposition':'attachment; filename="bureau-dashboard.html"','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"})
