import type { ReactNode } from 'react';
import type { RecordRow } from '../data/mock';
import type { UserIdentity } from '../services/auth';
import type { RoleSnapshot, TaskAction } from '../services/platform';
import { platform, numbers, average, dimensionMeans, trendSeries, previousDimensionMeans, taskOverdue } from '../services/platform';
import type { RiskAction } from '../services/api';
import { downloadCsv, riskEvaluation } from '../services/api';
import { DIMENSIONS } from '../data/roleFixtures';
import type { ModalSpec } from './Modal';
import { Badge, Button, Icon, Panel, More, Table } from '../components/ui';
import { LineChart } from '../components/charts';
import { RadarPlot } from './Charts';
export interface RoleContext {user:UserIdentity;page:string;data:RoleSnapshot;filters:Record<string,string>;navigate:(page:string,recordId?:string)=>void;targetId?:string;open:(spec:ModalSpec)=>void;run:(op:()=>Promise<unknown>,message?:string)=>Promise<void>;notify:(message:string)=>void;refresh:()=>void;}
export { taskDone as done, taskOverdue as overdue } from '../services/taskQueries';
export function LinkButton({children,onClick}:{children:ReactNode;onClick:()=>void}) {return <button className="text-link" onClick={onClick}>{children}</button>;}
export function RecordDetail({row,keys}:{row:RecordRow;keys?:string[]}) {
  const labels:Record<string,string>={name:'名称',class:'班级',grade:'年级',stage:'学段',status:'状态',type:'类型',note:'说明',dueDate:'截止日期',owner:'责任人',date:'日期',plan:'支持方案',subject:'学科',phone:'联系电话',address:'地址',principal:'校长',score:'发展指数',progress:'进度',wave:'波次',teacher:'班主任',reviewNote:'审核意见',reviewDate:'审核日期',submissionNote:'提交记录',submissionDate:'提交日期',history:'操作记录'};
  return <dl className="role-record-detail">{Object.entries(labels).filter(([k])=>row[k]!==undefined&&(!keys||keys.includes(k))).map(([k,label])=><div key={k}><dt>{label}</dt><dd>{k==='status'?<Badge>{row[k]}</Badge>:String(row[k])}</dd></div>)}</dl>;
}
export function detail(ctx:RoleContext,row:RecordRow,title='查看详情') {ctx.open({title,content:<RecordDetail row={row}/>});}
export function ExportButton({title,rows}:{title:string;rows:RecordRow[]}) {return <Button icon="Download" small disabled={!rows.length} onClick={async()=>{try{downloadCsv(title,await platform.exportRows(rows));window.dispatchEvent(new CustomEvent('edumetrics:error',{detail:`已导出 ${rows.length} 条记录`}));}catch(error){window.dispatchEvent(new CustomEvent('edumetrics:error',{detail:error instanceof Error?error.message:'导出失败'}));}}}>导出</Button>;}
export function TrendPanel({ctx,title='核心素养发展趋势',rows,actions}:{ctx:RoleContext;title?:string;rows?:RecordRow[];actions?:ReactNode}) {
  const pupils=rows||ctx.data.pupils;
  return <Panel title={title} actions={actions}>{pupils.length?<LineChart data={trendSeries(pupils)} names={DIMENSIONS.slice(0,5)} labels={['2023秋季','2024春季','2024秋季（第1次）','2024秋季（第2次）']} height={205}/>:<p className="role-empty">暂无符合条件的监测样本</p>}<p className="chart-caption">同一演示样本跨波次比较 · 满分100 · 样本 {pupils.length} 人</p></Panel>;
}
export function RadarPanel({ctx,title='学生素养维度表现',rows}:{ctx:RoleContext;title?:string;rows?:RecordRow[]}) {
  const vals=dimensionMeans(rows||ctx.data.pupils);
  return <Panel title={title}><RadarPlot values={vals} comparison={previousDimensionMeans(rows||ctx.data.pupils)} legend={['本次','上次']}/></Panel>;
}
export function QuickLinks({ctx,items}:{ctx:RoleContext;items:{label:string;page:string;icon:string}[]}) {return <Panel title="快速入口" className="quick-panel"><div className="role-quick-links">{items.map((item,i)=><button key={item.label} className={`quick-${i%5}`} onClick={()=>ctx.navigate(item.page)}><Icon name={item.icon} size={25}/><span>{item.label}</span></button>)}</div></Panel>;}
export function TaskList({rows,onSelect,limit=5,today='2024-11-20'}:{rows:RecordRow[];onSelect:(row:RecordRow)=>void;limit?:number;today?:string}) {return <div className="role-item-list">{rows.slice(0,limit).map((r,i)=><button key={r.id} onClick={()=>onSelect(r)}><span className={`list-symbol symbol-${i%5}`}><Icon name={['ClipboardList','BookOpen','Heart','FileText','Clock'][i%5]} size={18}/></span><span className="item-content"><b>{r.name}</b><small>{r.note||r.type||'查看详情'}</small></span><span className="item-end"><Badge>{r.status}</Badge>{taskOverdue(r,today)&&<Badge>已逾期</Badge>}<small>{r.dueDate||r.date}</small></span></button>)}{!rows.length&&<p className="role-empty">暂无待处理事项</p>}</div>;}
export function MessageList({ctx,rows,title='近期反馈',page='communication'}:{ctx:RoleContext;rows:RecordRow[];title?:string;page?:string}) {return <Panel title={title} actions={<More onClick={()=>ctx.navigate(page)}/>}><div className="role-message-preview">{rows.slice(-4).reverse().map(r=><button key={r.id} onClick={()=>ctx.navigate(page)}><img src={String(r.avatar||'/assets/teacher-avatar.png')} alt=""/><div><b>{r.name}<small>{r.date}</small></b><p>{r.note}</p></div>{r.status==='未读'&&<i/>}</button>)}{!rows.length&&<p className="role-empty">暂无消息</p>}</div></Panel>;}
export function AttentionTable({ctx,rows}:{ctx:RoleContext;rows?:RecordRow[]}) {return <Panel title="重点关注学生" actions={<More onClick={()=>ctx.navigate('intervention')}/>}><Table compact columns={[{key:'serial',title:'序号',render:(_,i)=><b className={`rank-pill rank-${Math.min(i,3)}`}>{i+1}</b>},{key:'name',title:'姓名'},{key:'type',title:'关注类型',render:r=><Badge>{r.type}</Badge>},{key:'note',title:'主要原因'},{key:'action',title:'操作',render:r=><LinkButton onClick={()=>detail(ctx,r,'关注学生详情')}>查看</LinkButton>}]} rows={(rows||ctx.data.cases).filter(r=>r.status!=='已结案').slice(0,6)}/></Panel>;}
export function editRecord(ctx:RoleContext,resource:'pupils'|'teachers'|'classes'|'schoolInfo'|'growth'|'appointments',row?:RecordRow,studentId?:string) {
  const fields = resource==='pupils'?[{key:'name',label:'姓名'},{key:'tags',label:'优势标签（用逗号分隔）'},{key:'phone',label:'联系电话'}]:resource==='teachers'?[{key:'name',label:'教师姓名'},{key:'subject',label:'任教学科'},{key:'phone',label:'联系电话'},{key:'status',label:'账号状态',type:'select' as const,options:['启用','停用']}]:resource==='classes'?[{key:'name',label:'班级名称'},{key:'stage',label:'学段',type:'select' as const,options:['小学','初中','高中']},{key:'grade',label:'年级'},{key:'teacher',label:'班主任姓名'}]:resource==='schoolInfo'?[{key:'name',label:'学校名称'},{key:'principal',label:'校长'},{key:'address',label:'学校地址'},{key:'phone',label:'联系电话'}]:resource==='appointments'?[{key:'name',label:'预约主题'},{key:'date',label:'日期',type:'date' as const},{key:'time',label:'时间段'},{key:'note',label:'地点与说明',type:'textarea' as const}]:[{key:'name',label:'记录标题'},{key:'type',label:'记录类型',type:'select' as const,options:ctx.user.role==='student'?['成长反思','社会实践','阅读记录','身心健康']:['教师寄语','跟进记录','活动记录']},{key:'note',label:'内容',type:'textarea' as const}];
  ctx.open({title:row?'编辑记录':resource==='appointments'?'新增预约':resource==='growth'?'新增成长记录':'新增记录',fields:fields.map(f=>({...f,value:String(row?.[f.key]||''),required:true})),submit:v=>platform.save(resource,{...row,...v,id:row?.id||'',name:v.name,studentId:row?.studentId||studentId||ctx.user.studentId,classId:row?.classId||ctx.user.classIds[0]||ctx.data.classes[0]?.id})});
}
export function newTask(ctx:RoleContext) {
  ctx.open({title:ctx.user.role==='teacher'?'发布成长任务':'发布填报任务',fields:[{key:'name',label:'任务名称',required:true},{key:'class',label:'目标班级',type:'select',options:ctx.data.classes.map(c=>c.name),required:true},{key:'dueDate',label:'截止日期',type:'date',value:'2024-11-25',required:true},{key:'note',label:'任务要求',type:'textarea',required:true}],submit:v=>platform.publishTask({id:'',name:v.name,classId:ctx.data.classes.find(c=>c.name===v.class)?.id,dueDate:v.dueDate,note:v.note,kind:'growth'})});
}
export function taskAction(ctx:RoleContext,task:RecordRow,action:TaskAction,targetId?:string) {
  if(action==='开始任务'){void ctx.run(()=>platform.transitionTask(task.id,action,''),'任务已开始');return;}
  ctx.open({title:action,content:<div className="action-context"><Icon name="ClipboardList"/><b>{task.name}</b><Badge>{task.status}</Badge></div>,fields:[{key:'note',label:/退回/.test(action)?'退回原因':'提交记录 / 处理说明',type:'textarea',required:true}],submit:v=>platform.transitionTask(task.id,action,v.note,targetId)});
}
export function caseAction(ctx:RoleContext,row:RecordRow,action:RiskAction) {
  ctx.open({title:action,content:<div className="action-context"><b>{row.name} · {row.class}</b><Badge>{row.status}</Badge></div>,fields:[...(action==='制定方案'?[{key:'owner',label:'责任人',value:String(row.owner||ctx.user.name),required:true},{key:'dueDate',label:'截止日期',type:'date' as const,value:String(row.dueDate||'2024-11-25'),required:true},{key:'plan',label:'支持方案',type:'textarea' as const,value:String(row.plan||''),required:true}]:[]),{key:'note',label:'处理说明 / 复核依据',type:'textarea',required:true}],submit:v=>platform.transitionCase(row.id,action,v.note,action==='制定方案'?{owner:v.owner,dueDate:v.dueDate,plan:v.plan}:undefined)});
}
export function Evaluation({row}:{row:RecordRow}) {return <div className="case-evaluation">{riskEvaluation(row).map(e=><div key={e.name}><span>{e.name}</span><b>{e.before} → {e.after}</b><p className={e.improved===true?'positive':e.improved===false?'negative':'muted'}>{e.direction} {e.percent===null?'—':e.percent.toFixed(1)+'%'} · {e.improved===true?'改善':e.improved===false?'需持续关注':'持平'}</p></div>)}</div>;}
export function Profile({pupil,ctx}:{pupil:RecordRow;ctx:RoleContext}) {return <div className="role-profile"><img src={pupil.id===ctx.user.studentId?'/assets/student-portrait.png':String(pupil.avatar)} alt={`${pupil.name}照片`}/><div><h3>{pupil.name}</h3><p>{pupil.class}</p><small>学号 {pupil.sid}</small><div className="profile-tags">{String(pupil.tags||'').split(',').map(t=><Badge key={t}>{t}</Badge>)}</div></div><strong>{pupil.score}<small>发展指数</small></strong></div>;}
export function studentScores(pupil:RecordRow|undefined) {return numbers(pupil);}
export { average };
