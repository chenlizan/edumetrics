import {useState} from 'react';
import type {FormEvent} from 'react';
import {Badge, Button, Panel} from '../components/ui';
import {Dialog, Pager, RemoteState, useRemote} from './Settings';
import {studentRecords} from '../services/student-records';
import type {GrowthRecord, RecordContent} from '../services/student-records';
import type {RoleId} from '../services/auth';
import '../student-records.css';

const dateToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const kindName=(kind:string)=>kind==='comment'?'教师评语':'成长跟进';
const stateName=(r:GrowthRecord)=>r.state==='withdrawn'?'已撤回':r.kind==='comment'?'有效评语':r.progress==='done'?'已完成':r.overdue?'逾期待跟进':'待跟进';
const errorText=(e:unknown)=>e instanceof Error?e.message:'操作失败，请重试';
type Action='create'|'edit'|'complete'|'withdraw';

export default function StudentGrowthRecords({studentId,studentName,role}:{studentId:string;studentName:string;role:RoleId}) {
 const [open,setOpen]=useState(false),[revision,setRevision]=useState(0);
 const remote=useRemote(()=>studentRecords.summary(studentId),`${studentId}/${revision}`);
 const summary=remote.data;
 return <><Panel className="archive-comments student-records-card" title="教师评语 / 成长跟进">
  <RemoteState remote={remote}>{summary&&<>
   <div className="student-records-counts"><span><b>{summary.comments}</b> 条评语</span><span><b>{summary.open}</b> 待跟进</span><span><b>{summary.done}</b> 已完成</span></div>
   {role==='bureau'?<p className="student-records-preview student-records-summary">有效记录 {summary.total} 条 · 最近 {summary.latestDate||'暂无'}<br/>区域端仅展示汇总，内容由学校和负责教师查看。</p>:<p className="student-records-preview">{summary.latest?.body||'暂无评语或成长跟进记录'}{summary.latest&&<small>{summary.latest.author} · {summary.latest.occurredOn}</small>}</p>}
   <div className="student-records-card-footer"><small>家长沟通尚未开放</small>{role!=='bureau'&&<Button small onClick={()=>setOpen(true)}>{role==='teacher'?'查看 / 记录':'查看记录'}</Button>}</div>
  </>}</RemoteState>
 </Panel>{open&&<RecordsDialog studentId={studentId} studentName={studentName} role={role} onClose={()=>setOpen(false)} onChange={()=>setRevision(v=>v+1)}/>}</>;
}

function RecordsDialog({studentId,studentName,role,onClose,onChange}:{studentId:string;studentName:string;role:RoleId;onClose:()=>void;onChange:()=>void}) {
 const [page,setPage]=useState(1),[revision,setRevision]=useState(0),[action,setAction]=useState<Action|null>(null),[selected,setSelected]=useState<GrowthRecord|null>(null),[history,setHistory]=useState<GrowthRecord|null>(null),[notice,setNotice]=useState('');
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false);
 const remote=useRemote(()=>studentRecords.list(studentId,page),`${studentId}/${page}/${revision}`);
 const leave=()=>!dirty||window.confirm('草稿尚未保存，确定放弃本次填写？');
 const back=()=>{if(!leave())return;setAction(null);setHistory(null);setSelected(null);setDirty(false);};
 const begin=(a:Action,r:GrowthRecord|null)=>{setNotice('');setSelected(r);setAction(a);};
 return <Dialog title={`${studentName} · 评语与成长跟进`} busy={busy} onClose={()=>{if(leave())onClose();}}><div className="student-records-dialog">
  <p className="student-records-privacy">仅教师和学校管理端可查看内容 · 不向学生公开 · 与测评波次无关</p>
  {notice&&<p role="status" className="student-records-notice">{notice}</p>}
  {action?<RecordEditor key={`${action}/${selected?.id||'new'}`} action={action} initial={selected} studentId={studentId} onBusy={setBusy} onDirty={()=>setDirty(true)} onBack={back} onSaved={()=>{setAction(null);setSelected(null);setDirty(false);setPage(1);setRevision(v=>v+1);onChange();setNotice('记录已保存，摘要与列表已更新。');}}/>:history?<RecordHistory record={history} onBack={back}/>:<>
   <div className="student-records-toolbar"><span>共 {remote.data?.total??'—'} 条（含撤回）</span>{role==='teacher'&&<Button primary onClick={()=>begin('create',null)}>新增记录</Button>}</div>
   <RemoteState remote={remote}>{remote.data?.items.length?remote.data.items.map(r=><article className="student-records-item" key={r.id}>
    <header><strong>{kindName(r.kind)}</strong><Badge>{stateName(r)}</Badge><span>{r.occurredOn}</span></header>
    <small>{r.author} · 版本 {r.version}{r.dueDate?` · 截止 ${r.dueDate}`:''}</small>
    <p className="student-records-body">{r.body??'记录已撤回，正文仅作者和学校管理员可查阅。'}</p>
    {r.result&&<p className="student-records-body student-records-result"><b>跟进结果</b><br/>{r.result}</p>}
    {r.withdrawalReason&&<p className="student-records-body">撤回原因：{r.withdrawalReason}</p>}
    <div className="student-records-actions">{r.canEdit&&<Button small onClick={()=>begin('edit',r)}>编辑记录</Button>}{r.canComplete&&<Button small onClick={()=>begin('complete',r)}>完成跟进</Button>}{r.canWithdraw&&<Button small onClick={()=>begin('withdraw',r)}>撤回记录</Button>}{r.canViewHistory&&<Button small onClick={()=>setHistory(r)}>版本历史</Button>}</div>
   </article>):<p className="settings-empty">暂无记录。{role==='teacher'?'可添加评语或制定成长跟进。':'待负责教师添加记录。'}</p>}</RemoteState>
   {remote.data&&<Pager page={page} total={remote.data.total} size={5} onChange={setPage}/>}
  </>}
 </div></Dialog>;
}

function RecordEditor({action,initial,studentId,onSaved,onBack,onDirty,onBusy}:{action:Action;initial:GrowthRecord|null;studentId:string;onSaved:()=>void;onBack:()=>void;onDirty:()=>void;onBusy:(busy:boolean)=>void}) {
 const [record,setRecord]=useState(initial),[form,setForm]=useState<RecordContent>({kind:initial?.kind||'comment',occurredOn:initial?.occurredOn||dateToday(),dueDate:initial?.dueDate||null,body:initial?.body||''});
 const [reason,setReason]=useState(''),[result,setResult]=useState(''),[requestId]=useState(()=>crypto.randomUUID()),[busy,setBusy]=useState(false),[error,setError]=useState(''),[refreshed,setRefreshed]=useState(false);
 const editable=action==='create'||action==='edit';
 const allowed=action==='create'||!!record&&(action==='edit'?record.canEdit:action==='complete'?record.canComplete:record.canWithdraw);
 const change=(patch:Partial<RecordContent>)=>{setForm(f=>({...f,...patch}));onDirty();};
 async function submit(e:FormEvent){
  e.preventDefault();if(busy||!allowed)return;
  if(editable&&(!form.body.trim()||form.occurredOn>dateToday()||(form.dueDate&&form.dueDate<form.occurredOn))){setError('请填写正文，记录日期不得晚于今天，截止日不得早于记录日期。');return;}
  if((action==='edit'||action==='withdraw')&&!reason.trim()){setError('请填写操作原因。');return;}
  if(action==='complete'&&!result.trim()){setError('请填写跟进结果。');return;}
  setBusy(true);onBusy(true);setError('');
  try{
   if(action==='create')await studentRecords.create(studentId,{...form,requestId});
   else if(record){
    const expectedVersion=record.version;
    if(action==='edit')await studentRecords.edit(record.id,{...form,expectedVersion,reason});
    if(action==='complete')await studentRecords.complete(record.id,{expectedVersion,result});
    if(action==='withdraw')await studentRecords.withdraw(record.id,{expectedVersion,reason});
   }
   onSaved();
  }catch(e){
   setError(errorText(e));
   if(record)try{const latest=await studentRecords.detail(record.id);setRefreshed(true);setRecord(latest);}catch{setError(errorText(e)+'；无法读取最新记录，请返回列表重试，草稿仍保留。');}
  }finally{setBusy(false);onBusy(false);}
 }
 return <form className="student-records-form" onSubmit={submit}>
  <div className="student-records-toolbar"><h3>{{create:'新增记录',edit:'编辑记录',complete:'完成跟进',withdraw:'撤回记录'}[action]}</h3><Button small disabled={busy} onClick={onBack}>返回列表</Button></div>
  {error&&<p className="settings-error" role="alert">{error} · 本次填写已保留</p>}
  {refreshed&&record&&<div className="student-records-latest"><b>服务器最新版本 {record.version} · {stateName(record)}</b><p>记录日期：{record.occurredOn} · 截止：{record.dueDate||'未设置'}</p><p className="student-records-body">{record.body}</p>{record.result&&<p className="student-records-body">跟进结果：{record.result}</p>}<small>请与草稿核对后再提交。{!allowed?'当前状态已不允许本次操作。':''}</small></div>}
  <fieldset disabled={busy}>
   {editable?<><div className="student-records-fields"><label>记录类型<select aria-label="记录类型" value={form.kind} disabled={action==='edit'} onChange={e=>change({kind:e.target.value as RecordContent['kind'],dueDate:null})}><option value="comment">教师评语</option><option value="followup">成长跟进</option></select></label><label>记录日期<input type="date" required max={dateToday()} value={form.occurredOn} onChange={e=>change({occurredOn:e.target.value})}/></label>{form.kind==='followup'&&<label>跟进截止日（选填）<input type="date" min={form.occurredOn} value={form.dueDate||''} onChange={e=>change({dueDate:e.target.value||null})}/></label>}</div>
    <label>记录正文<textarea aria-label="记录正文" required maxLength={4000} rows={6} value={form.body} onChange={e=>change({body:e.target.value})} placeholder="记录具体观察、支持措施或下一步跟进安排"/></label><small>{form.body.length} / 4000</small>
   </>:<div className="student-records-latest"><b>{kindName(record?.kind||'')} · {record?.occurredOn}</b><p className="student-records-body">{record?.body}</p></div>}
   {action==='complete'&&<label>跟进结果<textarea aria-label="跟进结果" required rows={5} maxLength={4000} value={result} onChange={e=>{setResult(e.target.value);onDirty();}} placeholder="记录执行情况与观察结果，完成后内容锁定"/></label>}
   {(action==='edit'||action==='withdraw')&&<label>{action==='edit'?'修改原因':'撤回原因'}<textarea aria-label={action==='edit'?'修改原因':'撤回原因'} required rows={3} maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);onDirty();}}/></label>}
   {action==='withdraw'&&<p>撤回后不计入有效记录，不可恢复；作者及学校仍可查阅审计历史。</p>}
  </fieldset>
  <div className="settings-dialog-actions"><Button disabled={busy} onClick={onBack}>取消</Button><Button type="submit" primary disabled={busy||!allowed}>{busy?'正在保存…':action==='withdraw'?'确认撤回':action==='complete'?'确认完成':'保存记录'}</Button></div>
 </form>;
}

function RecordHistory({record,onBack}:{record:GrowthRecord;onBack:()=>void}) {
 const [page,setPage]=useState(1);
 const remote=useRemote(()=>studentRecords.history(record.id,page),`${record.id}/${page}`);
 const actions:Record<string,string>={create:'创建记录',edit:'编辑记录',complete:'完成跟进',withdraw:'撤回记录'};
 return <><div className="student-records-toolbar"><h3>版本历史</h3><Button small onClick={onBack}>返回列表</Button></div><RemoteState remote={remote}>{remote.data?.items.map(e=><article className="student-records-item" key={e.id}>
  <header><b>版本 {e.version} · {actions[e.action]||e.action}</b><span>{e.actor}</span></header><small>{new Date(e.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}（北京时间）</small>
  <p>{kindName(e.snapshot.kind)} · {e.snapshot.occurredOn} · {stateName(e.snapshot)}{e.snapshot.dueDate?` · 截止 ${e.snapshot.dueDate}`:''}</p>
  <p className="student-records-body">{e.snapshot.body}</p>{e.snapshot.result&&<p className="student-records-body">跟进结果：{e.snapshot.result}</p>}{e.reason&&<p className="student-records-body">操作原因：{e.reason}</p>}
 </article>)}</RemoteState>{remote.data&&<Pager page={page} total={remote.data.total} size={5} onChange={setPage}/>}</>;
}
