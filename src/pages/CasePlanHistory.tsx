import {useRef,useState} from 'react';
import {Button} from '../components/ui';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {casePlans} from '../services/case-plan-editing';
import type {PlanContent,PlanHistory} from '../services/case-plan-editing';
import {useDraftGuard} from './useStudentDraftGuard';
import {HttpError} from '../services/http';
import '../workflow-additions.css';
function Content({data}:{data:PlanContent}){return <><dl><dt>责任人</dt><dd>{data.owner}</dd><dt>截止日期</dt><dd>{data.dueDate}</dd></dl><pre>{data.plan}</pre></>;}
export function CasePlanHistory({id}:{id:string}){
 const [page,setPage]=useState(1),remote=useRemote(()=>casePlans.history(id,page),`${id}:${page}`);
 return <div className="wf-history"><p className="wf-note">仅展示调整功能启用后保存的记录；保留修改前后内容，旧历史不补造。</p><RemoteState remote={remote}>{remote.data?.items.map(e=><article key={e.id}><b>版本 {e.version} · {e.actor}</b><p className="wf-note">{new Date(e.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</p><h3>调整原因</h3><pre>{e.reason}</pre><details><summary>查看修改前后方案</summary><h3>调整前</h3><Content data={e.before}/><h3>调整后</h3><Content data={e.after}/></details></article>)}{remote.data?.total===0&&<p className="wf-note">暂无方案调整记录</p>}<Pager size={5} page={page} total={remote.data?.total||0} onChange={setPage}/></RemoteState></div>;
}
export function CasePlanEditor({id,onClose,onSaved}:{id:string;onClose:()=>void;onSaved:()=>void}){
 const remote=useRemote(()=>casePlans.history(id),id);
 return remote.data?<Editor id={id} initial={remote.data} onClose={onClose} onSaved={onSaved}/>:<Dialog title="调整干预方案" onClose={onClose}><RemoteState remote={remote}>{null}</RemoteState></Dialog>;
}
function Editor({id,initial,onClose,onSaved}:{id:string;initial:PlanHistory;onClose:()=>void;onSaved:()=>void}){
 const [base,setBase]=useState(initial),[draft,setDraft]=useState<PlanContent>(initial.current),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[latest,setLatest]=useState<PlanHistory|null>(null);
 const active=useRef(false),attempt=useRef({signature:'',id:''});
 const dirty=!!reason||(['owner','dueDate','plan'] as const).some(k=>draft[k]!==base.current[k]);useDraftGuard(dirty,busy);
 const close=()=>{if(!busy&&(!dirty||window.confirm('有未保存的方案调整，确定放弃吗？')))onClose();};
 return <Dialog title="调整干预方案" onClose={close} busy={busy}><form className="wf-history" onSubmit={async e=>{e.preventDefault();if(active.current||conflict||!base.editable)return;active.current=true;setBusy(true);setError('');const body={owner:draft.owner.trim(),plan:draft.plan.trim(),dueDate:draft.dueDate,reason:reason.trim(),expectedVersion:base.current.version},signature=JSON.stringify(body);if(attempt.current.signature!==signature)attempt.current={signature,id:crypto.randomUUID()};try{await casePlans.save(id,{...body,requestId:attempt.current.id});onSaved();}catch(e){setError((e as Error).message);if(e instanceof HttpError&&[403,404,409].includes(e.status))setConflict(true);}finally{active.current=false;setBusy(false);}}}>
 <p className="wf-note">当前：{base.current.status} · 版本 {base.current.version}。调整保留行动与复核记录，修改前后内容将留存。</p>{!base.editable&&<p role="alert">当前阶段不可调整方案</p>}
 <label>责任人<input aria-label="调整责任人" maxLength={100} required value={draft.owner} disabled={busy} onChange={e=>setDraft({...draft,owner:e.target.value})}/></label><label>截止日期<input aria-label="调整截止日期" type="date" required value={draft.dueDate} disabled={busy} onChange={e=>setDraft({...draft,dueDate:e.target.value})}/></label><label>支持措施<textarea aria-label="调整支持措施" maxLength={10000} required rows={6} value={draft.plan} disabled={busy} onChange={e=>setDraft({...draft,plan:e.target.value})}/></label><label>调整原因<textarea aria-label="调整原因" maxLength={4000} required rows={3} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
 {error&&<p role="alert" className="wf-error">{error}。输入已保留。</p>}{conflict&&<div className="wf-current"><Button disabled={busy} onClick={async()=>{setBusy(true);try{setLatest(await casePlans.history(id));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>核对最新方案</Button>{latest&&<><p>最新状态 {latest.current.status} · 版本 {latest.current.version}</p><Content data={latest.current}/>{latest.editable?<Button disabled={busy} onClick={()=>{setBase(latest);setLatest(null);setConflict(false);setError('');}}>已核对，保留草稿并采用此版本</Button>:<p>当前已不可调整，请保留需要的内容后关闭。</p>}</>}</div>}
 <div className="wf-actions"><Button disabled={busy} onClick={close}>取消调整</Button><Button primary type="submit" disabled={busy||conflict||!base.editable||!reason.trim()||!draft.plan.trim()||!draft.owner.trim()}>{busy?'保存中…':'保存方案调整'}</Button></div></form></Dialog>;
}
