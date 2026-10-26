import {download,params,request} from './http';
export type DashboardFilters={stage:string;grade:string;schoolId:string;waveId:string;theme:string;q:string};
export const dashboardDefaults:DashboardFilters={stage:'',grade:'',schoolId:'',waveId:'',theme:'overall',q:''};
export type DashboardMeasure={students:number;count:number;missing:number;average:number|null;pairs:number;delta:number|null;attention:number;attentionRate:number|null;distribution:number[]|null};
export type DashboardTheme={id:string;name:string};
export type DashboardWave={id:string;name:string;date:string;mode:string;indicatorVersionId:string|null};
export type DashboardSchool=DashboardMeasure&{id:string;name:string;stages:string[]};
export type DashboardRisk={id:string;name:string;schoolId:string;school:string;kind:'school'|'class';students:number;count:number;rate:number};
export type DashboardData={region:string;asOf:string;filters:DashboardFilters;wave:DashboardWave|null;previousWave:DashboardWave|null;themes:DashboardTheme[];themeName:string;minSample:number;method:string;summary:DashboardMeasure&{schools:number;completed:number;completionRate:number|null};schools:DashboardSchool[];schoolsByStage:Record<string,DashboardSchool[]>;trend:{wave:DashboardWave;values:(DashboardTheme&DashboardMeasure)[]}[];radar:(DashboardTheme&{current:DashboardMeasure;region:DashboardMeasure;previous:DashboardMeasure})[];heat:{id:string;stage:string;grade:string;values:(DashboardTheme&DashboardMeasure)[]}[];risks:Record<'school'|'class',DashboardRisk[]>;geography:{available:boolean;reason:string}};
export type DashboardOptions={region:string;schools:{id:string;name:string}[];classes:{id:string;name:string;schoolId:string;grade:string;stage:string}[];waves:DashboardWave[];defaultWaveId:string;themes:Record<string,DashboardTheme[]>};
export type DashboardActivity={id:string;kind:string;title:string;createdAt:string;status:string;category:string};
export type DashboardActivityDetail=DashboardActivity&{body:string;targetId:string;page:string;href:string;download:string};
export type DashboardReminder={id:string;kind:string;title:string;deadline:string;body:string;href:string};
export type DashboardPage<T>={items:T[];total:number;page:number;size:number};
export const dashboardApi={
 options:()=>request<DashboardOptions>('/bureau-dashboard/options'),
 overview:(f:DashboardFilters)=>request<DashboardData>(`/bureau-dashboard?${params(f)}`),
 activity:(category='',page=1,size=4)=>request<DashboardPage<DashboardActivity>&{counts:Record<string,number>}>(`/bureau-dashboard/activity?${params({category,page,size})}`),
 activityDetail:(kind:string,id:string)=>request<DashboardActivityDetail>(`/bureau-dashboard/activity/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`),
 reminders:(page=1,size=4)=>request<DashboardPage<DashboardReminder>&{asOf:string;announcementAvailable:boolean}>(`/bureau-dashboard/reminders?${params({page,size})}`),
 reminder:(kind:string,id:string)=>request<DashboardReminder>(`/bureau-dashboard/reminders/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`),
 html:(f:DashboardFilters)=>download(`/bureau-dashboard/export.html?${params(f)}`,'区域学生发展监测报告.html'),
 csv:(f:DashboardFilters)=>download(`/bureau-dashboard/export.csv?${params(f)}`,'驾驶舱学校统计.csv'),
 report:(path:string)=>download(path,'区域分析报告.html'),
};
