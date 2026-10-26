import {useRef,useState} from 'react';
import {Badge,Button} from '../components/ui';
import {HttpError} from '../services/http';
import {taskEditing} from '../services/task-editing';
import type {TaskContent,TaskEditingState} from '../services/task-editing';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {useDraftGuard} from './useStudentDraftGuard';

const fields:[keyof TaskContent,string][]=[['name','任务名称'],['note','任务要求'],['dueDate','截止日期']];
const content=(row:TaskContent):TaskContent=>({name:row.name,note:row.note,dueDate:row.dueDate});

export function TaskEditHistory({id}:{id:string}){
 const [page,setPage]=useState(1);
 const remote=useRemote(()=>taskEditing.state(id,page),`${id}:${page}`);
 return <section className="to-edit-history" aria-label="修改记录"><h3>修改记录</h3><p className="to-note">修改原因与历史仅教师和管理端可查看。</p><RemoteState remote={remote}>{remote.data?.items.map(event=><article key={event.id}><header><b>{event.actor}</b><Badge>版本 {event.version}</Badge><time>{new Date(event.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</time></header><p className="to-preserve">修改原因：{event.reason}</p><div className="to-edit-comparison"><b>修改前</b><b>修改后</b>{fields.filter(([key])=>event.before[key]!==event.after[key]).map(([key,label])=><div className="to-edit-field" key={key}><div><small>{label}</small><p>{event.before[key]||'—'}</p></div><div><small>{label}</small><p>{event.after[key]||'—'}</p></div></div>)}</div></article>)}{remote.data?.total===0&&<p className="to-empty">暂无修改记录；历史任务不补造修改记录。</p>}<Pager page={page} size={5} total={remote.data?.total||0} onChange={setPage}/></RemoteState></section>;
}

export function TaskEditor({id,onClose,onSaved}:{id:string;onClose:()=>void;onSaved:()=>void}){
 const remote=useRemote(()=>taskEditing.state(id),id);
 if(!remote.data)return <Dialog title="编辑任务" onClose={onClose}><RemoteState remote={remote}>{null}</RemoteState></Dialog>;
 return <TaskEditForm initial={remote.data} onClose={onClose} onSaved={onSaved}/>;
}

function TaskEditForm({initial,onClose,onSaved}:{initial:TaskEditingState;onClose:()=>void;onSaved:()=>void}){
 const [base,setBase]=useState(initial),[draft,setDraft]=useState(()=>content(initial.task)),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[latest,setLatest]=useState<TaskEditingState|null>(null);
 const pending=useRef(false),attempt=useRef({signature:'',id:''});
 const dirty=JSON.stringify(draft)!==JSON.stringify(content(base.task))||!!reason;
 useDraftGuard(dirty,busy);
 const close=()=>{if(!busy&&(!dirty||window.confirm('尚有未保存的任务修改，确定放弃吗？')))onClose();};
 const changed=fields.some(([key])=>draft[key].trim()!==base.task[key]);
 const canSave=base.editable&&changed&&!!draft.name.trim()&&!!draft.note.trim()&&!!draft.dueDate&&!!reason.trim()&&!conflict;
 const checkLatest=async()=>{if(pending.current)return;pending.current=true;setBusy(true);setError('');try{setLatest(await taskEditing.state(base.task.id));}catch(e){setError((e as Error).message);}finally{pending.current=false;setBusy(false);}};
 return <Dialog title="编辑任务" onClose={close} busy={busy}><form className="to-form to-task-editor" onSubmit={async e=>{e.preventDefault();if(pending.current||!canSave)return;pending.current=true;setBusy(true);setError('');const payload={name:draft.name.trim(),note:draft.note.trim(),dueDate:draft.dueDate,reason:reason.trim(),expectedVersion:base.task.version};const signature=JSON.stringify(payload);if(attempt.current.signature!==signature)attempt.current={signature,id:crypto.randomUUID()};try{await taskEditing.save(base.task.id,{...payload,requestId:attempt.current.id});onSaved();}catch(e){setError((e as Error).message);if(e instanceof HttpError&&e.status===409){setConflict(true);setLatest(null);}}finally{pending.current=false;setBusy(false);}}}>
 <p className="to-note">{String(base.task.class||'')} · {base.task.kind==='growth'?'成长任务':'班级事务'} · 当前版本 {base.task.version}。修改保留已有学生提交和审核记录。</p>
 {!base.editable&&<p className="to-error" role="alert">{base.disabledReason}</p>}
 <label>任务名称<input aria-label="编辑任务名称" required maxLength={180} value={draft.name} disabled={busy} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
 <label>截止日期<input aria-label="编辑截止日期" required type="date" value={draft.dueDate} disabled={busy} onChange={e=>setDraft({...draft,dueDate:e.target.value})}/></label>
 <label>任务要求<textarea aria-label="编辑任务要求" required rows={5} maxLength={4000} value={draft.note} disabled={busy} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
 <label>修改原因<textarea aria-label="修改原因" required rows={2} maxLength={1000} placeholder="说明此次修改的原因，仅教师和管理端可见" value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
 {error&&<p role="alert" className="to-error">{error}。未保存内容已保留。</p>}
 {conflict&&<section className="to-edit-conflict" aria-label="版本冲突核对"><h3>核对后再保存</h3><p>先读取最新内容，确认本次草稿需要替换的字段，再采用最新版本继续保存。</p><Button disabled={busy} onClick={()=>void checkLatest()}>核对最新任务</Button>{latest&&<><h4>服务器当前版本 {latest.task.version}</h4>{fields.map(([key,label])=><div key={key}><small>{label}</small><p className="to-preserve">{latest.task[key]}</p></div>)}{!latest.editable?<p role="alert">{latest.disabledReason}。请复制需要保留的草稿后关闭。</p>:<Button disabled={busy} onClick={()=>{setBase(latest);setLatest(null);setConflict(false);setError('');attempt.current={signature:'',id:''};}}>已核对，保留草稿并采用此版本</Button>}</>}</section>}
 <div className="settings-dialog-actions"><Button disabled={busy} onClick={close}>取消编辑</Button><Button primary type="submit" disabled={busy||!canSave}>{busy?'处理中…':'保存修改'}</Button></div>
 </form></Dialog>;
}
