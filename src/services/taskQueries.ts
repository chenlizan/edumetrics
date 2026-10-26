import type { RecordRow } from '../data/mock.ts';
export const taskDone=(status:unknown)=>['已通过','已完成','已确认','已结案'].includes(String(status));
export function taskOverdue(row:RecordRow,today:string):boolean {const date=String(row.dueDate||'');const parsed=new Date(`${date}T00:00:00Z`);return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date&&date<today&&!taskDone(row.status);}
export interface TaskQuery {search?:string;kind?:string;status?:string;onlyOverdue?:boolean;}
export function queryTasks(tasks:RecordRow[],today:string,q:TaskQuery={}):RecordRow[] {
  return tasks.filter(t=>(!q.search||t.name.includes(q.search))&&(!q.kind||t.kind===q.kind)&&(!q.status||t.status===q.status)&&(!q.onlyOverdue||taskOverdue(t,today))).sort((a,b)=>Number(taskOverdue(b,today))-Number(taskOverdue(a,today))||Number(b.status==='待审核')-Number(a.status==='待审核')||String(a.dueDate||'9999').localeCompare(String(b.dueDate||'9999'))||a.id.localeCompare(b.id));
}
export function taskBucket(row:RecordRow,today:string):string {return taskDone(row.status)?'已完成':taskOverdue(row,today)?'逾期':row.status==='待审核'?'待审核':row.status==='进行中'||row.status==='跟踪中'?'进行中':'待开始';}
export function taskSummary(rows:RecordRow[],today:string,submissions:RecordRow[]) {const ids=new Set(rows.map(t=>t.id));return {total:rows.length,completed:rows.filter(t=>taskDone(t.status)).length,active:rows.filter(t=>t.status==='进行中').length,overdue:rows.filter(t=>taskOverdue(t,today)).length,pending:submissions.filter(s=>ids.has(String(s.assignmentId))&&s.status==='待审核').length};}
