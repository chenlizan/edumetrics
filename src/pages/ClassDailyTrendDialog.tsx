import {Button} from '../components/ui';
import {classDailyApi} from '../services/teacher-classes';
import {Dialog,RemoteState,useRemote} from './Settings';
import '../class-management.css';

const fmt=(value:number|null)=>value==null?'—':String(value);

export default function ClassDailyTrendDialog({classId,className,onClose}:{classId:string;className:string;onClose:()=>void}){
 const remote=useRemote(()=>classDailyApi.trend(classId,14),classId);
 const exportTrend=async()=>{try{await classDailyApi.export(classId,31)}catch{/* download errors remain visible through browser feedback */}};
 return <Dialog title={`${className} · 出勤与课堂表现趋势`} onClose={onClose}><div className="cm-dialog cm-daily-trend">
  <div className="cm-toolbar"><p className="cm-muted">最近14天 · 空白日期表示当天没有记录</p><Button small icon="Download" onClick={()=>void exportTrend()}>导出近31天 CSV</Button></div>
  <RemoteState remote={remote}>{remote.data&&<><div className="cm-table-scroll"><table><thead><tr><th>日期</th><th>已记录出勤</th><th>出勤率</th><th>课堂表现均分</th><th>评分数</th></tr></thead><tbody>{remote.data.items.map(row=><tr key={row.recordDate}><td>{row.recordDate}</td><td>{row.recorded || '—'}</td><td>{row.attendanceRate==null?'—':`${row.attendanceRate}%`}</td><td>{fmt(row.performanceAverage)}</td><td>{row.performanceCount || '—'}</td></tr>)}</tbody></table></div><p className="cm-muted">统计范围：{remote.data.startDate} 至 {remote.data.endDate}。出勤率不把未记录纳入分母，课堂表现按已填写评分计算。</p></>}</RemoteState>
  <div className="cm-footer"><Button onClick={onClose}>关闭</Button></div>
 </div></Dialog>;
}
