import { download, params, request } from './http';
import type { Page } from './http';
import type { ArchiveWave } from './studentArchives';
import type { Measure, ReportItem } from './analysis';
export type { Measure } from './analysis';
export type AnalysisFilters = {waveId:string;stage:string;grade:string;theme:string;classId:string};
export const emptyAnalysisFilters:AnalysisFilters = {waveId:'',stage:'',grade:'',theme:'overall',classId:''};
export type ClassAnalysis = Measure & {id:string;name:string;className:string;stage:string;grade:string;rank:number|null};
export type StudentAnalysis={id:string;name:string;studentNo:string;className:string;classId:string;risk:string;current:number|null;previous:number|null;delta:number|null};
export type AnalysisData = {students?:StudentAnalysis[];dimensions?:(Measure & {name:string})[];school:{id:string;name:string};filters:AnalysisFilters;wave:ArchiveWave|null;previousWave:ArchiveWave|null;themeName:string;asOf:string;method:string;methodNote:string;minSample:number;summary:Measure & {classes:number;attentionClasses:number;reports:number;monthReports:number};classes:ClassAnalysis[];groups:Record<'stage'|'grade',(Measure & {name:string})[]>;findings:string[]};
export type AnalysisReport = ReportItem & {snapshot:AnalysisData};
export const createAnalysisApi = (root:string) => ({
 options:()=>request<{school:{id:string;name:string};defaultWaveId:string;waves:ArchiveWave[];classes:{id:string;name:string;stage:string;grade:string}[];themes:Record<string,{id:string;name:string}[]>}>(`${root}/options`),
 overview:(f:AnalysisFilters)=>request<AnalysisData>(`${root}?${params(f)}`),
 generate:(f:AnalysisFilters)=>request<AnalysisReport>(`${root}/reports`,{method:'POST',body:JSON.stringify(f)}),
 reports:(f:AnalysisFilters,page:number)=>request<Page<ReportItem>>(`${root}/reports?${params({...f,page})}`),
 report:(id:string)=>request<AnalysisReport>(`${root}/reports/${encodeURIComponent(id)}`),
 export:(f:AnalysisFilters)=>download(`${root}/export.csv?${params(f)}`,'班级分析结果.csv'),
 exportReport:(id:string)=>download(`${root}/reports/${encodeURIComponent(id)}/export.html`,root==='/teacher-analysis'?'教师分析报告.html':'学校分析报告.html'),
});

export const analysisApi=createAnalysisApi('/school-analysis');
export const teacherAnalysisApi=createAnalysisApi('/teacher-analysis');
