import { assessmentTrend, assessmentRecord, changeText, meanAssessment } from './assessment.ts';
export { assessmentPoints, assessmentTrend, previousDimensions, previousDimensionMeans, previousAverage, changeText, literacyChange, ASSESSMENT_LABELS } from './assessment.ts';
export { queryTasks, taskOverdue, taskDone, taskBucket, taskSummary } from './taskQueries.ts';
import type { Metric, RecordRow } from '../data/mock.ts';
import type { DomainResource } from '../data/roleFixtures.ts';
import { DIMENSIONS, SUBJECTS, WAVE_NAME } from '../data/roleFixtures.ts';
import { domain, mutateMock, nextId, mockToday, resetMock } from './mockStore.ts';
import { requireUser } from './auth.ts';
import { assertScope, inScope } from './access.ts';
import { filterRows, riskTransitions } from './api.ts';
import type { Filters, RiskAction } from './api.ts';
export type TaskAction = '开始任务'|'提交记录'|'审核通过'|'退回修改'|'提交学校'|'学校审核通过'|'退回填报'|'汇总提交'|'完成任务';
export interface PlatformService {
  list(resource:DomainResource,filters?:Filters):Promise<RecordRow[]>;
  detail(resource:DomainResource,id:string):Promise<RecordRow>;
  overview(filters?:Filters):Promise<RoleSnapshot>;
  save(resource:'pupils'|'teachers'|'classes'|'schoolInfo'|'growth'|'appointments',row:RecordRow):Promise<RecordRow>;
  publishTask(input:RecordRow):Promise<RecordRow>;
  transitionTask(id:string,action:TaskAction,note:string,targetId?:string):Promise<RecordRow>;
  transitionCase(id:string,action:RiskAction,note:string,fields?:{owner:string;dueDate:string;plan:string}):Promise<RecordRow>;
  sendMessage(threadId:string,text:string):Promise<RecordRow>;
  markRead(threadId:string):Promise<void>;
  exportRows(rows:RecordRow[]):Promise<RecordRow[]>;
  reset():Promise<void>;
}
export interface RoleSnapshot {pupils:RecordRow[];classes:RecordRow[];assignments:RecordRow[];submissions:RecordRow[];cases:RecordRow[];messages:RecordRow[];growth:RecordRow[];appointments:RecordRow[];teachers:RecordRow[];reports:RecordRow[];schoolInfo:RecordRow[];metrics:Metric[];today:string;}
const clone = <T>(v:T) => structuredClone(v);
const complete = (s:unknown)=>['已通过','已完成','已确认','已结案'].includes(String(s));
function resourceRows(resource:DomainResource) {
  const user=requireUser();
  if(resource==='assignments') {
    return domain.assignments.filter(r=>r.regionId===user.regionId && (user.role==='bureau'||r.schoolId===user.schoolId) && (['bureau','school'].includes(user.role) || (r.kind==='report'?domain.submissions.some(s=>s.assignmentId===r.id&&user.classIds.includes(String(s.classId))):user.classIds.includes(String(r.classId)))) && (user.role!=='student'||r.kind==='growth'));
  }
  if(resource==='classes') return domain.classes.filter(r=>r.regionId===user.regionId&&(user.role==='bureau'||r.schoolId===user.schoolId)&&(user.role!=='teacher'&&user.role!=='student'||user.classIds.includes(r.id)));
  if(resource==='schoolInfo') return domain.schoolInfo.filter(r=>user.role==='bureau'||r.schoolId===user.schoolId);
  if(resource==='teachers'||resource==='reports') {
    if(user.role==='student') throw new Error('当前角色无权查看此数据');
    return domain[resource].filter(r=>inScope(r,user)||(user.role==='school'&&r.schoolId===user.schoolId));
  }
  if(resource==='messages') return domain.messages.filter(r=>inScope(r,user)&&(user.role==='school'||user.role==='bureau'||r.senderId===user.id||r.recipientId===user.id));
  if(resource==='cases'&&user.role==='student') throw new Error('学生端不开放干预管理数据');
  return domain[resource].filter(r=>inScope(r,user));
}
function find(resource:DomainResource,id:string) {
  const row=resourceRows(resource).find(r=>r.id===id);
  if(!row) throw new Error('记录不存在或无权访问');
  return row;
}
export function numbers(row:RecordRow|undefined,key='scores'):number[] {
  if(!row) return [];
  try { const a=JSON.parse(String(assessmentRecord(row)[key]||'[]'));return Array.isArray(a)?a.map(v=>v===null||v===''?NaN:Number(v)):[]; } catch{return [];}
}
export const meanValues=(values:number[])=>{const valid=values.filter(Number.isFinite);return valid.length?+(valid.reduce((n,v)=>n+v,0)/valid.length).toFixed(1):null;};
export const average = (rows:RecordRow[],key='score') => {const values=rows.map(r=>assessmentRecord(r)[key]).filter(v=>v!==null&&v!==undefined&&v!=='').map(Number).filter(Number.isFinite);return values.length?+(values.reduce((n,v)=>n+v,0)/values.length).toFixed(1):null;};
export const percent = (n:number,total:number) => total?+(n/total*100).toFixed(1):0;
export function scoreChange(row:RecordRow|undefined) {const record=row?assessmentRecord(row):undefined;return changeText(record?.previous,record?.score);}
export function dimensionMeans(rows:RecordRow[]) {return DIMENSIONS.map((_,i)=>meanAssessment(rows.map(r=>numbers(r)[i]))??NaN);}
export function trendSeries(rows:RecordRow[]) {return assessmentTrend(rows).slice(0,5);}
export function taskRows(snapshot:RoleSnapshot):RecordRow[] {
  const user=requireUser();
  return snapshot.assignments.map(task=>{
    const sub=snapshot.submissions.filter(s=>s.assignmentId===task.id);
    const own=user.role==='student'?sub.find(s=>s.studentId===user.studentId):user.role==='teacher'&&task.kind==='report'?sub.find(s=>user.classIds.includes(String(s.classId))):undefined;
    const finished=sub.filter(s=>complete(s.status)).length;
    return {...task,submissionNote:own?.note,reviewNote:own?.reviewNote,reviewDate:own?.reviewDate,submissionDate:own?.date,history:own?.history,status:own?.status || (task.kind==='work'?task.status:task.kind==='report'&&task.status==='已完成'?'已完成':sub.length&&finished===sub.length?(task.kind==='report'?'待汇总':'已完成'):sub.some(s=>s.status==='待审核')?'待审核':user.role==='student'?'待开始':task.status),progress:own&&complete(own.status)?100:own?.progress??(task.kind==='work'&&task.status==='已完成'?100:percent(finished,sub.length)),submissionId:own?.id,submitted:sub.filter(s=>['待审核','已通过'].includes(String(s.status))).length,total:sub.length,approved:finished};
  });
}
export function roleMetrics(s:RoleSnapshot):Metric[] {
  const user=requireUser();
  const task=taskRows(s);
  const make=(label:string,value:unknown,icon:string,color='blue',unit=''):Metric=>({label,value:String(value??'—'),icon,color,unit,foot:'当前筛选范围 · 演示样本'});
  if(user.role==='student') {
    const pupil=s.pupils[0];
    const cohort=domain.pupils.filter(p=>p.classId===pupil?.classId).map(assessmentRecord);
    const ranking=pupil?1+cohort.filter(p=>Number(p.score)>Number(pupil.score)).length:0;
    return [make('综合发展指数',pupil?.score,'ChartNoAxesColumn'),make('班级排名',pupil?`${ranking} / ${cohort.length}`:'—','Star','green'),make('已完成成长任务',task.filter(t=>complete(t.status)).length,'ClipboardList','purple','项'),make('本次进步值',pupil?scoreChange(pupil):'—','ChartNoAxesColumn','orange'),make('未读老师反馈',s.messages.filter(m=>m.recipientId===user.id&&m.status==='未读').length,'Heart','red','条')];
  }
  const warnings=s.pupils.filter(p=>p.risk==='重点关注').length;
  if(user.role==='teacher') return [make('班级学生数',s.pupils.length,'GraduationCap','blue','人'),make('重点关注学生',warnings,'TriangleAlert','red','人'),make('待办任务',task.filter(t=>!complete(t.status)).length,'ClipboardList','green','项'),make('平均发展指数',average(s.pupils),'ChartNoAxesColumn','purple'),make('待回复家长消息',s.messages.filter(m=>m.channel==='parent'&&m.status==='未读'&&m.recipientId===user.id).length,'FileText','orange','条')];
  const reportIds=new Set(s.assignments.filter(t=>t.kind==='report').map(t=>t.id));
  const reportSubmissions=s.submissions.filter(r=>reportIds.has(String(r.assignmentId)));
  return [make('在校学生数',s.pupils.length,'GraduationCap','blue','人'),make('班级数',s.classes.length,'Building2','green','个'),make('填报审核完成率',`${percent(reportSubmissions.filter(r=>complete(r.status)).length,reportSubmissions.length)}%`,'PieChart','purple'),make('重点预警学生',warnings,'TriangleAlert','red','人'),make('平均发展指数',average(s.pupils),'ChartNoAxesColumn','purple')];
}
export const platform:PlatformService = {
  async list(resource,filters={}) {const {search,...other}=filters;const rows=resourceRows(resource).map(r=>resource==='pupils'?assessmentRecord(r):r);return clone(filterRows(['teachers','classes','schoolInfo'].includes(resource)&&search?rows.filter(r=>r.name.includes(search)||String(r.id).includes(search)):rows,['teachers','classes','schoolInfo'].includes(resource)?other:filters));},
  async detail(resource,id) {const row=find(resource,id);return clone(resource==='pupils'?assessmentRecord(row):row);},
  async overview(filters={}) {
    const user=requireUser();
    // Cohort filters are applied once; related resources follow these stable class/student IDs.
    const cohortFilters=Object.fromEntries(Object.entries(filters).filter(([k])=>['stage','grade','class','search'].includes(k)));
    const pupilRows=resourceRows('pupils').map(r=>({...assessmentRecord(r),wave:r.wave||WAVE_NAME,year:r.year||'2024'}));
    const pupils=filterRows(pupilRows,{...cohortFilters,...(filters.wave?{wave:filters.wave}:{})});
    const studentIds=new Set(pupils.map(p=>p.id));
    const classIds=new Set(pupils.map(p=>String(p.classId)));
    const schoolIds=new Set(pupils.map(p=>String(p.schoolId)));
    const related=(resource:DomainResource)=>resourceRows(resource).filter(r=>r.studentId?studentIds.has(String(r.studentId)):r.classId?classIds.has(String(r.classId)):schoolIds.has(String(r.schoolId)));
    const s:RoleSnapshot={pupils,classes:!pupils.length&&filters.wave?[]:filters.search?resourceRows('classes').filter(c=>classIds.has(c.id)):filterRows(resourceRows('classes').map(c=>({...c,class:c.class||c.name})),Object.fromEntries(Object.entries(cohortFilters).filter(([k])=>k!=='search'))),assignments:resourceRows('assignments').filter(r=>r.kind==='report'?resourceRows('submissions').some(s=>s.assignmentId===r.id&&classIds.has(String(s.classId))):classIds.has(String(r.classId))),submissions:related('submissions'),cases:user.role==='student'?[]:related('cases'),messages:related('messages'),growth:related('growth'),appointments:related('appointments'),teachers:user.role==='student'?[]:related('teachers'),reports:user.role==='student'?[]:related('reports'),schoolInfo:related('schoolInfo'),metrics:[],today:mockToday()};
    // A wave selection changes related records, never changes the permitted cohort.
    if(filters.wave) {s.assignments=filterRows(s.assignments,{wave:filters.wave});s.cases=filterRows(s.cases,{wave:filters.wave});const ids=new Set(s.assignments.map(a=>a.id));s.submissions=s.submissions.filter(r=>ids.has(String(r.assignmentId)));}
    s.metrics=roleMetrics(s);return clone(s);
  },
  async save(resource,input) {
    const user=requireUser();
    const permitted:Record<string,string[]>={pupils:['school','teacher'],teachers:['school'],classes:['school'],schoolInfo:['school'],growth:['school','teacher','student'],appointments:['school','teacher','student']};
    if(!permitted[resource].includes(user.role)) throw new Error('当前角色无权编辑此数据');
    const existing=domain[resource].find(r=>r.id===input.id);
    if(existing) find(resource,existing.id);
    const schoolId=existing?.schoolId||user.schoolId;
    const classId=existing?.classId||input.classId||user.classIds[0];
    if(user.role==='teacher'&&!user.classIds.includes(String(classId))) throw new Error('不能编辑其他班级数据');
    const studentId=existing?.studentId||(user.role==='student'?user.studentId:input.studentId);
    if(user.role==='student'&&input.studentId&&input.studentId!==user.studentId) throw new Error('不能提交他人的成长记录');
    if(studentId) {const pupil=find('pupils',String(studentId));if(pupil.classId!==classId) throw new Error('学生与班级不匹配');}
    if(input.schoolId&&input.schoolId!==schoolId) throw new Error('不能更改学校归属');
    if(existing&&((input.classId&&input.classId!==existing.classId)||(input.studentId&&input.studentId!==existing.studentId))) throw new Error('不能更改记录归属');
    if(!input.name?.trim()) throw new Error('请填写名称');
    return mutateMock(()=>{
      const editable:Record<string,string[]>={pupils:['name','tags','phone'],teachers:['name','subject','phone','status'],classes:['name','teacher','status','stage','grade'],schoolInfo:['name','address','principal','phone'],growth:['name','type','note'],appointments:['name','date','time','note']};
      const fields=Object.fromEntries(Object.entries(input).filter(([k])=>editable[resource].includes(k)));
      const row:RecordRow={...existing,...fields,id:existing?.id||nextId(resource),name:String(fields.name||existing?.name||''),schoolId,regionId:user.regionId,classId,studentId,date:String(input.date||mockToday()),status:existing?.status||(resource==='growth'?'待确认':resource==='appointments'?'待进行':'启用'),author:user.name};
      if(resource==='classes') {row.classId=row.id;row.class=row.name;row.school=domain.schoolInfo.find(s=>s.schoolId===schoolId)?.name;}
      if(existing) Object.assign(existing,row);else domain[resource].unshift(row);
      if(existing&&resource==='classes') for(const records of Object.values(domain))for(const related of records)if(related.classId===row.id&&related.id!==row.id){related.class=row.name;related.stage=row.stage;related.grade=row.grade;}
      if(resource==='schoolInfo') for(const records of Object.values(domain))for(const related of records)if(related.schoolId===row.schoolId&&related.id!==row.id)related.school=row.name;
      if(existing&&resource==='teachers')domain.classes.filter(c=>c.teacherId===row.id).forEach(c=>c.teacher=row.name);
      if(existing&&resource==='pupils') domain.cases.filter(c=>c.studentId===row.id).forEach(c=>{c.name=row.name;});
      return row;
    });
  },
  async publishTask(input) {
    const user=requireUser(['bureau','school','teacher']);
    if(!input.name?.trim()||!input.dueDate||!input.note?.toString().trim()) throw new Error('请填写任务名称、截止日期和要求');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(input.dueDate))) throw new Error('截止日期格式不正确');
    const kind=user.role==='teacher'?(input.kind==='work'?'work':'growth'):'report';
    const target=String(input.classId||user.classIds[0]||'class-6');
    const cls=domain.classes.find(c=>c.id===target);
    if(!cls || cls.regionId!==user.regionId || user.role!=='bureau'&&(cls.schoolId!==user.schoolId || user.role==='teacher'&&!user.classIds.includes(target))) throw new Error('目标班级不在管理范围内');
    return mutateMock(()=>{
      const row:RecordRow={id:input.id||nextId('assignment'),name:input.name.trim(),kind,schoolId:cls.schoolId,regionId:user.regionId,classId:target,class:cls.name,stage:cls.stage,grade:cls.grade,school:cls.school,wave:WAVE_NAME,year:'2024',theme:input.theme||'全部主题',owner:user.name,ownerRole:user.role,date:mockToday(),dueDate:input.dueDate,note:input.note,type:input.type||'成长任务',status:kind==='work'?'待开始':'已发布'};
      if(domain.assignments.some(a=>a.id===row.id)) throw new Error('该任务已发布');
      domain.assignments.unshift(row);
      if(kind==='report') domain.classes.filter(c=>c.schoolId===cls.schoolId).forEach(c=>domain.submissions.push({id:nextId('submission'),name:String(c.name),assignmentId:row.id,schoolId:c.schoolId,regionId:c.regionId,classId:c.id,class:c.name,grade:c.grade,stage:c.stage,status:'待提交',progress:0}));
      if(kind==='growth') domain.pupils.filter(s=>s.classId===target).forEach(s=>domain.submissions.push({id:nextId('submission'),name:s.name,assignmentId:row.id,schoolId:s.schoolId,regionId:s.regionId,classId:s.classId,studentId:s.id,status:'待开始',progress:0}));
      return row;
    });
  },
  async transitionTask(id,action,note,targetId) {
    const user=requireUser();const task=find('assignments',id);
    if(!note.trim() && action!=='开始任务') throw new Error('请填写提交记录或审核说明');
    return mutateMock(()=>{
      if(action==='汇总提交') {
        if(user.role!=='school'||task.kind!=='report') throw new Error('只有学校管理员可以汇总提交');
        const all=domain.submissions.filter(s=>s.assignmentId===task.id);
        if(task.status==='已完成'||!all.length||all.some(s=>s.status!=='已通过')) throw new Error('请先完成所有班级填报审核');
        task.status='已完成';task.note=note;task.submittedDate=mockToday();return task;
      }
      if(action==='完成任务') {
        if(user.role!=='teacher'||task.kind!=='work'||task.status==='已完成') throw new Error('不能完成此任务');
        task.status='已完成';task.note=note;return task;
      }
      const sub=targetId?find('submissions',targetId):domain.submissions.find(s=>s.assignmentId===id&&(user.role==='student'?s.studentId===user.studentId:user.classIds.includes(String(s.classId))));
      if(!sub||sub.assignmentId!==id) throw new Error('提交记录不存在');
      assertScope(sub);
      const transitions:Partial<Record<TaskAction,{role:string;kind:string;from:string[];to:string}>>={
        '开始任务':{role:'student',kind:'growth',from:['待开始','已退回'],to:'进行中'},
        '提交记录':{role:'student',kind:'growth',from:['待开始','进行中','已退回'],to:'待审核'},
        '审核通过':{role:'teacher',kind:'growth',from:['待审核'],to:'已通过'},
        '退回修改':{role:'teacher',kind:'growth',from:['待审核'],to:'已退回'},
        '提交学校':{role:'teacher',kind:'report',from:['待提交','已退回'],to:'待审核'},
        '学校审核通过':{role:'school',kind:'report',from:['待审核'],to:'已通过'},
        '退回填报':{role:'school',kind:'report',from:['待审核'],to:'已退回'},
      };
      const rule=transitions[action];
      if(!rule||rule.role!==user.role||rule.kind!==task.kind||!rule.from.includes(String(sub.status))) throw new Error('当前角色或状态不允许此操作');
      sub.status=rule.to;sub.progress=action==='开始任务'?35:100;
      if(['审核通过','退回修改','学校审核通过','退回填报'].includes(action)) {sub.reviewNote=note;sub.reviewDate=mockToday();}
      else {sub.note=note||'开始任务';sub.date=mockToday();}
      sub.history=`${sub.history||''}\n${mockToday()}｜${user.name}｜${action}：${note}`;
      return sub;
    });
  },
  async transitionCase(id,action,note,fields) {
    const user=requireUser(['teacher','school','bureau']);const row=find('cases',id);
    if(user.role==='teacher'&&['退回跟踪','复核通过','结案'].includes(action)||user.role==='school'&&['制定方案','开始跟踪','提交复核'].includes(action)) throw new Error('当前角色无权执行此操作');
    const next=action==='记录行动'&&row.status!=='已结案'?row.status:riskTransitions[String(row.status)]?.[action];
    if(!next||!note.trim()) throw new Error('请检查当前状态并填写处理说明');
    if(action==='制定方案'&&(!fields?.owner.trim()||!fields.dueDate||!fields.plan.trim())) throw new Error('请填写责任人、截止日期与支持方案');
    return mutateMock(()=>{if(fields) Object.assign(row,fields);row.status=next;row.history=`${row.history}\n${mockToday()}｜${user.name}｜${action}：${note}`;return row;});
  },
  async sendMessage(threadId,text) {
    const user=requireUser(['teacher','student']);
    if(!text.trim()) throw new Error('请输入消息内容');
    const thread=resourceRows('messages').filter(m=>m.threadId===threadId);
    if(!thread.length) throw new Error('会话不存在或无权访问');
    const base=thread[0];
    const recipient=base.channel==='parent'?base.senderId==='u-teacher'?base.recipientId:base.senderId:user.role==='teacher'?'u-student':'u-teacher';
    return mutateMock(()=>{const row:RecordRow={...base,id:nextId('message'),name:user.name,senderId:user.id,recipientId:recipient,note:text.trim(),date:`${mockToday()} 10:30`,status:'未读',avatar:user.avatar};domain.messages.push(row);return row;});
  },
  async markRead(threadId) {
    const user=requireUser();const rows=resourceRows('messages').filter(m=>m.threadId===threadId);
    if(!rows.length) throw new Error('会话不存在或无权访问');
    mutateMock(()=>{rows.filter(m=>m.recipientId===user.id).forEach(m=>{m.status='已读';});return true;});
  },
  async exportRows(rows) {
    requireUser();
    for(const row of rows) {
      const resource=(Object.keys(domain) as DomainResource[]).find(key=>domain[key].some(r=>r.id===row.id));
      if(!resource) throw new Error('导出记录不存在');
      find(resource,row.id);
    }
    return clone(rows);
  },
  async reset() {requireUser(['bureau']);resetMock();},
};
export function academicRows(pupil:RecordRow|undefined):RecordRow[] {
  const vals=numbers(pupil,'subjects'),prev=numbers(pupil,'previousSubjects');
  return SUBJECTS.map((name,i)=>({id:`subject-${i}`,name,score:Number.isFinite(vals[i])?vals[i]:'—',previous:Number.isFinite(prev[i])?prev[i]:'—',change:!Number.isFinite(vals[i])||!Number.isFinite(prev[i])?'—':`${vals[i]-prev[i]>=0?'+':''}${vals[i]-prev[i]}`,status:!Number.isFinite(vals[i])?'—':vals[i]>=90?'A+':vals[i]>=80?'A':'B'}));
}
