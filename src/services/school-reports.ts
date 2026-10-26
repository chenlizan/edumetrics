import {download, params, request} from './http';
import type {Page} from './http';
import type {AnalysisFilters} from './school-analysis';
import {analysisApi} from './school-analysis';
export type ReportKind='school-analysis'|'school-intervention-report';
export const reportLabels:Record<ReportKind,string>={'school-analysis':'学校监测分析报告','school-intervention-report':'学生干预跟进报告'};
export type ReportItem={id:string;title:string;createdAt:string;actorId:string;kind:ReportKind};
export type ReportDocument={school:string;subtitle:string;scope:string;asOf:string;method:string;methodNote:string;stats:[string,string|number|null][];columns:string[];rows:(string|number|null)[][];notes:string[]};
export type ReportDetail=ReportItem & {document:ReportDocument};
export type ReportInput={kind:ReportKind;analysis?:AnalysisFilters;intervention?:{stage:string;grade:string;classId:string}};
export const schoolReportsApi={
 options:()=>request<Awaited<ReturnType<typeof analysisApi.options>>>('/school-reports/options'),
 list:(kind:string,q:string,page:number)=>request<Page<ReportItem>&{summary:Record<ReportKind,number>}>(`/school-reports?${params({kind,q,page})}`),
 detail:(id:string)=>request<ReportDetail>(`/school-reports/${encodeURIComponent(id)}`),
 create:(input:ReportInput)=>request<ReportDetail>('/school-reports',{method:'POST',body:JSON.stringify(input)}),
 export:(id:string,format:'html'|'csv')=>download(`/school-reports/${encodeURIComponent(id)}/export.${format}`,`学校报告.${format}`),
};
