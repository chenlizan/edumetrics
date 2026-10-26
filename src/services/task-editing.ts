import {request} from './http';
import type {TaskRow} from './live';
export type TaskContent={name:string;note:string;dueDate:string};
export type TaskEditEvent={id:string;actor:string;reason:string;before:TaskContent;after:TaskContent;version:number;createdAt:string};
export type TaskEditingState={task:TaskRow;editable:boolean;disabledReason:string;items:TaskEditEvent[];total:number;page:number;size:number};
export const taskEditing={
 state:(id:string,page=1)=>request<TaskEditingState>(`/tasks/${encodeURIComponent(id)}/editing?page=${page}`),
 save:(id:string,body:TaskContent & {reason:string;expectedVersion:number;requestId:string})=>request<{task:TaskRow;savedVersion:number}>(`/tasks/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify(body)}),
};
