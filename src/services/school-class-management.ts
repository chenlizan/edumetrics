import {download,params,request} from './http';
import type {Page} from './http';
import type {ClassManagement,ClassChange} from './class-management';
import type {DailyItem,DailyTrend,HomeworkSummary} from './teacher-classes';
export type SchoolClassOption={id:string;name:string;stage:string;grade:string};
export type SchoolClassOptions={today:string;classes:SchoolClassOption[]};
export type SchoolClassFilters={stage:string;grade:string;classId:string;q:string;recordDate:string};
export type OperationsSummary={classes:number;students:number;recorded:number;present:number;unrecorded:number;attendanceRate:number|null;performanceAverage:number|null;performanceCount:number;grouped:number;seated:number}&HomeworkSummary;
export type SchoolClassOperation=SchoolClassOption&Omit<OperationsSummary,'classes'>&{configured:boolean;updatedAt:string|null};
export type SchoolClassList=Page<SchoolClassOperation>&{summary:OperationsSummary;recordDate:string};
export type SchoolClassConfig=Omit<ClassManagement,'rosterToken'>&{stage:string;grade:string;homework:HomeworkSummary};
export type DayFilters={recordDate:string;q:string;attendance:string};
export type SchoolDailyState=Page<DailyItem>&{classId:string;recordDate:string;version:number;summary:{total:number;recorded:number;present:number;attendanceRate:number|null;performanceAverage:number|null;performanceCount:number}};
const root='/school-class-management';
const classPath=(id:string)=>`${root}/${encodeURIComponent(id)}`;
export const schoolClassManagement={
 options:()=>request<SchoolClassOptions>(root+'/options'),
 list:(f:SchoolClassFilters,page:number)=>request<SchoolClassList>(root+'?'+params({...f,page})),
 exportSummary:(f:SchoolClassFilters)=>download(root+'/export.csv?'+params(f),'学校班级日常摘要.csv'),
 configuration:(id:string)=>request<SchoolClassConfig>(classPath(id)),
 events:(id:string,page:number)=>request<Page<ClassChange>>(classPath(id)+'/events?'+params({page})),
 daily:(id:string,f:DayFilters,page:number)=>request<SchoolDailyState>(classPath(id)+'/daily?'+params({...f,page})),
 exportDaily:(id:string,f:DayFilters)=>download(classPath(id)+'/daily/export.csv?'+params(f),'班级日常记录.csv'),
 trend:(id:string,recordDate:string,days:number)=>request<DailyTrend>(classPath(id)+'/daily/trend?'+params({recordDate,days})),
 exportTrend:(id:string,recordDate:string,days:number)=>download(classPath(id)+'/daily/trend/export.csv?'+params({recordDate,days}),'班级日常趋势.csv'),
};
