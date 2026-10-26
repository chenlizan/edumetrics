import {SubmittedFiles} from './SubmissionAttachments';
import {useRef,useState} from 'react';
import {Badge,Button} from '../components/ui';
import {Dialog} from './Settings';
import {HttpError} from '../services/http';
import type {SubmissionRow,TaskRow} from '../services/live';
import {reviewTaskBatch} from '../services/task-batch-review';
import type {ReviewAction,BatchReviewResult} from '../services/task-batch-review';

export function TaskBatchReview({task,targets,action,note,setNote,busy,setBusy,onBack,onRefresh,onSaved}:{task:TaskRow;targets:SubmissionRow[];action:ReviewAction;note:string;setNote:(v:string)=>void;busy:boolean;setBusy:(v:boolean)=>void;onBack:()=>void;onRefresh:()=>void;onSaved:(result:BatchReviewResult)=>void}){
 const [confirmed,setConfirmed]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
 const pending=useRef(false),attempt=useRef({signature:'',id:''});
 const label=action==='审核通过'?'批量通过':'批量退回';
 return <Dialog title={`${label} · ${targets.length} 份成长记录`} onClose={onBack} busy={busy}><form className="to-form to-batch-review" onSubmit={async e=>{e.preventDefault();if(pending.current||!confirmed||!note.trim()||conflict)return;pending.current=true;setBusy(true);setError('');const payload={action,note:note.trim(),expectedTaskVersion:task.version,targets:targets.map(row=>({id:row.id,expectedVersion:row.version}))};const signature=JSON.stringify(payload);if(attempt.current.signature!==signature)attempt.current={signature,id:crypto.randomUUID()};try{onSaved(await reviewTaskBatch(task.id,{...payload,requestId:attempt.current.id}));}catch(e){setError((e as Error).message);if(e instanceof HttpError&&[403,404,409,422].includes(e.status))setConflict(true);}finally{pending.current=false;setBusy(false);}}}>
 <p className="to-note">{task.name} · {String(task.class||'')}<br/>请逐条核对所选内容。审核说明将向对应学生显示；任一记录变化时本批均不处理。</p>
 <div className="to-batch-targets" aria-label="本批审核记录">{targets.map(row=><article key={row.id}><header><b>{row.name}</b><Badge>{row.status}</Badge><small>版本 {row.version}</small></header><p className="to-preserve">{row.note||'暂无提交内容'}</p><SubmittedFiles id={row.id}/></article>)}</div>
 <label>统一审核说明<textarea aria-label="统一审核说明" required maxLength={4000} rows={3} value={note} disabled={busy} placeholder={action==='审核通过'?'请填写这些记录共同满足的要求与审核依据':'请说明这些记录共同需要补充或修改的内容'} onChange={e=>setNote(e.target.value)}/></label>
 <label className="to-batch-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>我已逐条核对所选 {targets.length} 份记录，确认统一{action==='审核通过'?'通过':'退回'}</label>
 {error&&<p className="to-error" role="alert">{error}。名单和说明已保留。</p>}{conflict&&<Button disabled={busy} onClick={onRefresh}>刷新并重新选择</Button>}
 <div className="settings-dialog-actions"><Button disabled={busy} onClick={onBack}>返回选择</Button><Button primary type="submit" disabled={busy||!confirmed||!note.trim()||conflict}>{busy?'处理中…':`确认${label} ${targets.length} 份`}</Button></div>
 </form></Dialog>;
}
