import { params, request } from './http';
import type { AssessmentPoint, CaseRow } from './live';
export type ArchiveFilters = {schoolId:string;stage:string;grade:string;classId:string;q:string;risk:string;waveId:string};
export const emptyArchiveFilters:ArchiveFilters = {schoolId:'',stage:'',grade:'',classId:'',q:'',risk:'',waveId:''};
export type ArchiveWave = {id:string;name:string;date:string;mode:string;indicatorVersionId:string|null};
export type ArchiveStudent = {id:string;name:string;sid:string;schoolId:string;school:string;classId:string;class:string;grade:string;stage:string;gender:string;risk:string;score:number|null};
type Measure = {score:number|null;scores:(number|null)[];subjects:(number|null)[]};
export type ArchiveDetail = {student:ArchiveStudent;wave:ArchiveWave|null;current:Measure;delta:number|null;ranking:{rank:number|null;count:number};history:(AssessmentPoint & {date:string})[];trend:(AssessmentPoint & {date:string})[];subjects:{name:string;score:number|null;average:number|null;rank:number|null;count:number;delta:number|null}[];dimensions:string[];subjectNames:string[];groups:(Measure & {name:string;count:number;risks:number[]})[];cases:(CaseRow & {type:string;risk:string})[]};
export const studentArchives = {
 options:()=>request<{region:string;schools:{id:string;name:string}[];classes:{id:string;name:string;schoolId:string;grade:string;stage:string}[];waves:ArchiveWave[];defaultWaveId:string}>('/student-archives/options'),
 list:(filters:ArchiveFilters,page:number)=>request<{items:ArchiveStudent[];total:number;page:number;size:number;wave:ArchiveWave|null;asOf:string;summary:{students:number;attention:number;attentionRate:number|null;average:number|null;scoreCount:number;completeRate:number|null}}>(`/student-archives?${params({...filters,page})}`),
 detail:(id:string,waveId:string)=>request<ArchiveDetail>(`/student-archives/${encodeURIComponent(id)}?${params({waveId})}`),
 async export(filters:ArchiveFilters) {
  const response=await fetch(`/api/v1/student-archives/export.csv?${params(filters)}`,{credentials:'same-origin'});
  if(!response.ok) {const error=await response.json().catch(()=>null);throw new Error(error?.detail||'导出失败，请重试');}
  const url=URL.createObjectURL(await response.blob());const link=document.createElement('a');link.href=url;link.download='学生成长档案.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
};
