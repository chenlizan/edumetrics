import { download, params, request } from './http';
import type { Page } from './http';
import type { ArchiveWave } from './studentArchives';
export type AnalysisFilters = {waveId:string;stage:string;theme:string;schoolId:string};
export const emptyAnalysisFilters:AnalysisFilters = {waveId:'',stage:'',theme:'overall',schoolId:''};
export type Measure = {students:number;count:number;missing:number;pairs:number;average:number|null;delta:number|null;dispersion:number|null;attention:number;distribution:number[]|null;suppressed:boolean};
export type SchoolAnalysis = Measure & {id:string;name:string;rank:number|null};
export type AnalysisData = {filters:AnalysisFilters;wave:ArchiveWave|null;previousWave:ArchiveWave|null;region:string;themeName:string;asOf:string;method:string;methodNote:string;minSample:number;summary:Measure & {schools:number;attentionSchools:number;reports:number;monthReports:number};schools:SchoolAnalysis[];groups:Record<'stage'|'grade',(Measure & {name:string})[]>;findings:string[]};
export type ReportItem = {id:string;title:string;createdAt:string;actorId:string};
export type AnalysisReport = ReportItem & {snapshot:AnalysisData};
export const analysisApi = {
 options:()=>request<{region:string;defaultWaveId:string;waves:ArchiveWave[];schools:{id:string;name:string}[];classes:{stage:string;grade:string}[];themes:Record<string,{id:string;name:string}[]>}>('/analysis/options'),
 overview:(f:AnalysisFilters)=>request<AnalysisData>(`/analysis?${params(f)}`),
 generate:(f:AnalysisFilters)=>request<AnalysisReport>('/analysis/reports',{method:'POST',body:JSON.stringify(f)}),
 reports:(f:AnalysisFilters,page:number)=>request<Page<ReportItem>>(`/analysis/reports?${params({...f,page})}`),
 report:(id:string)=>request<AnalysisReport>(`/analysis/reports/${encodeURIComponent(id)}`),
 export:(f:AnalysisFilters)=>download(`/analysis/export.csv?${params(f)}`,'学校分析结果.csv'),
 exportReport:(id:string)=>download(`/analysis/reports/${encodeURIComponent(id)}/export.html`,'区域分析报告.html'),
};
