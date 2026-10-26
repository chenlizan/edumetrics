import {HttpError, request} from './http';
import type {PersonalEntry} from './student-portal';
export type PrivateAttachment = {id:string;filename:string;mediaType:string;size:number;createdAt:string};
export type AttachmentState = {entry:PersonalEntry;items:PrivateAttachment[];limits:{maxFileBytes:number;maxFiles:number;maxAccountBytes:number}};
const path=(entryId:string)=>`/student-portal/entries/${encodeURIComponent(entryId)}/attachments`;
export const studentAttachments = {
  list:(entryId:string)=>request<AttachmentState>(path(entryId)),
  upload:(entry:PersonalEntry,id:string,file:File)=>{
    const body=new FormData();body.set('id',id);body.set('expectedVersion',String(entry.version));body.set('file',file);
    return request<AttachmentState>(path(entry.id),{method:'POST',body});
  },
  remove:(entry:PersonalEntry,id:string)=>request<AttachmentState>(`${path(entry.id)}/${encodeURIComponent(id)}?expectedVersion=${entry.version}`,{method:'DELETE'}),
  download:async(entryId:string,file:PrivateAttachment)=>{
    let response:Response;
    try {response=await fetch(`/api/v1${path(entryId)}/${encodeURIComponent(file.id)}/download`,{credentials:'same-origin'});}
    catch {throw new Error('无法连接服务器，请稍后重试下载');}
    if(!response.ok){
      if(response.status===401)window.dispatchEvent(new Event('edumetrics:session-expired'));
      const data=await response.json().catch(()=>null);
      throw new HttpError(response.status,typeof data?.detail==='string'?data.detail:'附件下载失败，请刷新后重试');
    }
    const blob=await response.blob();
    const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=file.filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  },
};
export const fileSize=(size:number)=>size<1024?`${size} B`:size<1024*1024?`${(size/1024).toFixed(1)} KiB`:`${(size/1024/1024).toFixed(1)} MiB`;
