import {download,params,request} from './http';
import type {Page} from './http';
import type {DashboardData,DashboardMeasure,DashboardWave} from './bureau-dashboard';
import type {TeacherOptions} from './teacher-workbench';
export type ClassFilters={classId:string;waveId:string};
export type RosterFilters=ClassFilters&{q:string;risk:string;groupId?:string};
export type ClassStudent={id:string;name:string;studentNo:string;gender:string|null;risk:string;groupId:string|null;groupName:string|null;seatNo:number|null;seatLabel:string|null};
export type ClassDetail=ClassStudent&{className:string;wave:DashboardWave|null;score:number|null;themes:{id:string;name:string;score:number|null}[]};
export type DailyItem={studentId:string;name:string;studentNo:string;attendance:'出勤'|'迟到'|'请假'|'缺勤'|'未记录';performance:number|null;note:string};
export type DailyRecordInput=Pick<DailyItem,'studentId'|'attendance'|'performance'|'note'>;
export type DailySummary={startDate:string|null;endDate:string|null;days:number;recordedDays:number;recorded:number;present:number;attendanceRate:number|null;performanceAverage:number|null;performanceCount:number};
export type DailyState={classId:string;recordDate:string;version:number;rosterToken:string;items:DailyItem[];summary:DailySummary};
export type DailyTrendItem={recordDate:string;recorded:number;attendanceRate:number|null;performanceAverage:number|null;performanceCount:number};
export type DailyTrend={startDate:string;endDate:string;days:number;items:DailyTrendItem[]};
export type HomeworkSummary={taskCount:number;targetCount:number;submittedCount:number;completionRate:number|null};
export type ClassOverview=Pick<DashboardData,'asOf'|'wave'|'previousWave'|'themes'|'trend'|'method'>&{classroom:TeacherOptions['classes'][number]|null;teacher:string;summary:DashboardMeasure&{male:number;female:number;unknownGender:number};daily:DailySummary;homework:HomeworkSummary;risks:{name:string;count:number}[]};
export const teacherClassesApi={
 options:()=>request<TeacherOptions>('/teacher-classes/options'),
 overview:(f:ClassFilters)=>request<ClassOverview>('/teacher-classes?'+params(f)),
 students:(f:RosterFilters,page:number,size:number)=>request<Page<ClassStudent>>('/teacher-classes/students?'+params({...f,page,size})),
 detail:(id:string,f:ClassFilters)=>request<ClassDetail>('/teacher-classes/students/'+encodeURIComponent(id)+'?'+params(f)),
 export:(f:RosterFilters)=>download('/teacher-classes/export.csv?'+params(f),'班级学生名册.csv'),
};
export const classDailyApi={
  get:(classId:string,recordDate:string)=>request<DailyState>(`/class-management/${encodeURIComponent(classId)}/daily?recordDate=${encodeURIComponent(recordDate)}`),
  trend:(classId:string,days=14)=>request<DailyTrend>(`/class-management/${encodeURIComponent(classId)}/daily/trend?days=${days}`),
  export:(classId:string,days=31)=>download(`/class-management/${encodeURIComponent(classId)}/daily/export.csv?days=${days}`,'班级出勤课堂表现趋势.csv'),
  save:(classId:string,payload:{recordDate:string;expectedVersion:number;rosterToken:string;requestId:string;records:DailyRecordInput[]})=>request<DailyState>(`/class-management/${encodeURIComponent(classId)}/daily`,{method:'PUT',body:JSON.stringify(payload)}),
};
