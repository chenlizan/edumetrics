import {useEffect,useState} from 'react';
import {Button} from '../components/ui';
import {classDailyApi} from '../services/teacher-classes';
import type {DailyItem,DailyState} from '../services/teacher-classes';
import {Dialog,RemoteState,useRemote} from './Settings';
import '../class-management.css';

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const errorText=(e:unknown)=>e instanceof Error?e.message:'保存失败，请重试';
const attendance=['出勤','迟到','请假','缺勤','未记录'] as const;

export default function ClassDailyDialog({classId,className,onClose,onSaved}:{classId:string;className:string;onClose:()=>void;onSaved:(state:DailyState)=>void}){
 const [recordDate,setRecordDate]=useState(today),[draft,setDraft]=useState<DailyItem[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const remote=useRemote(()=>classDailyApi.get(classId,recordDate),`${classId}/${recordDate}`);
 useEffect(()=>{if(remote.data)setDraft(remote.data.items)},[remote.data]);
 const change=(id:string,patch:Partial<DailyItem>)=>setDraft(items=>items.map(item=>item.studentId===id?{...item,...patch}:item));
 const save=async()=>{if(!remote.data||busy)return;setBusy(true);setError('');try{const state=await classDailyApi.save(classId,{recordDate,expectedVersion:remote.data.version,rosterToken:remote.data.rosterToken,requestId:crypto.randomUUID(),records:draft.map(({studentId,attendance,performance,note})=>({studentId,attendance,performance,note}))});onSaved(state)}catch(e){setError(errorText(e))}finally{setBusy(false)}};
 return <Dialog title={`${className} · 出勤与课堂表现`} busy={busy} onClose={onClose}><div className="cm-dialog cm-daily">
  <div className="cm-toolbar"><label>记录日期<input aria-label="记录日期" type="date" max={today()} value={recordDate} onChange={e=>{setRecordDate(e.target.value);setError('')}}/></label><span className="cm-muted">当前日期版本 {remote.data?.version??'—'} · 仅当前负责教师可维护</span></div>
  {error&&<p className="settings-error" role="alert">{error}</p>}
  <RemoteState remote={remote}>{remote.data&&<><p className="cm-note">本日可记录出勤状态与课堂表现（1–5分）。未记录的学生不进入出勤率分母；保存覆盖本班当天记录。</p><div className="cm-table-scroll"><table><thead><tr><th>学生</th><th>出勤状态</th><th>课堂表现</th><th>备注</th></tr></thead><tbody>{draft.map(item=><tr key={item.studentId}><td>{item.name}<small>{item.studentNo}</small></td><td><select aria-label={`学生${item.name}出勤`} value={item.attendance} onChange={e=>change(item.studentId,{attendance:e.target.value as DailyItem['attendance']})}>{attendance.map(v=><option key={v}>{v}</option>)}</select></td><td><select aria-label={`学生${item.name}课堂表现`} value={item.performance??''} onChange={e=>change(item.studentId,{performance:e.target.value?Number(e.target.value):null})}><option value="">未记录</option>{[1,2,3,4,5].map(v=><option key={v} value={v}>{v} 分</option>)}</select></td><td><input aria-label={`学生${item.name}课堂表现备注`} maxLength={300} value={item.note} onChange={e=>change(item.studentId,{note:e.target.value})} placeholder="可选"/></td></tr>)}</tbody></table>{!draft.length&&<p className="cm-empty">当前班级暂无学生</p>}</div><p className="cm-muted">当前摘要：已记录 {remote.data.summary.recorded} 人 · 出勤率 {remote.data.summary.attendanceRate==null?'—':`${remote.data.summary.attendanceRate}%`} · 课堂表现 {remote.data.summary.performanceAverage==null?'—':`${remote.data.summary.performanceAverage}/5`}</p></>}</RemoteState>
  <div className="cm-footer"><Button disabled={busy} onClick={onClose}>取消</Button><Button primary disabled={busy||!remote.data} onClick={()=>void save()}>{busy?'正在保存…':'保存当天记录'}</Button></div>
 </div></Dialog>;
}
