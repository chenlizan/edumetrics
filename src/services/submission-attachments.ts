import {download,request} from './http';
import type {TaskAttachment} from './task-attachments';
export type SubmissionFile=TaskAttachment;
export type SubmissionFiles={submissionId:string;version:number;status:string;editable:boolean;items:SubmissionFile[]};
const root=(id:string)=>`/submissions/${encodeURIComponent(id)}/attachments`;
export const submissionAttachments={
 list:(id:string)=>request<SubmissionFiles>(root(id)),
 upload:(id:string,file:File,expectedVersion:number,requestId:string)=>{const body=new FormData();body.append('file',file);body.append('id',requestId);body.append('expectedVersion',String(expectedVersion));return request<SubmissionFiles>(root(id),{method:'POST',body});},
 remove:(id:string,fileId:string,version:number)=>request<SubmissionFiles>(`${root(id)}/${encodeURIComponent(fileId)}?expectedVersion=${version}`,{method:'DELETE'}),
 download:(id:string,file:SubmissionFile)=>download(`${root(id)}/${encodeURIComponent(file.id)}/download`,file.filename),
};
