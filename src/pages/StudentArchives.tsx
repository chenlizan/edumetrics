import StudentGrowthRecords from './StudentGrowthRecords';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Badge, Button, Icon, Metrics, Panel, Tabs } from '../components/ui';
import { LineChart, Bars } from '../components/charts';
import { RadarPlot } from '../roles/Charts';
import { Dialog, RemoteState, useRemote } from './Settings';
import { studentArchives, emptyArchiveFilters } from '../services/studentArchives';
import type { ArchiveDetail, ArchiveFilters } from '../services/studentArchives';
import { indicatorResultsHref } from '../roles/config';
import type { RoleId } from '../services/auth';
import '../student-archives.css';
import {live} from '../services/live';

const num=(v:number|null|undefined)=>v==null?'—':v.toLocaleString('zh-CN',{maximumFractionDigits:1});
const pct=(v:number|null|undefined)=>v==null?'—':`${num(v)}%`;
const chartNumber=(v:number|null|undefined)=>v??NaN;
function Delta({value}:{value:number|null}) {return <span className={value==null?'archive-missing':value<0?'archive-down':'archive-up'}>{value==null?'—':`${value>0?'↑ +':value<0?'↓ ':''}${num(value)}`}</span>;}
function Field({label,value,onChange,children}:{label:string;value:string;onChange:(value:string)=>void;children:ReactNode}) {return <label>{label}<select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{children}</select></label>;}
function NoData({children='暂无该波次测评数据'}:{children?:ReactNode}) {return <div className="archive-no-data"><Icon name="FileText" size={25}/><span>{children}</span></div>;}
const groupTabs=['发展指数对比','学科能力对比','素养维度对比','风险学生分布'];

export default function StudentArchives({userRole = 'bureau'}:{userRole?:RoleId}) {
 const initial={...emptyArchiveFilters,q:new URLSearchParams(location.hash.split('?')[1]||'').get('q')||'',waveId:new URLSearchParams(location.hash.split('?')[1]||'').get('waveId')||''};
 const [draft,setDraft]=useState<ArchiveFilters>(initial),[query,setQuery]=useState<ArchiveFilters>(initial),[page,setPage]=useState(1),[selected,setSelected]=useState(''),[revision,setRevision]=useState(0),[listSearch,setListSearch]=useState(''),[exporting,setExporting]=useState(false),[notice,setNotice]=useState('');
 const options=useRemote(studentArchives.options,'archive-options');
 const list=useRemote(()=>studentArchives.list(query,page),JSON.stringify({query,page,revision}));
 const activeId=list.data?.items.find(r=>r.id===selected)?.id||list.data?.items[0]?.id||'';
 const waveId=list.data?.wave?.id||query.waveId;
 const detail=useRemote(()=>activeId?studentArchives.detail(activeId,waveId):Promise.resolve(null),`${activeId}:${waveId}:${revision}`);
 const [modal,setModal]=useState<'profile'|'risk'|'create'|null>(null),[group,setGroup]=useState(groupTabs[0]);
 useEffect(()=>{setModal(null);},[activeId,waveId]);
 const apply=(next:ArchiveFilters)=>{setDraft(next);setQuery(next);setListSearch(next.q);setPage(1);setSelected('');setNotice('');};
 const cls=(options.data?.classes||[]).filter(c=>(!draft.schoolId||c.schoolId===draft.schoolId)&&(!draft.stage||c.stage===draft.stage));
 const grades=[...new Set(cls.map(c=>c.grade))];
 const stats=list.data?.summary;
 useEffect(()=>{const search=(event:Event)=>apply({...emptyArchiveFilters,q:(event as CustomEvent<string>).detail});addEventListener('edumetrics:archive-search',search);return()=>removeEventListener('edumetrics:archive-search',search);},[]);
 const defaultWave=options.data?.defaultWaveId||'';
 const row=detail.data;
 const pages=Math.max(1,Math.ceil((list.data?.total||0)/15));
 const isSchool=userRole==='school',isTeacher=userRole==='teacher';
 const scopeLabel=isTeacher?'负责班':isSchool?'学校':'区域';
 const metric=(label:string,value:string,icon:string,color:string,foot:string,unit='')=>({label,value,icon,color,foot,unit});
 return <div className={`student-archives ${isTeacher?'teacher-archives':''}`}>
  <div className="page-title"><div className="title-main"><div><h1>{isTeacher?'学生成长档案':isSchool?'学校学生成长档案':'区域学生成长档案'}</h1><p>面向{isTeacher?'负责班级':isSchool?'本校':'区域'}视角检索学生成长轨迹、群体变化与风险学生档案</p></div></div><div className="title-actions"><span>{list.data?`数据读取时间：${new Date(list.data.asOf).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}`:'正在读取数据…'}</span><button className="archive-refresh" aria-label="刷新档案数据" onClick={()=>setRevision(v=>v+1)}><Icon name="RefreshCw" size={17}/></button><Button icon="Download" disabled={exporting||list.loading||!list.data?.total} onClick={async()=>{setExporting(true);setNotice('');try{await studentArchives.export({...query,waveId});setNotice('已导出当前筛选范围的学生档案');}catch(e){setNotice(e instanceof Error?e.message:'导出失败');}finally{setExporting(false);}}}>{exporting?'导出中…':(isSchool||isTeacher)?'导出档案':'导出报告'}</Button></div></div>
  {notice&&<div className="archive-notice" role="status">{notice}<button aria-label="关闭提示" onClick={()=>setNotice('')}><Icon name="X" size={14}/></button></div>}
  <form className="archive-filters" onSubmit={e=>{e.preventDefault();apply(draft);}}>
   {!isSchool&&!isTeacher&&<Field label="学校" value={draft.schoolId} onChange={schoolId=>setDraft({...draft,schoolId,grade:'',classId:''})}><option value="">全部学校</option>{options.data?.schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Field>}
   <Field label="学段" value={draft.stage} onChange={stage=>setDraft({...draft,stage,grade:'',classId:''})}><option value="">全部</option>{['小学','初中','高中'].map(s=><option key={s}>{s}</option>)}</Field>
   <Field label="年级" value={draft.grade} onChange={grade=>setDraft({...draft,grade,classId:''})}><option value="">全部</option>{grades.map(g=><option key={g}>{g}</option>)}</Field>
   <Field label="班级" value={draft.classId} onChange={classId=>setDraft({...draft,classId})}><option value="">全部</option>{cls.filter(c=>!draft.grade||c.grade===draft.grade).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Field>
   <label className="archive-name-filter">学生姓名/学号<input aria-label="搜索姓名或学号" placeholder="请输入姓名或学号" value={draft.q} onChange={e=>setDraft({...draft,q:e.target.value})}/></label>
   <Field label="波次" value={draft.waveId||defaultWave} onChange={waveId=>setDraft({...draft,waveId})}>{!defaultWave&&<option value="">暂无测评波次</option>}{options.data?.waves.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</Field>
   <Field label="风险等级" value={draft.risk} onChange={risk=>setDraft({...draft,risk})}><option value="">全部</option>{['正常','低风险','重点关注','中风险','高风险'].map(r=><option key={r}>{r}</option>)}<option value="关注">全部关注学生</option></Field>
   <Button primary type="submit">查询</Button><Button onClick={()=>apply({...emptyArchiveFilters})}>重置</Button>
  </form>
  {options.error&&<RemoteState remote={options}>{null}</RemoteState>}
  <Metrics items={[
   metric('建档学生数',num(stats?.students),'GraduationCap','blue','当前筛选范围','人'),
   metric('重点关注学生',num(stats?.attention),'TriangleAlert','red',`占比 ${pct(stats?.attentionRate)} · 当前风险`,'人'),
   metric('平均发展指数',num(stats?.average),'ChartNoAxesColumn','purple',`同波次有效样本 ${num(stats?.scoreCount)} 人`),
   metric('档案完整率',pct(stats?.completeRate),'PieChart','green','所选波次测评字段完整率'),
   metric('当前监测波次',list.data?.wave?.name||'暂无测评','Database','blue',list.data?.wave?`监测日期 ${list.data.wave.date}`:'等待测评数据')
  ]}/>
  <div className="archive-layout">
   <Panel title={<>学生列表 <small>（共 {num(list.data?.total)} 人）</small></>} className="archive-list">
    <form className="archive-list-search" onSubmit={e=>{e.preventDefault();apply({...query,q:listSearch});}}><Icon name="Search" size={16}/><input aria-label="列表搜索学生姓名或学号" placeholder="请输入学生姓名或学号" value={listSearch} onChange={e=>setListSearch(e.target.value)}/><button type="submit" aria-label="搜索学生"><Icon name="ArrowRight" size={15}/></button><button type="button" className={query.risk==='关注'?'active':''} aria-label="仅看关注学生" aria-pressed={query.risk==='关注'} onClick={()=>apply({...query,risk:query.risk==='关注'?'':'关注'})}><Icon name="Filter" size={17}/></button></form>
    <RemoteState remote={list}><div className="archive-roster-scroll"><table className="archive-roster"><thead><tr><th aria-label="选择学生"/><th>姓名</th><th>学号</th><th>{isTeacher?'班级':'学校'}</th><th>风险等级</th></tr></thead><tbody>{list.data?.items.map(r=><tr key={r.id} className={r.id===activeId?'selected':''} onClick={()=>setSelected(r.id)}><td><input type="radio" name="archive-student" aria-label={`查看${r.name}档案`} checked={r.id===activeId} onChange={()=>setSelected(r.id)}/></td><td><button onClick={()=>setSelected(r.id)} title={r.name}>{r.name}</button></td><td title={r.sid}>{r.sid}</td><td title={isTeacher?r.class:r.school}>{isTeacher?r.class:r.school}</td><td><Badge>{r.risk}</Badge></td></tr>)}</tbody></table></div>{!list.data?.total&&<NoData>暂无符合筛选条件的学生</NoData>}</RemoteState>
    <div className="archive-pagination"><span>共 {list.data?.total||0} 条</span><div><button aria-label="上一页" disabled={page===1||list.loading} onClick={()=>{setPage(p=>p-1);setSelected('');}}><Icon name="ChevronLeft" size={14}/></button>{Array.from({length:pages},(_,i)=>i+1).filter(p=>p===1||p===pages||Math.abs(p-page)<=1).map((p,i,arr)=><span key={p}>{i>0&&p-arr[i-1]>1&&<small>…</small>}<button aria-label={`第${p}页`} className={page===p?'active':''} disabled={list.loading} onClick={()=>{setPage(p);setSelected('');}}>{p}</button></span>)}<button aria-label="下一页" disabled={page===pages||list.loading} onClick={()=>{setPage(p=>p+1);setSelected('');}}><Icon name="ChevronRight" size={14}/></button></div></div>
   </Panel>
   <div className="archive-content"><RemoteState remote={detail}>{row?<>
    <Panel title="学生档案详情" className="archive-profile-panel" actions={<div className="title-actions">{isTeacher&&(row.cases.length?<a className="archive-text-button" href={`#teacher/intervention?record=${row.cases[0].id}`}>查看干预档案</a>:<Button small primary onClick={()=>setModal('create')}>建立干预档案</Button>)}<button className="archive-text-button" onClick={()=>setModal('profile')}>查看完整档案 <Icon name="ArrowRight" size={15}/></button></div>}><div className="archive-profile"><img src="/assets/student-archive-avatar.png" alt="学生默认头像"/><div className="archive-identity"><h2>{row.student.name}<small>{row.student.gender||'性别未登记'}</small></h2><p>{row.student.school} <i/> {row.student.stage} · {row.student.class}</p><p>学号：{row.student.sid} <i/> 全国学籍号：未登记</p></div><div className="archive-profile-risk"><b>{row.student.risk}</b><small>当前风险等级</small></div><div className="archive-profile-score"><b>{num(row.current.score)}</b><span>发展指数</span><Delta value={row.delta}/></div><div className="archive-score-icon"><img src="/assets/icons/ChartNoAxesColumn.png" alt=""/></div><div className="archive-ranking"><span>{isTeacher?'负责班级同年级排名':'年级排名'}</span><b>{num(row.ranking.rank)}<small> / {row.ranking.count}</small></b></div></div></Panel>
    <div className="archive-panels">
     <Panel className="archive-trajectory" title={<>成长轨迹 <small>（近4个可比波次）</small></>}><Trajectory row={row}/></Panel>
     <Panel className="archive-trends" title="关键指标发展趋势" actions={<span className="archive-period">近4个波次</span>}>{row.trend.length?<LineChart minimum={0} height={205} data={row.wave?.mode==='indicators'?[row.trend.map(p=>chartNumber(p.score))]:row.dimensions.slice(0,5).map((_,i)=>row.trend.map(p=>chartNumber(p.scores[i])))} labels={row.trend.map(p=>p.date)} names={row.wave?.mode==='indicators'?['发展指数']:row.dimensions.slice(0,5)}/>:<NoData/>}</Panel>
     <Panel className="archive-radar" title="综合素质画像">{row.wave?.mode==='indicators'?<NoData><a className="archive-text-button" href={indicatorResultsHref(userRole,{waveId,studentNo:row.student.sid},'students')}>查看指标测评画像 <Icon name="ArrowRight" size={14}/></a></NoData>:<RadarPlot compact values={row.dimensions.map((_,i)=>chartNumber(row.current.scores[i]))} comparison={(row.groups.at(-1)?.scores||[]).map(chartNumber)} labels={row.dimensions} legend={['该生',`${scopeLabel}平均`]}/>}</Panel>
     <Panel className="archive-subjects" title={<>学科能力表现 <small title={row.wave?.name}>{row.wave?.name||'暂无测评'}</small></>}>{row.subjects.length?<table><thead><tr>{['学科','分数',`${scopeLabel}均分`,`${scopeLabel}排名`,'能力等级','较上次'].map(s=><th key={s}>{s}</th>)}</tr></thead><tbody>{row.subjects.map(s=><tr key={s.name}><td>{s.name}</td><td>{num(s.score)}</td><td>{num(s.average)}</td><td>{s.rank==null?'—':`${s.rank} / ${s.count}`}</td><td title="尚未配置学科能力等级规则">—</td><td><Delta value={s.delta}/></td></tr>)}</tbody></table>:<NoData>当前为指标版本测评，无固定学科成绩</NoData>}</Panel>
     <Panel className="archive-risk" title={<>风险预警 <small>（当前：{row.student.risk}）</small></>} actions={<button className="archive-text-button" onClick={()=>setModal('risk')}>查看详情 <Icon name="ChevronRight" size={12}/></button>}><RiskSummary row={row}/></Panel>
     <StudentGrowthRecords key={row.student.id} studentId={row.student.id} studentName={row.student.name} role={userRole}/>
    </div>
   <Panel className="archive-comparison" title="群体对比分析" actions={<Tabs items={groupTabs} value={group} onChange={setGroup} small/>}><Comparison row={row} group={group}/><p className="archive-method">同{scopeLabel} · 同学段 · 同年级 · 同波次；均分排除缺失值，0分计入。风险分布为当前状态。</p></Panel>
   </>:<Panel title="学生档案详情"><NoData>请选择学生查看成长档案</NoData></Panel>}</RemoteState></div>
  </div>
  <p className="archive-footnote">档案完整率按所选波次完整测评人数计算；不同计分版本不计算变化。<a href={indicatorResultsHref(userRole,{},'students')}>指标测评结果 <Icon name="ArrowRight" size={12}/></a></p>
  {row&&modal&&modal!=='create'&&<Dialog title={modal==='profile'?`${row.student.name} · 完整成长档案`:`${row.student.name} · 风险详情`} onClose={()=>setModal(null)}>{modal==='profile'?<><dl className="archive-detail-grid">{[['姓名',row.student.name],['学号',row.student.sid],['学校',row.student.school],['班级',row.student.class],['性别',row.student.gender||'未登记'],['年龄','未登记'],['全国学籍号','未登记'],['当前风险',row.student.risk]].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl><h3>监测历史</h3><table className="archive-history"><thead><tr><th>波次</th><th>监测日期</th><th>发展指数</th><th>计分口径</th></tr></thead><tbody>{row.history.map(p=><tr key={p.waveId}><td>{p.label}</td><td>{p.date}</td><td>{num(p.score)}</td><td>{p.assessmentMode==='indicators'?<a className="archive-text-button" href={indicatorResultsHref(userRole,{waveId:p.waveId,studentNo:row.student.sid},'students')}>{p.indicatorVersionName||'指标测评结果'}</a>:'固定成绩'}</td></tr>)}</tbody></table>{!row.history.length&&<NoData>暂无监测历史</NoData>}</>:row.cases.length?row.cases.map(c=><div key={c.id} className="archive-case-detail"><h3>{c.type} <Badge>{c.status}</Badge></h3><p>{c.note||'暂无预警说明'}</p><p>负责人：{c.owner||'待分配'}　截止日期：{c.dueDate||'未设置'}</p><h4>干预方案</h4><p>{c.plan||'尚未制定'}</p><h4>处理记录</h4><pre>{c.history||'暂无处理记录'}</pre></div>):<NoData>暂无干预记录；不代表已完成各维度风险评估</NoData>}<div className="settings-dialog-actions"><Button onClick={()=>setModal(null)}>关闭</Button></div></Dialog>}
 {row&&modal==='create'&&<CreateCase studentId={row.student.id} name={row.student.name} risk={row.student.risk} onClose={()=>setModal(null)}/>}
 </div>;
}
function Trajectory({row}:{row:ArchiveDetail}) {return row.trend.length?<div className="archive-timeline">{row.trend.map((p,i)=>{const prev=row.trend[i-1];return <div key={p.waveId}><span title={p.label}>{p.label}</span><small>{p.date}</small><div className="archive-timeline-track"><span/></div><b>{num(p.score)}</b><Delta value={prev&&p.score!=null&&prev.score!=null?Math.round((p.score-prev.score)*10)/10:null}/></div>;})}</div>:<NoData/>;}
function RiskSummary({row}:{row:ArchiveDetail}) {const areas=[['学业发展','学业','TriangleAlert'],['心理健康','心理','ShieldCheck'],['行为表现','行为','ClipboardList'],['家庭环境','家庭','School']];return <div className="archive-risk-lines">{areas.map(([name,key,icon])=>{const c=row.cases.find(c=>c.type.includes(key)&&c.status!=='已结案');return <div key={key}><Icon name={icon} size={17}/><b>{name}</b><span className={c?'archive-warning':''} title={c?.note}>{c?`${c.type}（${c.status}）`:'暂无相关预警记录'}</span></div>;})}<div><Icon name="CircleCheck" size={17}/><b>综合评估</b><span>当前标记：{row.student.risk}</span></div></div>;}
function Comparison({row,group}:{row:ArchiveDetail;group:string}) {
 const risk=group===groupTabs[3],subjects=group===groupTabs[1],dimensions=group===groupTabs[2];
 if(row.wave?.mode==='indicators'&&(subjects||dimensions))return <NoData>指标版本测评请前往指标测评结果查看</NoData>;
 const labels=risk?['正常','低风险','重点关注','中风险','高风险']:subjects?row.subjectNames:dimensions?row.dimensions:['发展指数'];
 const values=labels.map((_,i)=>row.groups.map(g=>risk?g.risks[i]:subjects?chartNumber(g.subjects[i]):dimensions?chartNumber(g.scores[i]):chartNumber(g.score)));
 return <><div className="archive-comparison-legend">{row.groups.map((g,i)=><span key={g.name}><i style={{background:['#318fff','#28ccaf','#ffa437','#9553f7'][i]}}/>{g.name}{!risk&&!subjects&&!dimensions&&`（${g.count}人）`}</span>)}</div><Bars labels={labels} series={values} grouped maximum={risk?Math.max(5,...values.flat()):100} height={180}/></>;
}

function CreateCase({studentId,name,risk,onClose}:{studentId:string;name:string;risk:string;onClose:()=>void}){
 const [type,setType]=useState('学业预警'),[level,setLevel]=useState(risk==='正常'?'重点关注':risk),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <Dialog title={`建立干预档案 · ${name}`} busy={busy} onClose={onClose}><form className="if-form" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{const c=await live.createCase({studentId,type,risk:level,note:note.trim()});onClose();location.hash=`teacher/intervention?record=${c.id}`;}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}><p>填写可核对的关注依据，后续由教师制定支持方案并提交学校复核。</p><label>预警主题<select aria-label="预警主题" value={type} onChange={e=>setType(e.target.value)}>{['学业预警','心理关注','行为关注','家庭支持'].map(t=><option key={t}>{t}</option>)}</select></label><label>关注级别<select aria-label="关注级别" value={level} onChange={e=>setLevel(e.target.value)}>{['低风险','重点关注','中风险','高风险'].map(t=><option key={t}>{t}</option>)}</select></label><label>建档依据<textarea aria-label="建档依据" required maxLength={4000} value={note} onChange={e=>setNote(e.target.value)}/></label>{error&&<p role="alert">{error}</p>}<div className="settings-dialog-actions"><Button onClick={onClose} disabled={busy}>取消</Button><Button primary type="submit" disabled={busy||!note.trim()}>{busy?'保存中…':'确认建档'}</Button></div></form></Dialog>;
}
