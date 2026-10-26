import {useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {Button} from '../components/ui';
import {RemoteState,useRemote} from './Settings';
import {submissionAttachments as api} from '../services/submission-attachments';
import type {SubmissionFile,SubmissionFiles} from '../services/submission-attachments';
import {taskAttachmentFileSize as size} from '../services/task-attachments';
import '../workflow-additions.css';

export function SubmissionFileLinks({id,items,actions}:{id:string;items:SubmissionFile[];actions?:(item:SubmissionFile)=>ReactNode}){
 const [error,setError]=useState('');
 return <div className="wf-files">{items.map(item=><div key={item.id}><span>{item.filename} <small>{size(item.size)}</small></span><span className="wf-file-actions"><Button small onClick={()=>{setError('');void api.download(id,item).catch(e=>setError(e.message));}}>下载提交附件</Button>{actions?.(item)}</span></div>)}{error&&<p role="alert" className="settings-error">{error}，请重试</p>}</div>;
}
export function SubmittedFiles({id}:{id:string}){
 const [open,setOpen]=useState(false);
 return <section className="wf-submitted"><Button small onClick={()=>setOpen(v=>!v)}>{open?'收起提交附件':'查看提交附件'}</Button>{open&&<ReadFiles id={id}/>}</section>;
}
function ReadFiles({id}:{id:string}){
 const remote=useRemote(()=>api.list(id),id);
 return <RemoteState remote={remote}>{remote.data&&<><SubmissionFileLinks id={id} items={remote.data.items}/>{!remote.data.items.length&&<p className="wf-note">暂无已提交附件</p>}</>}</RemoteState>;
}
export function SubmissionAttachmentEditor({id,disabled,onVersion,onPending,onBusy}:{id:string;disabled:boolean;onVersion:(version:number)=>void;onPending:(pending:boolean)=>void;onBusy:(busy:boolean)=>void}){
 const remote=useRemote(()=>api.list(id),id),[saved,setSaved]=useState<SubmissionFiles|null>(null),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const attempt=useRef(''),active=useRef(false),input=useRef<HTMLInputElement>(null);
 const data=saved||remote.data;
 const choose=(f:File|null)=>{setFile(f);onPending(!!f);if(!f&&input.current)input.current.value='';};
 const perform=async(fn:()=>Promise<SubmissionFiles>,clear=true)=>{if(active.current)return;active.current=true;setBusy(true);onBusy(true);onPending(true);setError('');try{const result=await fn();setSaved(result);onVersion(result.version);if(clear)choose(null);else onPending(!!file);}catch(e){setError((e as Error).message);onPending(!!file);}finally{active.current=false;setBusy(false);onBusy(false);}};
 return <section className="wf-attachment-editor" aria-label="我的提交附件"><h3>我的提交附件</h3><p className="wf-note">上传后随文字一起提交给教师。每个文件≤5MiB，最多5个；已提交材料会保留在审核历史。</p><RemoteState remote={{...remote,loading:!saved&&remote.loading,error:saved?'':remote.error}}>{data&&<><SubmissionFileLinks id={id} items={data.items} actions={data.editable?item=><Button small disabled={disabled||busy||!!file} onClick={()=>{if(window.confirm('从本次提交移除此附件？已正式提交的历史材料仍保留。'))void perform(()=>api.remove(id,item.id,data.version));}}>移除附件</Button>:undefined}/>{!data.items.length&&<p className="wf-note">尚无附件</p>}{data.editable? <><input ref={input} type="file" aria-label="选择提交附件" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx" disabled={disabled||busy} onChange={e=>{const f=e.target.files?.[0];if(!f)return;if(!f.size||f.size>5*1024*1024||!(/\.(pdf|png|jpe?g|docx?|xlsx?)$/i.test(f.name))){setError('请选择不超过5MiB的PDF、图片、Word或Excel文件');e.target.value='';return;}setError('');attempt.current=crypto.randomUUID();choose(f);}}/>{file&&<div className="wf-actions"><span>{file.name}</span><Button small disabled={disabled||busy} onClick={()=>choose(null)}>取消文件选择</Button><Button small primary disabled={disabled||busy} onClick={()=>void perform(()=>api.upload(id,file,data.version,attempt.current))}>{busy?'上传中…':'上传提交附件'}</Button></div>}</>:<p className="wf-note">当前任务或提交已锁定，附件仅供查看。</p>}</>}</RemoteState>{error&&<div role="alert" className="settings-error">{error}。文字和所选文件已保留。<Button small disabled={busy||disabled} onClick={()=>void perform(()=>api.list(id),false)}>刷新附件状态</Button></div>}</section>;
}
