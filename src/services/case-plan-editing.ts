import {request} from './http';
import type {Page} from './http';
export type PlanContent={owner:string;dueDate:string;plan:string};
export type PlanHistory=Page<{id:string;actor:string;reason:string;before:PlanContent;after:PlanContent;version:number;createdAt:string}> & {current:PlanContent & {version:number;status:string};editable:boolean};
export const casePlans={
 history:(id:string,page=1)=>request<PlanHistory>(`/cases/${encodeURIComponent(id)}/plan-history?page=${page}`),
 save:(id:string,body:PlanContent & {reason:string;expectedVersion:number;requestId:string})=>request(`/cases/${encodeURIComponent(id)}/plan`,{method:'PATCH',body:JSON.stringify(body)}),
};
