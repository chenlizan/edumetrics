import {request} from './http';
import type {Page} from './http';

export type RecordContent = {kind:'comment'|'followup';occurredOn:string;dueDate:string|null;body:string};
export type GrowthRecord = Omit<RecordContent,'body'> & {
 id:string;studentId:string;body?:string;result?:string;state:'active'|'withdrawn';progress:'open'|'done';withdrawalReason?:string;
 version:number;author:string;authorId:string;createdAt:string;updatedAt:string;overdue:boolean;
 canEdit:boolean;canComplete:boolean;canWithdraw:boolean;canViewHistory:boolean;
};
export type RecordSummary = {total:number;comments:number;followups:number;open:number;done:number;latestDate:string|null;latest?:GrowthRecord|null};
export type RecordEvent = {id:string;action:string;reason:string;version:number;actor:string;createdAt:string;snapshot:GrowthRecord};
const root='/student-records';
const send=<T>(path:string,method:string,body:unknown)=>request<T>(root+path,{method,body:JSON.stringify(body)});
export const studentRecords={
 summary:(id:string)=>request<RecordSummary>(`${root}/students/${id}/summary`),
 list:(id:string,page:number)=>request<Page<GrowthRecord>>(`${root}/students/${id}?page=${page}`),
 detail:(id:string)=>request<GrowthRecord>(`${root}/${id}`),
 history:(id:string,page:number)=>request<Page<RecordEvent>>(`${root}/${id}/history?page=${page}`),
 create:(id:string,body:RecordContent & {requestId:string})=>send<GrowthRecord>(`/students/${id}`,'POST',body),
 edit:(id:string,body:RecordContent & {expectedVersion:number;reason:string})=>send<GrowthRecord>(`/${id}`,'PATCH',body),
 complete:(id:string,body:{expectedVersion:number;result:string})=>send<GrowthRecord>(`/${id}/complete`,'POST',body),
 withdraw:(id:string,body:{expectedVersion:number;reason:string})=>send<GrowthRecord>(`/${id}/withdraw`,'POST',body),
};
