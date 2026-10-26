"""Explicit read-only field catalogue and deterministic checks; never execute user code."""
import math
from collections import Counter
from sqlalchemy import select
from .models import Assessment, ClassRoom, DynamicAssessment, GovernanceRule, IndicatorVersion, School, Student, Wave

DOMAINS={'student':'学生学籍','organization':'基础组织','assessment':'监测成绩'}
TYPES=['缺失值','重复ID','异常值','逻辑冲突']
MODELS={'student':Student,'school':School,'class':ClassRoom,'wave':Wave,'assessment':Assessment,'dynamic':DynamicAssessment}
ENTITY_DOMAIN={'student':'student','school':'organization','class':'organization','wave':'organization','assessment':'assessment','dynamic':'assessment'}
FIELDS=[]
def field(entity,attr,label,kind='字符串',required=False,repair=False,description=''):
    key=f'{entity}.{attr}'
    FIELDS.append(dict(id=key,name=key,label=label,entity=entity,attr=attr,domain=ENTITY_DOMAIN[entity],type=kind,required=required,repairable=repair,custom=attr not in ['class_id','valid','indicator_version_id'],source={'student':'学生名册','school':'学校名册','class':'班级名册','wave':'监测波次','assessment':'固定测评','dynamic':'动态测评'}[entity],missing='空值／空文本' if kind=='字符串' else 'null；0为有效值',owner='未指定',description=description or label))
for entity,items in {
 'student':[('student_no','校内学号',True,False),('name','学生姓名',True,True),('gender','性别',False,True),('phone','联系电话',False,True),('class_id','班级归属',True,False)],
 'school':[('code','学校编码',True,False),('name','学校名称',True,True),('stage','学校学段',False,True)],
 'class':[('code','校内班级编码',True,False),('name','班级名称',True,True),('grade','年级',False,True),('stage','班级学段',False,True)],
 'wave':[('code','波次编码',True,False),('name','波次名称',True,False)],
}.items():
 for attr,label,required,repair in items:field(entity,attr,label,required=required,repair=repair)
field('assessment','score','综合分','数值',description='固定测评综合分，0—100；未采集时允许null，不补零。')
for i,label in enumerate(['思想品德','学业能力','实践创新','身心健康','人文素养','社会责任']):field('assessment',f'dimension_{i+1}',label,'数值',description='固定六维分数，0—100；缺测合法。')
for i in range(1,7):field('assessment',f'subject_{i}',f'学科位置{i}','数值',description='历史固定学科数组位置；未绑定学科名称，不推断为语文／数学等。')
field('dynamic','valid','动态结果有效标志','布尔',description='使用波次已绑定版本计分；无效结果需重新核对原值。')
field('dynamic','indicator_version_id','动态结果版本',description='结果版本必须与所属波次绑定版本一致。')
BY_FIELD={f['id']:f for f in FIELDS}


def value(record,f):
    if f['attr'].startswith('dimension_') or f['attr'].startswith('subject_'):
        array=record['row'].dimensions if f['attr'].startswith('dimension_') else record['row'].subjects
        index=int(f['attr'].split('_')[1])-1
        return array[index] if isinstance(array,list) and index<len(array) else None
    return getattr(record['row'],f['attr'])


def safe(value):
    if isinstance(value,float) and not math.isfinite(value):return str(value)
    return value


def normal(value):return str(value or '').strip().casefold()


def load_records(db,user,domain='',wave_id=''):
    schools={s.id:s for s in db.scalars(select(School).where(School.region_id==user.region_id))}
    classes={c.id:c for c in db.scalars(select(ClassRoom).where(ClassRoom.school_id.in_(schools)))}
    students={s.id:s for s in db.scalars(select(Student).where(Student.school_id.in_(schools)))}
    waves={w.id:w for w in db.scalars(select(Wave).where(Wave.region_id==user.region_id))}
    context=dict(schools=schools,classes=classes,students=students,waves=waves)
    records=[]
    def add(entity,row):
        if domain and ENTITY_DOMAIN[entity]!=domain:return
        wid=row.wave_id if entity in ['assessment','dynamic'] else row.id if entity=='wave' else ''
        if wave_id and wid and wid!=wave_id:return
        ident=f'{row.wave_id}/{row.student_id}' if entity=='dynamic' else row.id
        label=f"{students[row.student_id].name} · {waves[wid].name if wid in waves else '波次不在本区域'}" if entity in ['assessment','dynamic'] else row.name
        records.append(dict(entity=entity,id=ident,row=row,label=label[:240],waveId=wid,domain=ENTITY_DOMAIN[entity]))
    for entity,values in [('school',schools.values()),('class',classes.values()),('student',students.values()),('wave',waves.values())]:
        for row in values:add(entity,row)
    if domain in ('','assessment'):
        for entity,model in [('assessment',Assessment),('dynamic',DynamicAssessment)]:
            statement=select(model).where(model.student_id.in_(students))
            if wave_id:statement=statement.where(model.wave_id==wave_id)
            for row in db.scalars(statement):add(entity,row)
    return records,context


def metadata(db,user,domain='',wave_id=''):
    rows=[{**f,'wave':'当前名册' if f['entity'] not in ['wave','assessment','dynamic'] else '所选波次' if wave_id else '多波次'} for f in FIELDS if not domain or f['domain']==domain]
    # Published versions, not editable catalogue drafts, ground the dynamic dictionary.
    if domain in ('','assessment'):
        statement=select(IndicatorVersion).where(IndicatorVersion.region_id==user.region_id)
        if wave_id:
            wave=db.get(Wave,wave_id);statement=statement.where(IndicatorVersion.id==wave.indicator_version_id)
        for v in db.scalars(statement):
            for t in v.snapshot.get('themes',[]):
                rows.append(dict(id=f'theme:{v.id}:{t["id"]}',name=str(t.get('code') or t['id']),label=t['name'],entity='dynamic',attr='',domain='assessment',type='版本主题',required=False,repairable=False,custom=False,source='已发布指标版本',missing='null；按版本完整性规则',owner='未指定',description=f'{v.name}：主题定义来自不可变发布快照，不能在治理页面修改。',wave=v.name))
    return rows


def rules(db,user,domain='',lock=False):
    rows=[]
    def built(f,check,name,severity='中',config=None):
        rows.append(dict(id=f'builtin:{f["id"]}:{check}',fieldKey=f['id'],name=name,checkType=check,severity=severity,config=config or {},enabled=True,version=1,builtin=True,domain=f['domain']))
    for f in FIELDS:
        if domain and f['domain']!=domain:continue
        if f['required']:built(f,'required',f['label']+'不能为空','高')
        if f['repairable']:built(f,'trim',f['label']+'首尾空格检查')
        if f['type']=='数值':built(f,'range',f['label']+'有效范围',config={'min':0,'max':100})
        if (f['entity'],f['attr']) in [('student','student_no'),('school','code'),('class','code'),('wave','code')]:built(f,'duplicate',f['label']+'规范化后唯一','高')
        if f['id'] in ['student.class_id','dynamic.valid','dynamic.indicator_version_id']:built(f,'relation',f['label']+'一致性检查','高')
    statement=select(GovernanceRule).where(GovernanceRule.region_id==user.region_id).order_by(GovernanceRule.created_at,GovernanceRule.id)
    if lock:statement=statement.with_for_update().execution_options(populate_existing=True)
    for row in db.scalars(statement):
        f=BY_FIELD[row.field_key]
        if not domain or f['domain']==domain:rows.append(dict(id=row.id,fieldKey=row.field_key,name=row.name,checkType=row.check_type,severity=row.severity,config=row.config,enabled=row.enabled,version=row.version,builtin=False,domain=f['domain']))
    return rows


def duplicate_key(record,f):
    prefix=getattr(record['row'],'school_id','') if record['entity'] in ['student','class'] else ''
    return prefix,normal(value(record,f))


def detect(records,context,active_rules):
    found=[]
    by_entity={entity:[] for entity in MODELS}
    for record in records:by_entity[record['entity']].append(record)
    for rule in active_rules:
        if not rule['enabled']:continue
        f=BY_FIELD[rule['fieldKey']];cohort=by_entity[f['entity']]
        counts=Counter(duplicate_key(r,f) for r in cohort) if rule['checkType']=='duplicate' else {}
        for record in cohort:
            v=value(record,f);check=rule['checkType'];bad=False;issue_type='异常值'
            if check=='required':bad=v is None or isinstance(v,str) and not v.strip();issue_type='缺失值'
            elif check=='trim':bad=isinstance(v,str) and v!=v.strip()
            elif check=='range':bad=v is not None and (isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or not rule['config']['min']<=v<=rule['config']['max'])
            elif check=='duplicate':bad=bool(normal(v)) and counts[duplicate_key(record,f)]>1;issue_type='重复ID'
            elif check=='relation':
                issue_type='逻辑冲突';row=record['row']
                if f['id']=='student.class_id':bad=v not in context['classes'] or context['classes'][v].school_id!=row.school_id
                elif f['id']=='dynamic.valid':bad=not v
                else:bad=row.wave_id not in context['waves'] or context['waves'][row.wave_id].indicator_version_id!=v
            if bad:found.append(dict(rule=rule,record=record,field=f,type=issue_type,observed={'value':safe(v)},description=rule['name']))
    return found


def mappings(records,context):
    result={}
    for entity,title in [('student','学生ID映射'),('school','学校ID映射'),('wave','波次ID映射')]:
        group=[r for r in records if r['entity']==entity];f=BY_FIELD[f'{entity}.student_no' if entity=='student' else f'{entity}.code'];counts=Counter(duplicate_key(r,f) for r in group)
        items=[]
        for r in group:
            raw=str(value(r,f) or '');school=context['schools'].get(getattr(r['row'],'school_id',''))
            good=bool(normal(raw)) and counts[duplicate_key(r,f)]==1
            items.append(dict(id=r['id'],name=r['label'],key=(school.code+' / ' if school else '')+raw,unique=good,status='已解析' if good else '标识为空或冲突'))
        valid=sum(r['unique'] for r in items)
        result[entity]=dict(name=title,total=len(items),mapped=valid,rate=round(valid/len(items)*100,1) if items else None,items=items)
    return result
