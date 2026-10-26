import {request} from './http';
export type ReviewAction='审核通过'|'退回修改';
export type BatchReviewInput={action:ReviewAction;note:string;expectedTaskVersion:number;requestId:string;targets:{id:string;expectedVersion:number}[]};
export type BatchReviewResult={requestId:string;action:ReviewAction;count:number;items:{id:string;status:string;version:number}[]};
export const reviewTaskBatch=(id:string,body:BatchReviewInput)=>request<BatchReviewResult>(`/tasks/${encodeURIComponent(id)}/reviews/batch`,{method:'POST',body:JSON.stringify(body)});
