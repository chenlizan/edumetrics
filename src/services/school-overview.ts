import {params,request} from './http';
import type {DashboardData,DashboardMeasure,DashboardTheme,DashboardWave,DashboardPage} from './bureau-dashboard';
export type SchoolFilters={waveId:string;stage:string;grade:string;theme:string;q:string;classId?:string};
export type SchoolOptions={school:{id:string;name:string};classes:{id:string;name:string;stage:string;grade:string}[];waves:(DashboardWave&{academicYear:string})[];defaultWaveId:string;themes:Record<string,DashboardTheme[]>};
export type SchoolGrade=DashboardMeasure&{id:string;name:string;stage:string;previous:number|null};
export type SchoolClass=DashboardMeasure&{id:string;name:string;stage:string;grade:string};
export type SchoolRiskStudent={id:string;name:string;studentNo:string;className:string;risk:string};
export type SchoolOverviewData=Pick<DashboardData,'asOf'|'wave'|'previousWave'|'themes'|'themeName'|'method'|'minSample'|'trend'|'radar'>&{school:{id:string;name:string};filters:SchoolFilters;summary:DashboardMeasure&{classes:number;completed:number;completionRate:number|null};grades:SchoolGrade[];heat:{id:string;name:string;stage:string;grade:string;values:(DashboardTheme&DashboardMeasure)[]}[];risks:{classes:SchoolClass[];students:SchoolRiskStudent[]}};
export type SchoolWork={id:string;title:string;category:string;status:string;date:string;deadline:string;body:string;href:string;overdue?:boolean};
export const schoolOverviewApi={
 options:()=>request<SchoolOptions>('/school-overview/options'),
 overview:(f:SchoolFilters)=>request<SchoolOverviewData>('/school-overview?'+params(f)),
 work:(view:'activity'|'todo',category:string,page:number)=>request<DashboardPage<SchoolWork>&{allTotal:number;counts:Record<string,number>}>('/school-overview/work?'+params({view,category,page,size:4})),
};
