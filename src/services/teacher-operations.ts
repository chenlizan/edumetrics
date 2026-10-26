import {download,params,request} from './http';
import type {Page} from './http';
import type {TaskRow} from './live';
export type TaskFilters={classId:string;q:string;kind:string;status:string;overdue:string;start:string;end:string};
export const emptyTaskFilters:TaskFilters={classId:'',q:'',kind:'',status:'',overdue:'false',start:'',end:''};
export type TeacherTask=TaskRow & {collectionId:string|null;class:string;owner:string;displayStatus:string;submissionCount:number;approved:number;pending:number;actionable:boolean;overdue:boolean};
export type ThreadFilters={classId:string;q:string;read:string;start:string;end:string};
export const emptyThreadFilters:ThreadFilters={classId:'',q:'',read:'',start:'',end:''};
export type TeacherThread={id:string;studentId:string;name:string;studentNo:string;className:string;unread:number;count:number;lastMessage:string;lastAt:string|null};
export type Contact={id:string;name:string;studentNo:string;className:string};
const query=(f:object)=>params(Object.fromEntries(Object.entries(f).filter(([,v])=>v!=='')));
export const teacherOperations={
 tasks:(f:TaskFilters,page:number)=>request<Page<TeacherTask> & {summary:{today:number;week:number;done:number;overdue:number;review:number};week:{date:string;items:{id:string;name:string;status:string;kind:string;classId:string;collectionId:string|null}[]}[];asOf:string}>(`/teacher-operations/tasks?${query({...f,page})}`),
 exportTasks:(f:TaskFilters)=>download(`/teacher-operations/tasks/export.csv?${query(f)}`,'教师任务.csv'),
 threads:(f:ThreadFilters,page:number)=>request<Page<TeacherThread> & {summary:{threads:number;messages:number;unread:number;unreadThreads:number;month:number}}>(`/teacher-operations/threads?${query({...f,page})}`),
 contacts:(classId:string,q:string,page:number)=>request<Page<Contact>>(`/teacher-operations/contacts?${query({classId,q,page})}`),
};
