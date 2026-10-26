import {useEffect,useMemo,useState} from 'react';
import {Button,Metrics} from '../components/ui';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {SeatGrid} from './ClassManagement';
import {schoolClassManagement as api} from '../services/school-class-management';
import type {DayFilters,SchoolClassConfig,SchoolClassFilters,SchoolClassOptions} from '../services/school-class-management';
import '../school-class-management.css';

const fmt=(value:number|null|undefined,suffix='')=>value==null?'—':`${value}${suffix}`;
const message=(error:unknown)=>error instanceof Error?error.message:'读取失败，请重试';
const labels={profile:'班级资料',groups:'学习分组',seats:'座位编排',daily:'出勤与课堂表现',trend:'日常趋势',history:'维护记录'};
type Tab=keyof typeof labels;

function ExportButton({onExport,label}:{onExport:()=>Promise<void>;label:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <div className="scmg-export"><Button small icon="Download" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await onExport()}catch(e){setError(message(e))}finally{setBusy(false)}}}>{busy?'导出中…':label}</Button>{error&&<p role="alert" className="settings-error">{error}，可再次点击导出重试。</p>}</div>;
}

export default function SchoolClassManagement(){
 const remote=useRemote(api.options,'school-class-management-options');
 return <RemoteState remote={remote}>{remote.data&&<Operations options={remote.data}/>}</RemoteState>;
}

function Operations({options}:{options:SchoolClassOptions}){
 const defaults:SchoolClassFilters={stage:'',grade:'',classId:'',q:'',recordDate:options.today};
 const [draft,setDraft]=useState(defaults),[filters,setFilters]=useState(defaults),[page,setPage]=useState(1),[revision,setRevision]=useState(0),[selected,setSelected]=useState('');
 useEffect(()=>{const search=(event:Event)=>{const q=String((event as CustomEvent).detail);setDraft(f=>({...f,stage:'',grade:'',classId:'',q}));setFilters(f=>({...f,stage:'',grade:'',classId:'',q}));setPage(1);setSelected('');};addEventListener('edumetrics:school-class-search',search);return()=>removeEventListener('edumetrics:school-class-search',search)},[]);
 const remote=useRemote(()=>api.list(filters,page),JSON.stringify([filters,page,revision]));
 const classes=options.classes.filter(c=>(!draft.stage||c.stage===draft.stage)&&(!draft.grade||c.grade===draft.grade));
 const stages=[...new Set(options.classes.map(c=>c.stage))],grades=[...new Set(options.classes.filter(c=>!draft.stage||c.stage===draft.stage).map(c=>c.grade))];
 const commit=(next:SchoolClassFilters)=>{setDraft(next);setFilters(next);setPage(1);setSelected('');};
 const s=remote.data?.summary;
 return <section className="scmg"><div className="scmg-title"><div><h1>班级日常管理</h1><p>查看本校班级安排与日常记录 · 由负责教师维护 · 不依赖测评波次</p></div><Button onClick={()=>setRevision(v=>v+1)}>刷新日常数据</Button></div>
 <form className="scmg-filters" onSubmit={e=>{e.preventDefault();commit(draft)}}><label>学段<select aria-label="日常学段" value={draft.stage} onChange={e=>setDraft({...draft,stage:e.target.value,grade:'',classId:''})}><option value="">全部学段</option>{stages.map(s=><option key={s}>{s}</option>)}</select></label><label>年级<select aria-label="日常年级" value={draft.grade} onChange={e=>setDraft({...draft,grade:e.target.value,classId:''})}><option value="">全部年级</option>{grades.map(g=><option key={g}>{g}</option>)}</select></label><label>班级<select aria-label="日常班级" value={draft.classId} onChange={e=>setDraft({...draft,classId:e.target.value})}><option value="">全部班级</option>{classes.map(c=><option value={c.id} key={c.id}>{c.grade} · {c.name}</option>)}</select></label><label>记录日期<input aria-label="日常日期" type="date" required max={options.today} value={draft.recordDate} onChange={e=>setDraft({...draft,recordDate:e.target.value})}/></label><label>班级名称<input aria-label="搜索日常班级" value={draft.q} maxLength={100} placeholder="输入班级名称" onChange={e=>setDraft({...draft,q:e.target.value})}/></label><Button primary type="submit">查询日常</Button><Button onClick={()=>commit(defaults)}>重置日常</Button></form>
 <RemoteState remote={remote}>{remote.data&&s&&<><Metrics items={[{label:'班级 / 当前学生',value:`${s.classes} / ${s.students}`,unit:'',foot:'当前完整筛选范围',icon:'Users',color:'blue'},{label:'出勤率',value:fmt(s.attendanceRate),unit:s.attendanceRate==null?'':'%',foot:`已记录 ${s.recorded} 人 · 出勤含迟到`,icon:'CalendarCheck',color:'green'},{label:'未记录出勤',value:String(s.unrecorded),unit:'人',foot:`查询日期 ${filters.recordDate}`,icon:'ClipboardList',color:'orange'},{label:'课堂表现均分',value:fmt(s.performanceAverage),unit:'',foot:`已评分 ${s.performanceCount} 人 · 1–5分`,icon:'Star',color:'purple'},{label:'成长任务提交率',value:fmt(s.completionRate),unit:s.completionRate==null?'':'%',foot:`${s.submittedCount} / ${s.targetCount} 个提交目标`,icon:'FileText',color:'blue'}]}/>
 <div className="scmg-list"><div className="scmg-toolbar"><h2>班级日常概览</h2><ExportButton label="导出筛选摘要" onExport={()=>api.exportSummary(filters)}/></div><p className="scmg-note">统计采用当前名册，未记录不计入出勤率分母。成长任务提交率独立于所选日期，不代表所有学科作业完成率。</p><div className="scmg-table-scroll"><table><thead><tr><th>班级</th><th>当前人数</th><th>资料</th><th>分组 / 座位</th><th>已记录 / 未记录</th><th>出勤率</th><th>成长任务提交率</th><th>操作</th></tr></thead><tbody>{remote.data.items.map(c=><tr key={c.id}><td><b>{c.name}</b><small>{c.stage} · {c.grade}</small></td><td>{c.students}</td><td>{c.configured?'已维护':'未配置'}</td><td>{c.grouped} / {c.seated}<small>已分组 / 已排座人数</small></td><td>{c.recorded} / {c.unrecorded}</td><td>{fmt(c.attendanceRate,'%')}</td><td>{fmt(c.completionRate,'%')}</td><td><Button small onClick={()=>setSelected(c.id)}>查看日常</Button></td></tr>)}</tbody></table></div>{!remote.data.total&&<p className="scmg-empty">当前筛选范围暂无班级</p>}<Pager page={page} total={remote.data.total} size={12} onChange={setPage}/></div></>}</RemoteState>
 {selected&&<ClassOperations key={selected} id={selected} date={filters.recordDate} today={options.today} onClose={()=>setSelected('')}/>}</section>;
}

function ClassOperations({id,date,today,onClose}:{id:string;date:string;today:string;onClose:()=>void}){
 const [tab,setTab]=useState<Tab>('profile'),[revision,setRevision]=useState(0);
 const remote=useRemote(()=>api.configuration(id),`${id}:${revision}`);
 return <Dialog title={`${remote.data?.className||'班级'} · 日常管理`} onClose={onClose}><div className="scmg-detail"><div className="scmg-toolbar"><p className="scmg-note">学校只读查看，与教师端共用记录。</p><Button small onClick={()=>setRevision(v=>v+1)}>刷新班级数据</Button></div><RemoteState remote={remote}>{remote.data&&<><nav className="scmg-tabs" aria-label="班级日常详情">{Object.entries(labels).map(([key,label])=><button key={key} className={tab===key?'active':''} aria-pressed={tab===key} onClick={()=>setTab(key as Tab)}>{label}</button>)}</nav><div key={`${id}:${tab}:${revision}`}>
 {tab==='profile'&&<Profile data={remote.data}/>}{(tab==='groups'||tab==='seats')&&<Arrangement data={remote.data} tab={tab}/>}{tab==='daily'&&<Daily id={id} date={date} today={today}/>} {tab==='trend'&&<DailyTrend id={id} date={date} today={today}/>} {tab==='history'&&<History id={id}/>}</div></>}</RemoteState><div className="scmg-footer"><Button onClick={onClose}>关闭日常详情</Button></div></div></Dialog>;
}

function Profile({data}:{data:SchoolClassConfig}){
 return <><dl className="scmg-profile"><dt>班级</dt><dd>{data.stage} · {data.grade} · {data.className}</dd><dt>建班日期</dt><dd>{data.profile.foundedOn||'未登记'}</dd><dt>班级口号</dt><dd>{data.profile.motto||'未登记'}</dd><dt>班级简介</dt><dd>{data.profile.description||'未登记'}</dd><dt>最近维护</dt><dd>{data.updatedAt?new Date(data.updatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'尚未维护'} · 版本 {data.version}</dd></dl><div className="scmg-callout"><b>成长任务提交情况</b><p>{data.homework.taskCount} 个任务 · 已提交 {data.homework.submittedCount} / {data.homework.targetCount} 个目标 · 提交率 {fmt(data.homework.completionRate,'%')}</p><small>当前名册的非草稿成长任务；待审核与已通过计入已提交，与测评成绩无关。</small></div></>;
}

function Arrangement({data,tab}:{data:SchoolClassConfig;tab:'groups'|'seats'}){
 const [q,setQ]=useState(''),[group,setGroup]=useState('all'),[page,setPage]=useState(1);
 const groups=useMemo(()=>new Map(data.groups.flatMap(g=>g.studentIds.map(id=>[id,g] as const))),[data.groups]);
 const seats=useMemo(()=>new Map(data.seats.assignments.map(s=>[s.studentId,s])),[data.seats.assignments]);
 const students=data.students.filter(s=>(!q||(s.name+' '+s.studentNo).toLowerCase().includes(q.toLowerCase()))&&(tab!=='groups'||group==='all'||(groups.get(s.id)?.id||'')===group));
 return <><p className="scmg-note">当前名册 {data.students.length} 人 · {tab==='groups'?`已分组 ${groups.size} 人，未分组 ${data.students.length-groups.size} 人`:`已排座 ${seats.size} 人，未安排 ${data.students.length-seats.size} 人`}</p>{tab==='seats'&&(data.seats.rows?<SeatGrid seats={data.seats} students={data.students}/>:<p className="scmg-empty">尚未安排座位</p>)}<div className="scmg-filters compact"><label>姓名或学号<input aria-label="安排名单搜索" value={q} onChange={e=>{setQ(e.target.value);setPage(1)}}/></label>{tab==='groups'&&<label>学习小组<select aria-label="查看学习小组" value={group} onChange={e=>{setGroup(e.target.value);setPage(1)}}><option value="all">全部学生</option><option value="">未分组</option>{data.groups.map(g=><option value={g.id} key={g.id}>{g.name}（{g.studentIds.length}人）</option>)}</select></label>}</div><div className="scmg-table-scroll"><table><thead><tr><th>姓名</th><th>学号</th><th>{tab==='groups'?'学习小组':'座位位置'}</th></tr></thead><tbody>{students.slice((page-1)*10,page*10).map(s=>{const seat=seats.get(s.id);return <tr key={s.id}><td>{s.name}</td><td>{s.studentNo}</td><td>{tab==='groups'?(groups.get(s.id)?.name||'未分组'):(seat?`${seat.row}排${seat.column}座`:'未安排')}</td></tr>})}</tbody></table></div>{!students.length&&<p className="scmg-empty">暂无符合条件的学生</p>}<Pager page={page} total={students.length} size={10} onChange={setPage}/></>;
}

function Daily({id,date,today}:{id:string;date:string;today:string}){
 const [filters,setFilters]=useState<DayFilters>({recordDate:date,q:'',attendance:''}),[page,setPage]=useState(1),[draft,setDraft]=useState(filters);
 const remote=useRemote(()=>api.daily(id,filters,page),JSON.stringify([id,filters,page]));
 return <><form className="scmg-filters compact" onSubmit={e=>{e.preventDefault();setFilters(draft);setPage(1)}}><label>日期<input aria-label="班级记录日期" type="date" required max={today} value={draft.recordDate} onChange={e=>setDraft({...draft,recordDate:e.target.value})}/></label><label>出勤状态<select aria-label="出勤状态筛选" value={draft.attendance} onChange={e=>setDraft({...draft,attendance:e.target.value})}>{['','出勤','迟到','请假','缺勤','未记录'].map(s=><option key={s} value={s}>{s||'全部状态'}</option>)}</select></label><label>姓名或学号<input aria-label="日常学生搜索" value={draft.q} maxLength={100} onChange={e=>setDraft({...draft,q:e.target.value})}/></label><Button primary type="submit">查询记录</Button></form><div className="scmg-toolbar"><p className="scmg-note">出勤含迟到；未记录不计缺勤。下方摘要保持全班口径。</p><ExportButton label="导出筛选明细" onExport={()=>api.exportDaily(id,filters)}/></div><RemoteState remote={remote}>{remote.data&&<><div className="scmg-callout">{filters.recordDate} · 全班 {remote.data.summary.total} 人 · 已记录 {remote.data.summary.recorded} 人 · 未记录 {remote.data.summary.total-remote.data.summary.recorded} 人 · 出勤率 {fmt(remote.data.summary.attendanceRate,'%')} · 课堂表现 {fmt(remote.data.summary.performanceAverage)}（{remote.data.summary.performanceCount}人评分）</div><div className="scmg-table-scroll"><table><thead><tr><th>姓名 / 学号</th><th>出勤</th><th>课堂表现</th><th>备注</th></tr></thead><tbody>{remote.data.items.map(s=><tr key={s.studentId}><td>{s.name}<small>{s.studentNo}</small></td><td>{s.attendance}</td><td>{fmt(s.performance)}</td><td className="scmg-text">{s.note||'—'}</td></tr>)}</tbody></table></div>{!remote.data.total&&<p className="scmg-empty">暂无符合条件的学生记录</p>}<Pager page={page} total={remote.data.total} size={10} onChange={setPage}/></>}</RemoteState></>;
}

function DailyTrend({id,date,today}:{id:string;date:string;today:string}){
 const [end,setEnd]=useState(date),[draft,setDraft]=useState(date),[days,setDays]=useState(14);
 const remote=useRemote(()=>api.trend(id,end,days),`${id}:${end}:${days}`);
 return <><form className="scmg-filters compact" onSubmit={e=>{e.preventDefault();setEnd(draft)}}><label>截止日期<input aria-label="趋势截止日期" required type="date" max={today} value={draft} onChange={e=>setDraft(e.target.value)}/></label><label>查看周期<select aria-label="日常趋势周期" value={days} onChange={e=>setDays(Number(e.target.value))}><option value={14}>近14天</option><option value={31}>近31天</option></select></label><Button primary type="submit">查询趋势</Button></form><div className="scmg-toolbar"><p className="scmg-note">按当前名册回看；“—”表示没有记录。</p><ExportButton label="导出当前趋势" onExport={()=>api.exportTrend(id,end,days)}/></div><RemoteState remote={remote}>{remote.data&&<><p className="scmg-note">{remote.data.startDate} 至 {remote.data.endDate}</p><div className="scmg-table-scroll"><table><thead><tr><th>日期</th><th>已记录出勤</th><th>出勤率</th><th>课堂表现均分</th><th>评分数</th></tr></thead><tbody>{remote.data.items.map(r=><tr key={r.recordDate}><td>{r.recordDate}</td><td>{r.recorded}</td><td>{fmt(r.attendanceRate,'%')}</td><td>{fmt(r.performanceAverage)}</td><td>{r.performanceCount}</td></tr>)}</tbody></table></div></>}</RemoteState></>;
}

function History({id}:{id:string}){
 const [page,setPage]=useState(1),remote=useRemote(()=>api.events(id,page),`${id}:${page}`);
 return <><p className="scmg-note">班级资料、分组、座位的保存记录；不包含日常记录的逐次修改历史。</p><RemoteState remote={remote}>{remote.data?.items.map(e=><article className="scmg-event" key={e.id}><b>版本 {e.version} · {labels[e.action]}</b><p>{e.actor} · {new Date(e.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</p><p className="scmg-text">{e.reason}</p></article>)}{remote.data?.total===0&&<p className="scmg-empty">暂无维护记录</p>}<Pager page={page} size={10} total={remote.data?.total||0} onChange={setPage}/></RemoteState></>;
}
