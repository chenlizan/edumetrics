import type { RecordRow } from '../data/mock.ts';
export interface AssessmentPoint { waveId:string; label:string; score:number|null; scores:(number|null)[]; subjects:(number|null)[]; }
export const ASSESSMENT_LABELS = ['2023秋季','2024春季','2024秋季（第1次）','2024秋季（第2次）'];
const finite=(v:unknown):number|null=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
const array=(raw:unknown,size:number):(number|null)[]=>{try {const value=typeof raw==='string'?JSON.parse(raw):raw;return Array.from({length:size},(_,i)=>finite(Array.isArray(value)?value[i]:null));}catch{return Array(size).fill(null);}};
const shift=(values:(number|null)[],amount:number)=>values.map(v=>v===null?null:+Math.max(0,v-amount).toFixed(1));
/** Only seed/migration creates demo history; components never fabricate previous values. */
export function ensureAssessmentHistory(row:RecordRow):void {
  if(row.assessmentHistory) return;
  const score=finite(row.score),previous=finite(row.previous),scores=array(row.scores,6),subjects=array(row.subjects,6);
  const previousScores=row.previousScores!==undefined?array(row.previousScores,6):shift(scores,score!==null&&previous!==null?score-previous:3.1);
  const previousSubjects=array(row.previousSubjects,6);
  row.assessmentHistory=JSON.stringify([
    {waveId:'2023-autumn',label:ASSESSMENT_LABELS[0],score:score===null?null:+Math.max(0,score-12).toFixed(1),scores:shift(scores,12),subjects:shift(previousSubjects,8)},
    {waveId:'2024-spring',label:ASSESSMENT_LABELS[1],score:score===null?null:+Math.max(0,score-8).toFixed(1),scores:shift(scores,8),subjects:shift(previousSubjects,3)},
    {waveId:'2024-autumn-1',label:ASSESSMENT_LABELS[2],score:previous,scores:previousScores,subjects:previousSubjects},
    {waveId:'2024-autumn-2',label:ASSESSMENT_LABELS[3],score,scores,subjects},
  ]);
}
export function assessmentPoints(row:RecordRow|undefined):AssessmentPoint[] {
  if(!row)return [];
  try {const points=JSON.parse(String(row.assessmentHistory||'[]'));if(!Array.isArray(points))return [];return points.filter(p=>p&&typeof p.waveId==='string').map(p=>({waveId:p.waveId,label:String(p.label),score:finite(p.score),scores:array(p.scores,6),subjects:array(p.subjects,6)}));}catch{return [];}
}
export const meanAssessment=(values:unknown[]):number|null=>{const valid=values.map(finite).filter((v):v is number=>v!==null);return valid.length?+(valid.reduce((a,b)=>a+b,0)/valid.length).toFixed(1):null;};
export function changeText(before:unknown,after:unknown):string {const a=finite(before),b=finite(after);if(a===null||b===null)return '—';const delta=+(b-a).toFixed(1);return `${delta>=0?'+':''}${delta.toFixed(1)}`;}
export function previousDimensions(row:RecordRow|undefined):number[] {return (assessmentPoints(row).at(-2)?.scores||Array(6).fill(null)).map(v=>v===null?NaN:v);}
export function assessmentTrend(rows:RecordRow[],kind:'score'|'scores'|'subjects'|'personal'='scores'):number[][] {
  const histories=rows.map(assessmentPoints);
  const dimensions=kind==='score'?1:kind==='personal'?4:6;
  return Array.from({length:dimensions},(_,i)=>ASSESSMENT_LABELS.map((_,wave)=>{
    const values=histories.map(points=>{const p=points[wave];return !p?null:kind==='score'?p.score:kind==='personal'?[p.score,p.scores[1],meanAssessment(p.scores),p.scores[3]][i]:p[kind][i];});
    return meanAssessment(values)??NaN;
  }));
}
export function previousDimensionMeans(rows:RecordRow[]):number[] {return Array.from({length:6},(_,i)=>meanAssessment(rows.map(r=>assessmentPoints(r).at(-2)?.scores[i]))??NaN);}
export function previousAverage(rows:RecordRow[]):number|null {return meanAssessment(rows.map(r=>assessmentPoints(r).at(-2)?.score));}
export function literacyChange(row:RecordRow|undefined):string {const p=assessmentPoints(row),before=p.at(-2)?.scores||[],after=p.at(-1)?.scores||[];const change=meanAssessment(after.map((v,i)=>v===null||before[i]===null||before[i]===undefined?null:v-before[i]!));return changeText(0,change);}

/** Compatibility projection: legacy fields are views of the monitored history. */
export function assessmentRecord(row:RecordRow):RecordRow {
  if(!row.assessmentHistory)return row;
  const points=assessmentPoints(row),current=points.at(-1),previous=points.at(-2);
  return {...row,score:current?.score??'—',previous:previous?.score??'—',scores:JSON.stringify(current?.scores||Array(6).fill(null)),previousScores:JSON.stringify(previous?.scores||Array(6).fill(null)),subjects:JSON.stringify(current?.subjects||Array(6).fill(null)),previousSubjects:JSON.stringify(previous?.subjects||Array(6).fill(null))};
}
