import {useRef, useState} from 'react';
import {Button, Icon} from '../components/ui';
import {RemoteState, useRemote} from './Settings';
import {studentAttachments as api, fileSize} from '../services/student-attachments';
import type {AttachmentState} from '../services/student-attachments';
import type {PersonalEntry} from '../services/student-portal';
import {HttpError} from '../services/http';

export default function StudentAttachments({entry,disabled,textDirty,onBusy,onDirty,onSaved,onReload}:{entry:PersonalEntry;disabled:boolean;textDirty:boolean;onBusy:(value:boolean)=>void;onDirty:(value:boolean)=>void;onSaved:(state:AttachmentState)=>void;onReload:()=>void}) {
  const remote=useRemote(()=>api.list(entry.id),`${entry.id}:${entry.version}`);
  const [file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[conflict,setConflict]=useState(false);
  const input=useRef<HTMLInputElement>(null),guard=useRef(false),requestId=useRef('');
  const clear=()=>{setFile(null);onDirty(false);if(input.current)input.current.value='';};
  const run=async(action:()=>Promise<void>)=>{if(guard.current||disabled)return;guard.current=true;setBusy(true);onBusy(true);setError('');setNotice('');setConflict(false);try{await action();}catch(e){setError((e as Error).message);setConflict(e instanceof HttpError&&e.status===409);}finally{guard.current=false;setBusy(false);onBusy(false);}};
  const locked=busy||disabled;
  return <section className="sd-attachments" aria-label="私人附件"><div className="sd-attachments-heading"><h3><Icon name="File" size={17}/>私人附件 <small>{remote.data?.items.length??entry.attachmentCount}/5</small></h3><span>仅本人可下载</span></div>
    <p className="sp-note">支持 PNG、JPG、PDF，单个不超过 5 MiB，每条最多 5 个。附件上传、删除会独立保存。</p>
    <RemoteState remote={remote}><div className="sd-attachment-list">{remote.data?.items.map(item=><article key={item.id}><Icon name={item.mediaType.startsWith('image/')?'Image':'FileText'} size={22}/><div><b>{item.filename}</b><small>{fileSize(item.size)} · {new Date(item.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</small></div><button type="button" className="button small" disabled={locked} aria-label={`下载附件 ${item.filename}`} onClick={()=>void run(async()=>{await api.download(entry.id,item);setNotice('附件已开始下载');})}>下载</button><button type="button" className="button small" disabled={locked||textDirty||Boolean(file)} aria-label={`删除附件 ${item.filename}`} onClick={()=>{if(window.confirm(`确定删除附件“${item.filename}”吗？删除后将无法下载。`))void run(async()=>{const result=await api.remove(entry,item.id);onSaved(result);setNotice('附件已删除');});}}>删除</button></article>)}</div>{!remote.data?.items.length&&<p className="sd-no-attachments">暂无附件，可补充活动照片或 PDF 材料。</p>}</RemoteState>
    {textDirty&&<p className="sd-attachment-hint">请先保存正文，再上传或删除附件；当前仍可下载已有文件。</p>}
    <div className="sd-upload-row"><label className={`sd-file-picker ${locked||textDirty?'disabled':''}`}><Icon name="Upload" size={16}/>{file?'重新选择':'选择附件'}<input ref={input} type="file" aria-label="选择私人附件" accept=".png,.jpg,.jpeg,.pdf" disabled={locked||textDirty||!remote.data} onChange={e=>{const next=e.target.files?.[0];if(!next)return;setNotice('');setConflict(false);if(next.size===0||next.size>5*1024*1024||!(/\.(png|jpe?g|pdf)$/i).test(next.name)){setError('请选择非空的PNG、JPG或PDF文件，大小不超过5MiB');e.target.value='';return;}requestId.current=crypto.randomUUID();setFile(next);onDirty(true);setError('');}}/></label>{file&&<><span className="sd-selected-file" title={file.name}>{file.name} · {fileSize(file.size)}</span><Button small disabled={locked} onClick={clear}>取消选择</Button><Button small primary disabled={locked||textDirty||!remote.data} onClick={()=>void run(async()=>{const result=await api.upload(entry,requestId.current,file);clear();onSaved(result);setNotice('附件已上传，仅本人可见');})}>上传附件</Button></>}{busy&&<span role="status">正在处理附件…</span>}</div>
    {error&&<p role="alert" className="sp-error">{error}{file?'；所选文件已保留。':''}</p>}{conflict&&<Button small disabled={locked} onClick={onReload}>载入最新记录</Button>}{notice&&<p className="sp-success" role="status">{notice}</p>}
  </section>;
}
