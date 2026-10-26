"""Regional governance: scoped snapshots, explicit rules, verified issue resolution and atomic trim repair."""
import csv
import hashlib
import html
import io
from datetime import timedelta
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from .db import get_db
from .exports import safe_cell
from .governance_catalogue import BY_FIELD, DOMAINS, MODELS, TYPES, detect, load_records, mappings, metadata, rules, value
from .models import AuditLog, GovernanceEvent, GovernanceIssue, GovernanceRepair, GovernanceRule, GovernanceRun, Region, User, Wave, utcnow
from .security import new_id
from .student_archives import bureau

router=APIRouter(prefix='/api/v1/governance',tags=['governance'])
Domain=Literal['','student','organization','assessment']
METHOD='检查已入库的当前名册与所选波次结果；合法null不补零，0分有效。四类问题可能涉及同一记录，比例不相加。检查快照不可变，处理状态反映当前进度。ID解析只针对本系统登记标识，不代表外部系统已接通。'

def iso(v):return v.isoformat()+'Z'


def filters(domain:Domain='',waveId:str='',issueType:Literal['','缺失值','重复ID','异常值','逻辑冲突']='',status:Literal['','待处理','处理中','已解决']='',severity:Literal['','高','中','低']='',q:str=Query('',max_length=100)):
    return dict(domain=domain,waveId=waveId,issueType=issueType,status=status,severity=severity,q=q.strip())


def scope(db,user,f):
    if f.get('waveId'):
        wave=db.scalar(select(Wave).where(Wave.id==f['waveId'],Wave.region_id==user.region_id))
        if not wave:raise HTTPException(404,'波次不存在或无权访问')


def lock_region(db,user,expected=None):
    region=db.scalar(select(Region).where(Region.id==user.region_id).with_for_update().execution_options(populate_existing=True))
    if expected is not None and expected!=region.governance_revision:raise HTTPException(409,'治理版本已变化，请刷新后重新操作')
    return region


def event(db,user,region,action,target='',note='',changes=None):
    region.governance_revision+=1
    row=GovernanceEvent(id=new_id(),region_id=user.region_id,actor_id=user.id,revision=region.governance_revision,action=action,target_id=target,note=note,changes=changes or {})
    db.add(row);db.add(AuditLog(id=new_id(),actor_id=user.id,action='governance.'+action,target_id=target))
    return row


def issue_query(user,f):
    q=select(GovernanceIssue).where(GovernanceIssue.region_id==user.region_id)
    if f.get('domain'):q=q.where(GovernanceIssue.domain==f['domain'])
    if f.get('waveId'):q=q.where((GovernanceIssue.wave_id=='')|(GovernanceIssue.wave_id==f['waveId']))
    for key,attr in [('issueType','issue_type'),('status','status'),('severity','severity')]:
        if f.get(key):q=q.where(getattr(GovernanceIssue,attr)==f[key])
    if f.get('q'):
        term=f['q'];q=q.where(GovernanceIssue.label.contains(term,autoescape=True)|GovernanceIssue.description.contains(term,autoescape=True)|GovernanceIssue.field_key.contains(term,autoescape=True))
    return q


def issue_row(r):
    return dict(id=r.id,ruleId=r.rule_id,entity=r.entity,entityId=r.entity_id,domain=r.domain,waveId=r.wave_id,fieldKey=r.field_key,type=r.issue_type,severity=r.severity,label=r.label,description=r.description,observed=r.observed,status=r.status,version=r.version,firstSeen=iso(r.first_seen),lastSeen=iso(r.last_seen),repairable=r.rule_id.endswith(':trim') and BY_FIELD[r.field_key]['repairable'])


def issues_data(db,user,f,page=1,size=8):
    q=issue_query(user,f);total=db.scalar(select(func.count()).select_from(q.subquery()))
    rows=db.scalars(q.order_by(GovernanceIssue.last_seen.desc(),GovernanceIssue.id).offset((page-1)*size).limit(size))
    return dict(items=[issue_row(r) for r in rows],total=total,page=page,size=size)


def event_row(row,actor,detail=False):
    result=dict(id=row.id,revision=row.revision,action=row.action,targetId=row.target_id,note=row.note,actor=actor,createdAt=iso(row.created_at))
    if detail:result['changes']=row.changes
    return result


def events_data(db,user,page=1,size=4,target_id=''):
    q=select(GovernanceEvent).where(GovernanceEvent.region_id==user.region_id)
    if target_id:q=q.where(GovernanceEvent.target_id==target_id)
    total=db.scalar(select(func.count()).select_from(q.subquery()))
    # Do not sort JSON changes; fetch compact metadata first.
    rows=db.execute(q.with_only_columns(GovernanceEvent.id,GovernanceEvent.revision,GovernanceEvent.action,GovernanceEvent.target_id,GovernanceEvent.note,GovernanceEvent.created_at,User.name).join(User,User.id==GovernanceEvent.actor_id).order_by(GovernanceEvent.revision.desc(),GovernanceEvent.id).offset((page-1)*size).limit(size))
    return dict(items=[event_row(r,r.name) for r in rows],total=total,page=page,size=size)


@router.get('/options')
def options(user:User=Depends(bureau),db:Session=Depends(get_db)):
    waves=db.scalars(select(Wave).where(Wave.region_id==user.region_id).order_by(Wave.starts_at.desc(),Wave.id))
    return dict(domains=[dict(id=k,name=v) for k,v in DOMAINS.items()],waves=[dict(id=w.id,name=w.name,mode=w.assessment_mode) for w in waves],types=TYPES,statuses=['待处理','处理中','已解决'])


@router.get('/metadata')
def get_metadata(f:dict=Depends(filters),user:User=Depends(bureau),db:Session=Depends(get_db)):
    scope(db,user,f);return dict(items=metadata(db,user,f['domain'],f['waveId']))


@router.get('/rules')
def get_rules(domain:Domain='',user:User=Depends(bureau),db:Session=Depends(get_db)):
    return dict(items=rules(db,user,domain),revision=db.get(Region,user.region_id).governance_revision)


@router.get('/issues')
def list_issues(f:dict=Depends(filters),page:int=Query(1,ge=1),size:int=Query(8,ge=1,le=100),user:User=Depends(bureau),db:Session=Depends(get_db)):
    scope(db,user,f);return issues_data(db,user,f,page,size)


@router.get('/events')
def list_events(page:int=Query(1,ge=1),size:int=Query(10,ge=1,le=100),user:User=Depends(bureau),db:Session=Depends(get_db)):
    return events_data(db,user,page,size)


@router.get('/events/{ident}')
def get_event(ident:str,user:User=Depends(bureau),db:Session=Depends(get_db)):
    r=db.scalar(select(GovernanceEvent).where(GovernanceEvent.id==ident,GovernanceEvent.region_id==user.region_id))
    if not r:raise HTTPException(404,'治理事件不存在或无权访问')
    return event_row(r,db.get(User,r.actor_id).name,True)


@router.get('/mappings')
def list_mappings(kind:Literal['student','school','wave']='student',f:dict=Depends(filters),page:int=Query(1,ge=1),size:int=Query(10,ge=1,le=100),user:User=Depends(bureau),db:Session=Depends(get_db)):
    scope(db,user,f);records,ctx=load_records(db,user,f['domain'],f['waveId']);data=mappings(records,ctx)[kind]
    items=[r for r in data['items'] if not f['q'] or f['q'].lower() in (r['name']+r['key']).lower()]
    return dict(items=items[(page-1)*size:page*size],total=len(items),page=page,size=size,summary={k:v for k,v in data.items() if k!='items'})


def overview_data(db,user,f,page=1):
    scope(db,user,f);meta=metadata(db,user,f['domain'],f['waveId']);rs=rules(db,user,f['domain']);records,ctx=load_records(db,user,f['domain'],f['waveId'])
    mapping=mappings(records,ctx);mapping=[dict(kind=k,**{a:b for a,b in v.items() if a!='items'}) for k,v in mapping.items()]
    run_ids=list(db.scalars(select(GovernanceRun.id).where(GovernanceRun.region_id==user.region_id,GovernanceRun.domain==f['domain'],GovernanceRun.wave_id==f['waveId']).order_by(GovernanceRun.revision.desc()).limit(4)))
    run_map={r.id:r for r in db.scalars(select(GovernanceRun).where(GovernanceRun.id.in_(run_ids)))}
    runs=[dict(id=r.id,revision=r.revision,createdAt=iso(r.created_at),snapshot=r.snapshot) for r in [run_map[i] for i in run_ids]]
    issues=issues_data(db,user,f,page);denom=sum(m['total'] for m in mapping);mapped=sum(m['mapped'] for m in mapping)
    return dict(metadata=meta,rules=rs,issues=issues,mappings=mapping,events=events_data(db,user),runs=runs,revision=db.get(Region,user.region_id).governance_revision,asOf=iso(utcnow()),method=METHOD,
                summary=dict(metadata=len(meta),rules=sum(r['enabled'] for r in rs),issues=issues['total'],mappingTotal=denom,mapped=mapped,mappingRate=round(mapped/denom*100,1) if denom else None))


@router.get('/overview')
def overview(f:dict=Depends(filters),page:int=Query(1,ge=1),user:User=Depends(bureau),db:Session=Depends(get_db)):
    return overview_data(db,user,f,page)


class Input(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)


class ScanInput(Input):
    expectedRevision:int=Field(ge=0)
    domain:Domain=''
    waveId:str=Field(default='',max_length=36)


@router.post('/scans',status_code=201)
def scan(body:ScanInput,user:User=Depends(bureau),db:Session=Depends(get_db)):
    f=body.model_dump();scope(db,user,f);region=lock_region(db,user,body.expectedRevision)
    records,ctx=load_records(db,user,body.domain,body.waveId);rs=rules(db,user,body.domain);active=[r for r in rs if r['enabled']]
    found=detect(records,ctx,active);now=utcnow();existing={r.fingerprint:r for r in db.scalars(issue_query(user,f))};seen=set();opened=0;resolved=0
    type_records={t:set() for t in TYPES};type_issues={t:0 for t in TYPES}
    for item in found:
        r=item['record'];rule=item['rule'];fingerprint=hashlib.sha256(f'{rule["id"]}:{r["entity"]}:{r["id"]}'.encode()).hexdigest();seen.add(fingerprint)
        issue=existing.get(fingerprint)
        if issue is None:
            issue=GovernanceIssue(id=new_id(),region_id=user.region_id,fingerprint=fingerprint,rule_id=rule['id'],entity=r['entity'],entity_id=r['id'],domain=r['domain'],wave_id=r['waveId'],field_key=rule['fieldKey'],issue_type=item['type'],severity=rule['severity'],label=r['label'],description=item['description'],observed=item['observed'],status='待处理',version=1,first_seen=now,last_seen=now);db.add(issue);opened+=1
        else:
            if issue.status=='已解决':issue.status='待处理';opened+=1
            issue.version+=1;issue.last_seen=now;issue.observed=item['observed'];issue.label=r['label'];issue.description=item['description']
        type_records[item['type']].add((r['entity'],r['id']));type_issues[item['type']]+=1
    enabled={r['id'] for r in active}
    for fingerprint,issue in existing.items():
        if fingerprint not in seen and issue.rule_id in enabled and issue.status!='已解决':issue.status='已解决';issue.version+=1;issue.last_seen=now;resolved+=1
    run_id=new_id();e=event(db,user,region,'检查数据',run_id,f"检查{len(records)}条记录，发现{len(found)}个问题项，新建或重开{opened}项，核验解决{resolved}项",dict(domain=body.domain,waveId=body.waveId,opened=opened,resolved=resolved))
    snapshot=dict(records=len(records),ruleCount=len(active),types=[dict(type=t,records=len(type_records[t]),issues=type_issues[t],rate=round(len(type_records[t])/len(records)*100,2) if records else None) for t in TYPES],issueCount=len(found),ruleVersions=[dict(id=r['id'],version=r['version'],name=r['name']) for r in active],method=METHOD,domain=body.domain,waveId=body.waveId)
    run=GovernanceRun(id=run_id,region_id=user.region_id,actor_id=user.id,domain=body.domain,wave_id=body.waveId,revision=e.revision,snapshot=snapshot);db.add(run);db.commit()
    return dict(id=run.id,revision=e.revision,snapshot=snapshot,createdAt=iso(run.created_at))


class RuleInput(Input):
    expectedRevision:int=Field(ge=0)
    name:str=Field(min_length=1,max_length=120)
    fieldKey:str=Field(max_length=80)
    checkType:Literal['required','range']
    severity:Literal['高','中','低']='中'
    minimum:float|None=None
    maximum:float|None=None


@router.post('/rules',status_code=201)
def create_rule(body:RuleInput,user:User=Depends(bureau),db:Session=Depends(get_db)):
    region=lock_region(db,user,body.expectedRevision);f=BY_FIELD.get(body.fieldKey)
    if not f or not f['custom']:raise HTTPException(422,'该字段不支持自定义检查')
    if not body.name.strip():raise HTTPException(422,'请填写规则名称')
    if any(r['name'].casefold()==body.name.strip().casefold() for r in rules(db,user)):raise HTTPException(409,'规则名称已存在')
    config={}
    if body.checkType=='range':
        if f['type']!='数值' or body.minimum is None or body.maximum is None or body.minimum>body.maximum:raise HTTPException(422,'数值规则必须提供合法且有序的上下界')
        config=dict(min=body.minimum,max=body.maximum)
    row=GovernanceRule(id=new_id(),region_id=user.region_id,actor_id=user.id,name=body.name.strip(),field_key=body.fieldKey,check_type=body.checkType,severity=body.severity,config=config)
    db.add(row);event(db,user,region,'新建规则',row.id,row.name,dict(fieldKey=row.field_key,checkType=row.check_type,config=config,severity=row.severity));db.commit()
    return dict(id=row.id,version=row.version,revision=region.governance_revision)


class StatusInput(Input):
    expectedVersion:int=Field(ge=1)
    enabled:bool
    note:str=Field(min_length=1,max_length=2000)


@router.post('/rules/{ident}/status')
def rule_status(ident:str,body:StatusInput,user:User=Depends(bureau),db:Session=Depends(get_db)):
    region=lock_region(db,user);row=db.scalar(select(GovernanceRule).where(GovernanceRule.id==ident,GovernanceRule.region_id==user.region_id).with_for_update().execution_options(populate_existing=True))
    if not row:raise HTTPException(404,'自定义规则不存在或无权修改')
    if row.version!=body.expectedVersion:raise HTTPException(409,'规则已变化，请刷新')
    if not body.note.strip():raise HTTPException(422,'请填写变更依据')
    row.enabled=body.enabled;row.version+=1;event(db,user,region,'启用规则' if body.enabled else '停用规则',row.id,body.note.strip(),dict(name=row.name,enabled=row.enabled,version=row.version));db.commit();return dict(version=row.version,revision=region.governance_revision)


def get_issue(db,user,ident,lock=False):
    statement=select(GovernanceIssue).where(GovernanceIssue.id==ident,GovernanceIssue.region_id==user.region_id)
    r=db.scalar(statement.with_for_update().execution_options(populate_existing=True) if lock else statement)
    if not r:raise HTTPException(404,'问题不存在或无权访问')
    return r


@router.get('/issues/{ident}')
def issue_detail(ident:str,user:User=Depends(bureau),db:Session=Depends(get_db)):
    r=get_issue(db,user,ident);rule=next((v for v in rules(db,user) if v['id']==r.rule_id),None)
    return dict(issue=issue_row(r),rule=rule,field=BY_FIELD[r.field_key],events=events_data(db,user,1,100,r.id))


class ActionInput(Input):
    expectedVersion:int=Field(ge=1)
    action:Literal['开始处理','记录说明','核验解决']
    note:str=Field(min_length=1,max_length=2000)


@router.post('/issues/{ident}/actions')
def issue_action(ident:str,body:ActionInput,user:User=Depends(bureau),db:Session=Depends(get_db)):
    region=lock_region(db,user);r=get_issue(db,user,ident,lock=True)
    if r.version!=body.expectedVersion:raise HTTPException(409,'问题状态已变化，请刷新后重试')
    if not body.note.strip():raise HTTPException(422,'请填写处理依据')
    if body.action=='核验解决':
        rule=next((v for v in rules(db,user,lock=True) if v['id']==r.rule_id),None)
        if not rule or not rule['enabled']:raise HTTPException(409,'规则已停用，不能据此确认修复')
        records,ctx=load_records(db,user,r.domain,r.wave_id)
        if any(item['record']['id']==r.entity_id and item['record']['entity']==r.entity for item in detect(records,ctx,[rule])):raise HTTPException(409,'源数据问题仍存在，请先修正源数据再核验')
        r.status='已解决';r.last_seen=utcnow()
    elif r.status=='已解决':raise HTTPException(409,'已解决问题不能重新处理，请重新检查源数据')
    else:r.status='处理中'
    r.version+=1;event(db,user,region,body.action,r.id,body.note.strip(),dict(status=r.status,version=r.version));db.commit();return issue_row(r)


class RepairInput(Input):
    domain:Domain=''
    waveId:str=Field(default='',max_length=36)
    issueType:str=''
    status:str=''
    severity:str=''
    q:str=Field(default='',max_length=100)
    issueIds:list[str]=Field(default_factory=list,max_length=200)
    fields:list[str]=Field(default_factory=list,max_length=200)


@router.post('/repairs/preview',status_code=201)
def repair_preview(body:RepairInput,user:User=Depends(bureau),db:Session=Depends(get_db)):
    f=body.model_dump();scope(db,user,f);statement=issue_query(user,f)
    if body.issueIds:statement=statement.where(GovernanceIssue.id.in_(body.issueIds))
    if body.fields:statement=statement.where(GovernanceIssue.field_key.in_(body.fields))
    items=db.scalars(statement.order_by(GovernanceIssue.id).limit(201)).all()
    if len(items)>200:raise HTTPException(413,'请勾选最多200个问题后预览')
    if body.issueIds and set(body.issueIds)!={r.id for r in items}:raise HTTPException(404,'部分勾选问题已不在筛选或授权范围')
    records,_=load_records(db,user);lookup={(r['entity'],r['id']):r for r in records};changes=[];skipped=[]
    for r in items:
        record=lookup.get((r.entity,r.entity_id));field=BY_FIELD[r.field_key]
        if r.status=='已解决' or not record or not r.rule_id.endswith(':trim') or not field['repairable']:skipped.append(dict(id=r.id,label=r.label,reason='仅支持尚未解决的非关键文本首尾空格'));continue
        current=value(record,field)
        if current!=r.observed.get('value'):skipped.append(dict(id=r.id,label=r.label,reason='源值已变化，请重新检查'));continue
        if not isinstance(current,str) or current==current.strip() or field['required'] and not current.strip():skipped.append(dict(id=r.id,label=r.label,reason='不能安全清理，请人工核对'));continue
        changes.append(dict(issueId=r.id,version=r.version,entity=r.entity,entityId=r.entity_id,fieldKey=r.field_key,label=r.label,before=current,after=current.strip()))
    row=GovernanceRepair(id=new_id(),region_id=user.region_id,actor_id=user.id,revision=db.get(Region,user.region_id).governance_revision,changes=changes);db.add(row);db.commit()
    return dict(id=row.id,revision=row.revision,changes=changes,skipped=skipped,expiresAt=iso(row.created_at+timedelta(minutes=15)))


@router.post('/repairs/{ident}/commit')
def repair_commit(ident:str,user:User=Depends(bureau),db:Session=Depends(get_db)):
    region=lock_region(db,user);batch=db.scalar(select(GovernanceRepair).where(GovernanceRepair.id==ident,GovernanceRepair.region_id==user.region_id,GovernanceRepair.actor_id==user.id).with_for_update())
    if not batch:raise HTTPException(404,'修复预览不存在或无权提交')
    if batch.status=='已提交':return dict(id=batch.id,status=batch.status,count=len(batch.changes))
    if batch.created_at+timedelta(minutes=15)<utcnow():raise HTTPException(409,'预览已过期，请重新预览')
    if batch.revision!=region.governance_revision:raise HTTPException(409,'治理版本已变化，请重新预览')
    if not batch.changes:raise HTTPException(422,'没有可安全修复的项目')
    records,_=load_records(db,user);lookup={(r['entity'],r['id']):r for r in records};prepared=[]
    for change in sorted(batch.changes,key=lambda c:(c['entity'],c['entityId'],c['fieldKey'])):
        issue=get_issue(db,user,change['issueId'],lock=True);record=lookup.get((change['entity'],change['entityId']));f=BY_FIELD[change['fieldKey']]
        if not record or not f['repairable']:raise HTTPException(409,'修复对象范围已变化，请重新检查')
        model=MODELS[change['entity']];fresh=db.scalar(select(model).where(model.id==change['entityId']).with_for_update().execution_options(populate_existing=True));record={**record,'row':fresh}
        if fresh is None:raise HTTPException(409,'修复对象已删除，请重新检查')
        if change['entity']=='school':allowed=fresh.region_id==user.region_id
        else:
            school=db.scalar(select(MODELS['school']).where(MODELS['school'].id==fresh.school_id).with_for_update().execution_options(populate_existing=True))
            allowed=school is not None and school.region_id==user.region_id
        if not allowed:raise HTTPException(409,'修复对象范围已变化，请重新检查')
        if issue.version!=change['version'] or issue.status=='已解决' or value(record,f)!=change['before']:raise HTTPException(409,'源值或问题版本已变化，请重新预览；未写入任何修复')
        prepared.append((issue,fresh,f,change))
    for issue,row,f,change in prepared:
        setattr(row,f['attr'],change['after']);issue.status='已解决';issue.version+=1;issue.last_seen=utcnow()
        event(db,user,region,'清理文本',issue.id,'确认预览后清理首尾空格',change)
    batch.status='已提交';event(db,user,region,'批量修复',batch.id,f'已原子提交{len(prepared)}项文本清理',dict(count=len(prepared)));db.commit()
    return dict(id=batch.id,status=batch.status,count=len(prepared))


@router.get('/export.csv')
def export_csv(f:dict=Depends(filters),selected:str=Query('',max_length=8000),user:User=Depends(bureau),db:Session=Depends(get_db)):
    scope(db,user,f);statement=issue_query(user,f)
    if selected:statement=statement.where(GovernanceIssue.id.in_(selected.split(',')))
    rows=db.scalars(statement.order_by(GovernanceIssue.last_seen.desc(),GovernanceIssue.id).limit(10001)).all()
    if len(rows)>10000:raise HTTPException(413,'导出超过10000项，请缩小筛选')
    if selected and set(selected.split(','))!={r.id for r in rows}:raise HTTPException(404,'勾选问题已不在授权或筛选范围')
    out=io.StringIO();writer=csv.writer(out);writer.writerow(['问题类型','对象','字段','描述','严重程度','状态','最近核验时间'])
    for r in rows:writer.writerow([safe_cell(v) for v in [r.issue_type,r.label,r.field_key,r.description,r.severity,r.status,iso(r.last_seen)]])
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='governance.export.csv'));db.commit();return Response('\ufeff'+out.getvalue(),media_type='text/csv; charset=utf-8',headers={'Content-Disposition':'attachment; filename="governance-issues.csv"'})


@router.get('/export.html')
def export_html(f:dict=Depends(filters),user:User=Depends(bureau),db:Session=Depends(get_db)):
    data=overview_data(db,user,f);rows=db.scalars(issue_query(user,f).order_by(GovernanceIssue.last_seen.desc(),GovernanceIssue.id).limit(10001)).all()
    if len(rows)>10000:raise HTTPException(413,'导出超过10000项，请缩小筛选')
    esc=lambda v:html.escape(str(v) if v is not None else '—')
    summary=data['summary'];wave=db.get(Wave,f['waveId']).name if f['waveId'] else '全部波次';selected='；'.join(f'{label}：{f[key]}' for key,label in [('issueType','问题类型'),('status','状态'),('severity','严重程度'),('q','搜索')] if f.get(key)) or '全部问题'
    table=''.join('<tr>'+''.join(f'<td>{esc(v)}</td>' for v in [r.issue_type,r.label,r.field_key,r.description,r.severity,r.status])+'</tr>' for r in rows)
    latest=data['runs'][0] if data['runs'] else None
    text=f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>区域数据治理报告</title><style>body{{font:14px/1.8 system-ui;max-width:1200px;margin:35px auto;color:#203654}}table{{border-collapse:collapse;width:100%}}td,th{{border:1px solid #dce7f4;padding:7px}}th{{background:#eef6ff}}</style><h1>区域数据治理报告</h1><p>{esc(db.get(Region,user.region_id).name)} · 治理版本v{data['revision']} · {esc(data['asOf'])}</p><p>{esc(DOMAINS.get(f['domain'],'全部数据域'))} · {esc(wave)} · {esc(selected)}</p><p>元数据{summary['metadata']}项，启用规则{summary['rules']}条，当前筛选问题{summary['issues']}项。</p><p>最近同范围检查：{esc(latest['createdAt'] if latest else None)}；受检记录：{esc(latest['snapshot']['records'] if latest else None)}；当时问题项：{esc(latest['snapshot']['issueCount'] if latest else None)}。</p><p>{esc(METHOD)}</p><table><thead><tr><th>类型</th><th>对象</th><th>字段</th><th>问题说明</th><th>严重程度</th><th>当前状态</th></tr></thead><tbody>{table}</tbody></table><p>本报告为即时下载，不是正式签发文件。</p></html>'''
    db.add(AuditLog(id=new_id(),actor_id=user.id,action='governance.export.html'));db.commit();return Response(text,media_type='text/html; charset=utf-8',headers={'Content-Disposition':'attachment; filename="governance-report.html"','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"})
