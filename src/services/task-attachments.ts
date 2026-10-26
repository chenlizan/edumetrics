import {download,request} from './http';

export type TaskAttachment={id:string;filename:string;mediaType:string;size:number;createdAt:string};
export type TaskAttachmentState={taskId:string;taskVersion:number;items:TaskAttachment[];limits:{maxFileBytes:number;maxFiles:number;maxTaskBytes:number}};

export const taskAttachments={
  list:(taskId:string)=>request<TaskAttachmentState>(`/tasks/${encodeURIComponent(taskId)}/attachments`),
  upload:(taskId:string,file:File,expectedVersion:number,requestId:string)=>{
    const body=new FormData();body.append('id',requestId);body.append('expectedVersion',String(expectedVersion));body.append('file',file);
    return request<TaskAttachmentState>(`/tasks/${encodeURIComponent(taskId)}/attachments`,{method:'POST',body});
  },
  remove:(taskId:string,attachmentId:string,expectedVersion:number)=>request<TaskAttachmentState>(`/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}?expectedVersion=${expectedVersion}`,{method:'DELETE'}),
  download:(taskId:string,item:TaskAttachment)=>download(`/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(item.id)}/download`,item.filename),
};

export const taskAttachmentFileSize=(bytes:number)=>bytes>=1024*1024?`${(bytes/1024/1024).toFixed(1)} MiB`:`${Math.max(1,Math.round(bytes/1024))} KiB`;
