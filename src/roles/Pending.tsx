import type { RoleContext } from './common';
import { Badge, Panel } from '../components/ui';
import { queryTasks, taskRows, taskOverdue } from '../services/platform';
import type { RecordRow } from '../data/mock';
type Item={id:string;name:string;note?:string;status?:string;dueDate?:string;page:string;recordId:string};
export default function Pending({ctx}:{ctx:RoleContext}) {
 const school=ctx.user.role==='school',tasks=queryTasks(taskRows(ctx.data),ctx.data.today),reportIds=new Set(tasks.filter(t=>t.kind==='report').map(t=>t.id)),growthIds=new Set(tasks.filter(t=>t.kind==='growth').map(t=>t.id));
 const item=(r:RecordRow,page:string,recordId=r.id):Item=>({id:r.id,name:r.name,note:String(r.note||r.class||''),status:r.status,dueDate:String(r.dueDate||r.date||''),page,recordId});
 const submissionItem=(r:RecordRow,page:string):Item=>({...item(r,page),dueDate:String(tasks.find(t=>t.id===r.assignmentId)?.dueDate||'')});
 const groups:{title:string;rows:Item[]}[]=school?[
  {title:'待审核填报',rows:ctx.data.submissions.filter(r=>reportIds.has(String(r.assignmentId))&&r.status==='待审核').map(r=>submissionItem(r,'collection'))},
  {title:'待复核干预',rows:ctx.data.cases.filter(r=>r.status==='待复核').map(r=>({...item(r,'intervention'),name:`${r.name} · ${r.class}`}))},
  {title:'逾期事项',rows:[...tasks.filter(t=>t.kind==='report'&&taskOverdue(t,ctx.data.today)).map(r=>item(r,'collection')),...ctx.data.cases.filter(r=>taskOverdue(r,ctx.data.today)).map(r=>({...item(r,'intervention'),name:`${r.name} · ${r.class}`}))]},
 ]:[
  {title:'逾期任务',rows:tasks.filter(t=>taskOverdue(t,ctx.data.today)).map(r=>item(r,'tasks'))},
  {title:'待审核成长记录',rows:ctx.data.submissions.filter(r=>growthIds.has(String(r.assignmentId))&&r.status==='待审核').map(r=>({...submissionItem(r,'tasks'),name:`${r.name} · ${tasks.find(t=>t.id===r.assignmentId)?.name}`}))},
  {title:'待回复家长消息',rows:ctx.data.messages.filter(r=>r.channel==='parent'&&r.recipientId===ctx.user.id&&r.status==='未读').map(r=>item(r,'communication',String(r.threadId)))},
 ];
 return <div className="pending-grid" aria-label="优先处理事项">{groups.map(group=><Panel key={group.title} title={<>{group.title}<span className="pending-count">{group.rows.length}</span></>}><div className="pending-list">{group.rows.slice(0,4).map(r=><button key={r.id} onClick={()=>ctx.navigate(r.page,r.recordId)}><span><b>{r.name}</b><small>{r.note}</small></span><span><Badge>{r.status}</Badge>{r.dueDate&&taskOverdue({id:r.id,name:r.name,status:r.status,dueDate:r.dueDate},ctx.data.today)&&<Badge>已逾期</Badge>}{r.dueDate&&<small>{r.dueDate}</small>}</span></button>)}{!group.rows.length&&<p className="role-empty">暂无待处理事项</p>}</div>{group.rows.length>4&&<button className="text-link pending-more" onClick={()=>ctx.navigate(group.rows[0].page,group.rows[0].recordId)}>查看全部 {group.rows.length} 项</button>}</Panel>)}</div>;
}
