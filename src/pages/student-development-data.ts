import type {AssessmentPoint} from '../services/live';
export const fixedDimensions = ['思想品德','学业能力','实践创新','身心健康','人文素养','社会责任'];
export type Dimension = {id:string;name:string;score:number|null};
export const scoreText = (n:number|null|undefined) => n == null || !Number.isFinite(n) ? '—' : String(Math.round(n*10)/10);
export function dimensions(point?:AssessmentPoint):Dimension[] {
  if(!point)return [];
  if(point.assessmentMode==='indicators')return (point.indicatorResult?.themes||[]).map(t=>({id:t.id,name:t.name,score:t.score}));
  return fixedDimensions.map((name,i)=>({id:`fixed-${i}`,name,score:point.scores?.[i]??null}));
}
export function scoreChange(current:number|null|undefined,previous:number|null|undefined) {
  if(current==null||previous==null||!Number.isFinite(current)||!Number.isFinite(previous))return '—';
  const delta=Math.round((current-previous)*10)/10;
  return `${delta>0?'+':''}${delta}`;
}
