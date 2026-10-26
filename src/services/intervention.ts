import {download, params, request} from './http';
import type {ArchiveWave} from './studentArchives';
export type TargetKind='school'|'class'|'student';
export type InterventionFilters={risk:string;schoolId:string;grade:string;classId:string;topic:string;status:string;q:string};
export const emptyInterventionFilters:InterventionFilters={risk:'',schoolId:'',grade:'',classId:'',topic:'',status:'',q:''};
export type TargetRow={id:string;kind:TargetKind;name:string;schoolId:string;school:string;grade:string;classId:string;className:string;risk:string;topics:string[];count:number;status:string;version:number;owner:string;dueDate:string;hasPlan:boolean;outcome:string|null};
export type CaseComparison={wave:ArchiveWave|null;previousWave:ArchiveWave|null;trend:{wave:ArchiveWave;target:{score:number|null;count:number};peers:{score:number|null;count:number};region:{score:number|null;count:number}}[];metrics:{name:string;current:number|null;count:number;pairs:number;before:number|null;after:number|null;delta:number|null}[];method:string};
export type CaseEvaluation={id:string;outcome:string;note:string;version:number;createdAt:string;actor:string;snapshot:CaseComparison};
export type TargetDetail={target:{id:string;kind:TargetKind;name:string;school:string;schoolId:string;grade:string;stage:string;className:string;students:number;count:number;risk:string;topics:string[]};plan:{id:string|null;status:string;version:number;owner:string;dueDate:string;content:string};members:{id:string;name:string;status:string;risk:string;topic:string}[];events:{id:string;action:string;note:string;actor:string;createdAt:string}[];evaluations:CaseEvaluation[];comparison:CaseComparison};
export const interventionApi={
 options:()=>request<{region:string;schools:{id:string;name:string}[];classes:{id:string;name:string;schoolId:string;grade:string;stage:string}[];waves:ArchiveWave[];defaultWaveId:string;topics:string[];risks:string[];statuses:string[]}>('/intervention/options'),
 list:(f:InterventionFilters,kind:TargetKind,page:number)=>request<{items:TargetRow[];total:number;page:number;size:number;counts:Record<TargetKind,number>;asOf:string;summary:{students:number;classes:number;plans:number;coverage:number|null;tracking:number;evaluated:number;effective:number;effectRate:number|null}}>(`/intervention?${params({...f,kind,page})}`),
 detail:(kind:TargetKind,id:string,waveId:string)=>request<TargetDetail>(`/intervention/targets/${kind}/${encodeURIComponent(id)}?${params({waveId})}`),
 transition:(kind:TargetKind,id:string,input:Record<string,unknown>)=>request<{version:number;status:string}>(`/intervention/targets/${kind}/${encodeURIComponent(id)}/transition`,{method:'POST',body:JSON.stringify(input)}),
 evaluate:(kind:TargetKind,id:string,input:Record<string,unknown>)=>request<CaseEvaluation>(`/intervention/targets/${kind}/${encodeURIComponent(id)}/evaluations`,{method:'POST',body:JSON.stringify(input)}),
 examples:()=>request<{items:TargetRow[]}>('/intervention/examples'),
 export:(f:InterventionFilters,kind:TargetKind,selected:string[]=[])=>download(`/intervention/export.csv?${params({...f,kind,selected:selected.join(',')})}`,'干预对象.csv'),
 report:(f:InterventionFilters,kind:TargetKind)=>download(`/intervention/export.html?${params({...f,kind})}`,'区域干预反馈报告.html'),
};
