import {download, params, request} from './http';
import type {Page} from './http';
import type {ArchiveWave} from './studentArchives';
import type {CaseComparison} from './intervention';
export type SchoolCaseFilters={stage:string;grade:string;classId:string;risk:string;topic:string;status:string;q:string};
export const emptySchoolCaseFilters:SchoolCaseFilters={stage:'',grade:'',classId:'',risk:'',topic:'',status:'',q:''};
export type SchoolCase={id:string;studentId:string;name:string;studentNo:string;classId:string;className:string;stage:string;grade:string;risk:string;topic:string;status:string;version:number;owner:string;dueDate:string;hasPlan:boolean};
export type CaseEvent={id:string;action:string;note:string;actor:string;version:number;createdAt:string};
export type SchoolComparison=Omit<CaseComparison,'trend'> & {trend:(Omit<CaseComparison['trend'][number],'region'> & {school:{score:number|null;count:number}})[]};
export type SchoolCaseDetail={case:SchoolCase;plan:string;events:CaseEvent[];comparison:SchoolComparison;school:{id:string;name:string}};
export type SchoolCaseOptions={school:{id:string;name:string};classes:{id:string;name:string;stage:string;grade:string}[];waves:ArchiveWave[];defaultWaveId:string;topics:string[];risks:string[];statuses:string[]};
export const createInterventionApi=(root:string)=>({
 options:()=>request<SchoolCaseOptions>(`${root}/options`),
 list:(f:SchoolCaseFilters,page:number)=>request<Page<SchoolCase> & {asOf:string;summary:{students:number;classes:number;plans:number;review:number;closed:number;closedRate:number|null}}>(`${root}?${params({...f,page})}`),
 detail:(id:string,waveId:string)=>request<SchoolCaseDetail>(`${root}/cases/${encodeURIComponent(id)}?${params({waveId})}`),
 transition:(id:string,input:{action:string;note:string;expectedVersion:number})=>request<{status:string;version:number}>(`${root}/cases/${encodeURIComponent(id)}/transition`,{method:'POST',body:JSON.stringify(input)}),
 export:(f:SchoolCaseFilters,selected:string[])=>download(`${root}/export.csv?${params({...f,selected:selected.join(',')})}`,root==='/teacher-intervention'?'负责班级干预个案.csv':'本校干预个案.csv'),
 report:(f:SchoolCaseFilters)=>download(`${root}/export.html?${params(f)}`,root==='/teacher-intervention'?'教师干预反馈报告.html':'学校干预反馈报告.html'),
});

export const schoolInterventionApi=createInterventionApi('/school-intervention');
export const teacherInterventionApi=createInterventionApi('/teacher-intervention');
