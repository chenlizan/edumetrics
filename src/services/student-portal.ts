import {params, request} from './http';
import type {Page} from './http';
import type {AssessmentPoint, SubmissionRow, TaskRow} from './live';

export const taskStates = ['待开始', '进行中', '待审核', '已退回', '已通过'];
export const actionableStates = ['待开始', '进行中', '已退回'];
export type PersonalTask = {id: string; name: string; dueDate: string; status: string; version: number; overdue: boolean};
export type StudentOverview = {
  student: {id: string; name: string; studentNo: string; school: string; grade: string; className: string};
  history: (AssessmentPoint & {date: string})[];
  today: string;
  tasks: {total: number; counts: Record<string, number>; overdue: number; recent: PersonalTask[]};
  unread: number;
};
export type StudentContact = {threadId: string | null; teacherName: string | null; unread: number; canCreate: boolean; reason: string; teacherCount: number};
export const studentPortal = {
  overview: () => request<StudentOverview>('/student-portal/overview'),
  tasks: (q: string, status: string, overdue: boolean, page: number) => request<Page<PersonalTask>>(`/student-portal/tasks?${params({q,status,overdue:overdue?'true':'false',page,size:8})}`),
  task: (id: string) => request<{task: TaskRow; submission: SubmissionRow}>(`/student-portal/tasks/${encodeURIComponent(id)}`),
  contact: () => request<StudentContact>('/student-portal/contact'),
};
export const sameAssessment = (a: AssessmentPoint, b: AssessmentPoint) =>
  (a.assessmentMode || 'fixed') === (b.assessmentMode || 'fixed') && (a.indicatorVersionId || '') === (b.indicatorVersionId || '');

export const growthCategories = ['思想品德','学业能力','实践创新','身心健康','人文素养','社会责任','其他'];
export type PersonalEntryFields = {kind:'reflection'|'activity';title:string;occurredOn:string;category:string;body:string};
export type PersonalEntry = PersonalEntryFields & {id:string;version:number;createdAt:string;updatedAt:string;attachmentCount:number};
export type EntryPage = Page<PersonalEntry> & {counts:Record<string,number>;today:string};
export const personalEntries = {
  list: (kind:string,q:string,page:number) => request<EntryPage>(`/student-portal/entries?${params({kind,q,page,size:8})}`),
  detail: (id:string) => request<PersonalEntry>(`/student-portal/entries/${encodeURIComponent(id)}`),
  create: (id:string,data:PersonalEntryFields) => request<PersonalEntry>('/student-portal/entries',{method:'POST',body:JSON.stringify({id,...data})}),
  update: (entry:PersonalEntry,data:PersonalEntryFields) => request<PersonalEntry>(`/student-portal/entries/${encodeURIComponent(entry.id)}`,{method:'PATCH',body:JSON.stringify({...data,expectedVersion:entry.version})}),
  remove: (entry:PersonalEntry) => request<{deleted:boolean}>(`/student-portal/entries/${encodeURIComponent(entry.id)}?expectedVersion=${entry.version}`,{method:'DELETE'}),
};
