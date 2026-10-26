import type {SubmissionFile} from './submission-attachments';
import {request} from './http';
import type {Page} from './http';
import type {ReviewAction} from './task-batch-review';
export type ReviewHistoryFilter=''|ReviewAction;
export type ReviewBatchSummary={id:string;createdAt:string;action:ReviewAction;count:number;actor:string;actorSource:'snapshot'|'current'};
export type ReviewBatchDetail=ReviewBatchSummary & {note:string;taskVersion:number;items:{id:string;name:string;studentNo:string;nameSource:'snapshot'|'current';status:string;version:number;submittedVersion:number;attachments?:SubmissionFile[];submittedNote:string|null}[]};
export const taskReviewHistory={
 list:(taskId:string,page:number,action:ReviewHistoryFilter)=>request<Page<ReviewBatchSummary>>(`/tasks/${encodeURIComponent(taskId)}/reviews/batches?page=${page}&action=${encodeURIComponent(action)}`),
 detail:(taskId:string,id:string)=>request<ReviewBatchDetail>(`/tasks/${encodeURIComponent(taskId)}/reviews/batches/${encodeURIComponent(id)}`),
};
