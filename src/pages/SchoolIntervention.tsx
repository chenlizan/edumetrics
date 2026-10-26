import {CasePlanEditor,CasePlanHistory} from './CasePlanHistory';
import {useEffect,useRef,useState} from 'react';
import {Button,Icon,Metrics,Panel} from '../components/ui';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {Trend,Effect,MetricTable} from './InterventionFeedback';
import {emptySchoolCaseFilters,schoolInterventionApi,teacherInterventionApi} from '../services/school-intervention';
import type {SchoolCaseDetail,SchoolCaseFilters,SchoolCaseOptions} from '../services/school-intervention';
import '../school-intervention.css';
import {live} from '../services/live';

const dateTime=(value:string)=>new Date(value).toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'});
const fmt=(value:number|null)=>value==null?'—':value.toFixed(1);
const recordFromHash=()=>new URLSearchParams(location.hash.split('?')[1]||'').get('record')||'';
function Empty({children}:{children:React.ReactNode}){return <div className="if-empty">{children}</div>;}
function Tag({children}:{children:string}){return <span className={`if-tag ${/高风险/.test(children)?'red':/待复核|跟踪中/.test(children)?'orange':/已结案|待结案|方案已制定/.test(children)?'green':'blue'}`}>{children}</span>;}

export default function SchoolIntervention({teacher=false}:{teacher?:boolean}){
 const api=teacher?teacherInterventionApi:schoolInterventionApi;
 const options=useRemote(api.options,'school-intervention-options');
 return <div className="intervention-feedback school-intervention"><RemoteState remote={options}>{options.data&&<SchoolContent teacher={teacher} options={options.data}/>}</RemoteState></div>;
}
function SchoolContent({options,teacher}:{options:SchoolCaseOptions;teacher:boolean}){
 const api=teacher?teacherInterventionApi:schoolInterventionApi;
 const [draft,setDraft]=useState(emptySchoolCaseFilters),[filters,setFilters]=useState(emptySchoolCaseFilters),[page,setPage]=useState(1);
 const [selected,setSelected]=useState(recordFromHash),[checked,setChecked]=useState<string[]>([]),[wave,setWave]=useState(''),[revision,setRevision]=useState(0);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');const downloading=useRef(false);
 const list=useRemote(()=>api.list(filters,page),JSON.stringify([filters,page,revision]));
 const chosen=selected||list.data?.items[0]?.id||'';
 useEffect(()=>{const route=()=>{setSelected(recordFromHash());setChecked([]);};window.addEventListener('hashchange',route);return()=>window.removeEventListener('hashchange',route);},[]);
 function clearLink(){if(recordFromHash())history.replaceState(null,'',location.pathname+location.search+(teacher?'#teacher/intervention':'#school/intervention'));}
 function commit(f:SchoolCaseFilters){setFilters(f);setPage(1);setSelected('');setChecked([]);setError('');clearLink();}
 useEffect(()=>{const search=(e:Event)=>{const q=String((e as CustomEvent).detail);setDraft(v=>({...v,q}));setFilters(v=>({...v,q}));setPage(1);setSelected('');setChecked([]);clearLink();};window.addEventListener('edumetrics:intervention-search',search);return()=>window.removeEventListener('edumetrics:intervention-search',search);},[]);
 async function download(report=false){if(downloading.current)return;downloading.current=true;setBusy(true);setError('');try{if(report)await api.report(filters);else await api.export(filters,checked);}catch(e){setError((e as Error).message);}finally{downloading.current=false;setBusy(false);}}
 const stats=list.data?.summary;
 const classes=options.classes.filter(c=>(!draft.stage||c.stage===draft.stage)&&(!draft.grade||c.grade===draft.grade));
 return <>
 <div className="if-title"><div><h1><Icon name="Heart" size={33}/>{teacher?'教师干预反馈':'学校干预反馈闭环管理'}</h1><p>{teacher?'负责班级学生支持方案 · 制定、跟踪与提交复核':'本校学生支持方案与行动记录 · 复核、退回跟踪与结案'}</p></div><div><span>数据读取时间：{list.data?dateTime(list.data.asOf):'—'}</span><Button icon="Download" disabled={!list.data||busy} onClick={()=>void download(true)}>导出报告</Button></div></div>
 <form className="if-filters" onSubmit={e=>{e.preventDefault();commit(draft);}}>
 <label>预警级别<select aria-label="预警级别" value={draft.risk} onChange={e=>setDraft({...draft,risk:e.target.value})}><option value="">全部级别</option>{options.risks.map(v=><option key={v}>{v}</option>)}</select></label>
 <label>学段<select aria-label="学段" value={draft.stage} onChange={e=>setDraft({...draft,stage:e.target.value,grade:'',classId:''})}><option value="">全部学段</option>{[...new Set(options.classes.map(c=>c.stage))].filter(Boolean).map(v=><option key={v}>{v}</option>)}</select></label>
 <label>年级<select aria-label="年级" value={draft.grade} onChange={e=>setDraft({...draft,grade:e.target.value,classId:''})}><option value="">全部年级</option>{[...new Set(options.classes.filter(c=>!draft.stage||c.stage===draft.stage).map(c=>c.grade))].filter(Boolean).map(v=><option key={v}>{v}</option>)}</select></label>
 <label>班级<select aria-label="班级" value={draft.classId} onChange={e=>setDraft({...draft,classId:e.target.value})}><option value="">全部班级</option>{classes.map(c=><option key={c.id} value={c.id}>{c.stage} · {c.grade} · {c.name}</option>)}</select></label>
 <label>预警主题<select aria-label="预警主题" value={draft.topic} onChange={e=>setDraft({...draft,topic:e.target.value})}><option value="">全部主题</option>{options.topics.map(v=><option key={v}>{v}</option>)}</select></label>
 <label>状态<select aria-label="状态" value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}><option value="">全部状态</option>{options.statuses.map(v=><option key={v}>{v}</option>)}</select></label>
 <Button primary type="submit">查询</Button><Button onClick={()=>{setDraft(emptySchoolCaseFilters);commit(emptySchoolCaseFilters);setWave('');dispatchEvent(new Event('edumetrics:dashboard-search-reset'));}}>重置</Button>
 </form>
 {error&&<p className="if-error" role="alert">{error}</p>}
 <RemoteState remote={list}>{stats&&list.data&&<>
 <Metrics items={[
 {label:'预警建档学生',value:String(stats.students),unit:'人',foot:'当前筛选 · 含已结案',icon:'TriangleAlert',color:'red'},
 {label:'涉及班级',value:String(stats.classes),unit:'个',foot:'当前筛选涉及班级',icon:'Building2',color:'blue'},
 {label:'已制定方案',value:String(stats.plans),unit:'项',foot:'已填写支持措施',icon:'ClipboardList',color:'green'},
 {label:'待复核个案',value:String(stats.review),unit:'项',foot:'等待学校核对依据',icon:'Clock',color:'orange'},
 {label:'已结案比例',value:fmt(stats.closedRate),unit:stats.closedRate==null?'':'%',foot:`已结案 ${stats.closed} / 建档 ${stats.students}`,icon:'CircleCheck',color:'purple'},
 ]}/>
 <div className="if-board">
 <Panel title={teacher?'负责班级干预档案':'本校学生干预档案'} className="if-roster" actions={<Button small icon="Download" disabled={busy} onClick={()=>void download()}>{checked.length?`导出勾选(${checked.length})`:'导出数据'}</Button>}>
 <div className="si-roster-tools"><span>共 {list.data.total} 项</span><label><Icon name="Search" size={14}/><input aria-label="搜索姓名或学号" placeholder="搜索姓名或学号…" value={draft.q} onChange={e=>setDraft({...draft,q:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();commit(draft);}}}/><button onClick={()=>commit(draft)}>搜索</button></label></div>
 <div className="if-roster-scroll"><table><thead><tr><th><input type="checkbox" aria-label="勾选本页全部个案" checked={list.data.items.length>0&&list.data.items.every(r=>checked.includes(r.id))} onChange={e=>setChecked(e.target.checked?list.data!.items.map(r=>r.id):[])}/></th><th>学生</th><th>年级／班级</th><th>预警级别</th><th>主题</th><th>状态</th><th>操作</th></tr></thead><tbody>{list.data.items.map(r=><tr key={r.id} className={r.id===chosen?'selected':''}><td><input type="checkbox" aria-label={`勾选${r.name}`} checked={checked.includes(r.id)} onChange={e=>setChecked(e.target.checked?[...checked,r.id]:checked.filter(id=>id!==r.id))}/></td><td title={`${r.name} · ${r.studentNo}`}><button onClick={()=>{setSelected(r.id);clearLink();}}>{r.name}</button></td><td title={`${r.stage} · ${r.grade} · ${r.className}`}>{r.grade} · {r.className}</td><td><Tag>{r.risk}</Tag></td><td title={r.topic}>{r.topic||'—'}</td><td><Tag>{r.status}</Tag></td><td><button onClick={()=>{setSelected(r.id);clearLink();}}>查看</button></td></tr>)}</tbody></table>{!list.data.items.length&&<Empty>{teacher?'暂无符合条件的干预个案':'暂无符合条件的本校干预个案'}</Empty>}</div>
 <div className="if-list-footer"><Pager page={page} total={list.data.total} size={8} onChange={p=>{setPage(p);setSelected('');setChecked([]);clearLink();}}/><small>{teacher?'来源：已有人工建档 · 仅显示负责班级学生':'来源：已有人工建档 · 学校仅处理本校学生个案'}</small></div>
 </Panel>
 {chosen?<CasePanels teacher={teacher} key={`${chosen}-${revision}`} id={chosen} wave={wave} setWave={setWave} options={options} refresh={()=>{setSelected(chosen);setRevision(v=>v+1);}}/>:<Panel title="学生个案详情" className="if-detail"><Empty>请选择一个本校个案查看方案与行动</Empty></Panel>}
 </div><div className="if-footnote"><span>教师制定方案并提交复核；学校记录行动、退回、复核通过与结案。</span><span>人工建档不等同自动诊断 · 测评变化不代表因果效果</span></div>
 </>}</RemoteState>
 </>;
}
function CasePanels({teacher,id,wave,setWave,options,refresh}:{teacher:boolean;id:string;wave:string;setWave:(v:string)=>void;options:SchoolCaseOptions;refresh:()=>void}){
 const api=teacher?teacherInterventionApi:schoolInterventionApi;
 const remote=useRemote(()=>api.detail(id,wave),JSON.stringify([id,wave]));
 const [modal,setModal]=useState(''),[action,setAction]=useState('');
 const data=remote.data,record=data?.case;
 const chart=data?{...data.comparison,trend:data.comparison.trend.map(p=>({...p,region:p.school}))}:null;
 const actions=teacher?(record?.status==='未制定'?['制定方案']:record?.status==='方案已制定'?['开始跟踪']:record?.status==='跟踪中'?['提交复核']:[]):record?.status==='待复核'?['退回跟踪','复核通过']:record?.status==='待结案'?['结案']:[];
 const review=data?.events.filter(e=>['退回跟踪','复核通过','结案'].includes(e.action)).at(-1);
 return <>
 <Panel title="学生个案详情" className="if-detail" actions={<button className="if-link" onClick={remote.retry}>刷新详情</button>}>
 <RemoteState remote={remote}>{data&&record&&chart&&<>
 <div className="if-object"><Icon name="User" size={20}/><strong title={`${record.name} · ${record.studentNo} · ${record.stage} ${record.grade} ${record.className}`}>{record.name} · {record.grade} {record.className}</strong><Tag>{record.risk}</Tag><Tag>{record.status}</Tag></div>
 <p className="if-object-meta">学号 {record.studentNo} ｜ 预警主题：{record.topic||'未标注'} ｜ 个案版本 {record.version}</p>
 <div className="if-detail-top">
 <section className="if-inner"><h3><Icon name="ChartLine"/>监测指标与趋势</h3><div className="if-line-legend si-legend"><i/>本学生<i/>{teacher?'负责班级同年级':'校内同年级'}<i/>{teacher?'负责班级同学段':'本校同学段'}</div><Trend data={chart}/><select className="if-wave" aria-label="监测波次" value={wave||chart.wave?.id||''} onChange={e=>setWave(e.target.value)}>{!options.waves.length&&<option value="">暂无监测波次</option>}{options.waves.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></section>
 <section className="if-inner if-current"><h3><Icon name="ChartNoAxesColumn"/>最近监测指标<button className="if-link" onClick={()=>setModal('metrics')}>查看全部</button></h3>{chart.metrics.slice(0,5).map(m=><div key={m.name}><Icon name="ChartLine" size={13}/><span title={m.name}>{m.name}</span><b>{fmt(m.current)}</b><small title={`同口径配对${m.pairs}人`}>{m.delta==null?'—':`${m.delta>0?'+':''}${fmt(m.delta)}`}</small></div>)}{!chart.metrics.length&&<Empty>暂无监测指标</Empty>}</section>
 </div>
 <div className="if-detail-bottom">
 <section className="if-inner if-plan"><h3><Icon name="ClipboardList"/>干预方案<button className="if-link" onClick={()=>setModal('plan')}>查看详情</button></h3>{data.plan?<dl><dt>负责人</dt><dd>{record.owner||'未指定'}</dd><dt>截止日期</dt><dd>{record.dueDate||'未设置'}</dd><dt>支持措施</dt><dd className="if-plan-content" title={data.plan}>{data.plan}</dd></dl>:<p className="if-no-plan">教师尚未制定支持方案；学校可查看记录，待提交复核后处理。</p>}<div className="if-workflow">{teacher&&['方案已制定','跟踪中'].includes(record.status)&&<Button small onClick={()=>setModal('edit-plan')}>调整方案</Button>}<Button small onClick={()=>setModal('plan-history')}>方案修改历史</Button>{actions.map(a=><Button small primary={a!=='退回跟踪'} key={a} onClick={()=>setAction(a)}>{a}</Button>)}{!actions.length&&<small>{record.status==='已结案'?'已结案，仅供查阅':(teacher?'等待学校复核处理':'等待教师跟踪并提交复核')}</small>}</div></section>
 <section className="if-inner if-actions"><h3><Icon name="FileText"/>干预行动记录<Button small icon="Plus" disabled={record.status==='已结案'} onClick={()=>setAction('记录行动')}>记录行动</Button></h3><div className="if-events">{data.events.length?data.events.slice(-5).reverse().map(e=><div key={e.id}><i/><time>{dateTime(e.createdAt).split(' ')[0]}</time><button title={e.note} onClick={()=>setModal('events')}>{e.action} · {e.note}</button><span>已记录</span></div>):<Empty>暂无行动记录</Empty>}</div><button className="if-link" onClick={()=>setModal('events')}>查看全部 {data.events.length} 条</button></section>
 </div></>}</RemoteState></Panel>
 {data&&record&&chart&&<div className="if-bottom">
 <Panel title={<><Icon name="ChartLine"/>测评变化对照</>} className="if-effect" actions={<div className="if-bar-legend"><span><i/>前次</span><span><i/>本次</span><button className="if-link" onClick={()=>setModal('metrics')}>完整数据</button></div>}><Effect data={chart}/><p>{chart.previousWave?.name||'无可比历史'} → {chart.wave?.name||'暂无波次'} · 同学生配对，仅作测评变化参考</p></Panel>
 <Panel title={<><Icon name="CircleCheck"/>最近复核依据</>} className="if-conclusion" actions={<button className="if-link" onClick={()=>setModal('events')}>完整记录</button>}>{review?<><Tag>{review.action}</Tag><p title={review.note}>{review.note}</p><small>{review.actor} · {dateTime(review.createdAt)}</small></>:<p>尚无退回、复核通过或结案记录，学校处理后的依据将在此显示。</p>}<small>当前状态：{record.status}；结案不等同测评效果有效。</small></Panel>
 <Panel title={<><Icon name="ClipboardList"/>协作流程</>} className="si-guide"><ol><li>教师制定方案并跟踪行动</li><li>教师提交复核材料</li><li>学校退回补充或复核通过</li><li>学校核对依据后结案</li></ol><p>校内群体不足5人隐藏参照均分；缺测不补零。已结案仅供查阅。</p></Panel>
 </div>}
 {data&&action&&<SchoolActionDialog teacher={teacher} data={data} action={action} onClose={()=>setAction('')} onSaved={()=>{setAction('');refresh();}}/>}
 {modal==='edit-plan'&&<CasePlanEditor id={id} onClose={()=>setModal('')} onSaved={()=>{setModal('');refresh();}}/>}
 {data&&record&&chart&&modal&&modal!=='edit-plan'&&<Dialog title={{metrics:'监测指标与配对口径',plan:'干预方案详情',events:'干预行动与复核记录','plan-history':'方案修改历史'}[modal]||'详情'} onClose={()=>setModal('')}><div className="if-modal-body">
 {modal==='plan-history'&&<CasePlanHistory id={id}/>}
 {modal==='metrics'&&<><p>{chart.previousWave?.name||'无历史'} → {chart.wave?.name||'无波次'}</p><MetricTable data={chart}/><p className="if-help">{chart.method} {teacher?'参照仅来自当前负责班级同年级／学段。':'校内参照仅使用本校同年级／学段，未提供区域均分。'}</p></>}
 {modal==='plan'&&<><dl><dt>学生</dt><dd>{record.name} · {record.studentNo}</dd><dt>班级</dt><dd>{record.stage} · {record.grade} · {record.className}</dd><dt>状态</dt><dd>{record.status}</dd><dt>负责人</dt><dd>{record.owner||'未指定'}</dd><dt>截止日期</dt><dd>{record.dueDate||'未设置'}</dd></dl><pre>{data.plan||'尚未制定支持方案'}</pre></>}
 {modal==='events'&&(data.events.length?<ol className="if-history">{data.events.map(e=><li key={e.id}><strong>{e.action}</strong><small>{dateTime(e.createdAt)} · {e.actor}</small><p>{e.note}</p></li>)}</ol>:<Empty>暂无行动与复核记录</Empty>)}
 </div></Dialog>}
 </>;
}
function SchoolActionDialog({teacher,data,action,onClose,onSaved}:{teacher:boolean;data:SchoolCaseDetail;action:string;onClose:()=>void;onSaved:()=>void}){
 const api=teacher?teacherInterventionApi:schoolInterventionApi;
 const [current,setCurrent]=useState(data),[owner,setOwner]=useState(data.case.owner),[dueDate,setDueDate]=useState(data.case.dueDate),[plan,setPlan]=useState(data.plan);
 const [note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[needsRefresh,setNeedsRefresh]=useState(false),[refreshed,setRefreshed]=useState(false);const active=useRef(false);
 const allowed=action==='记录行动'?current.case.status!=='已结案':(teacher?({'未制定':['制定方案'],'方案已制定':['开始跟踪'],'跟踪中':['提交复核']} as Record<string,string[]>):({'待复核':['退回跟踪','复核通过'],'待结案':['结案']} as Record<string,string[]>))[current.case.status]?.includes(action)===true;
 async function refreshState(){
  if(active.current)return;active.current=true;setBusy(true);setError('');
  try{setCurrent(await api.detail(data.case.id,''));setNeedsRefresh(false);setRefreshed(true);}
  catch(e){setError((e as Error).message);setNeedsRefresh(true);}
  finally{active.current=false;setBusy(false);}
 }
 async function submit(e:React.FormEvent){
  e.preventDefault();if(active.current||needsRefresh||!allowed)return;active.current=true;setBusy(true);setError('');
  try{await (teacher?live.transitionCase(current.case.id,{action,note:note.trim(),expectedVersion:current.case.version,...(action==='制定方案'?{owner,plan,dueDate}: {})}):schoolInterventionApi.transition(current.case.id,{action,note:note.trim(),expectedVersion:current.case.version}));onSaved();}
  catch(e){setError((e as Error).message);setNeedsRefresh(true);setRefreshed(false);}
  finally{active.current=false;setBusy(false);}
 }
 return <Dialog title={`${action} · ${current.case.name}`} onClose={onClose} busy={busy}><form className="if-form" onSubmit={submit}>
 <p className="if-help">当前状态：{current.case.status} · 版本 {current.case.version}。{action==='结案'?'结案后不可重新开启，请填写结案依据。':'请记录可核对的执行情况或复核依据。'}</p>
 {refreshed&&<div className="if-help" role="status">已刷新最新状态，输入内容已保留。{allowed?'请核对最新记录后再次确认提交。':'当前状态已不允许此操作，请保留所需内容后关闭弹窗。'}{current.events.at(-1)&&<p>最近记录：{current.events.at(-1)!.action} · {current.events.at(-1)!.note}</p>}</div>}
 {teacher&&action==='制定方案'&&<><label>负责人<input aria-label="负责人" required value={owner} onChange={e=>setOwner(e.target.value)}/></label><label>截止日期<input aria-label="截止日期" type="date" required value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label><label>支持措施<textarea aria-label="支持措施" required maxLength={4000} rows={4} value={plan} onChange={e=>setPlan(e.target.value)}/></label></>}
 <label>处理说明<textarea aria-label="处理说明" rows={5} maxLength={4000} required value={note} onChange={e=>setNote(e.target.value)}/></label>
 {error&&<div className="if-error" role="alert">{error}<p>输入已保留。请在弹窗内刷新最新状态，核对处理记录后再提交。</p></div>}
 <div className="if-form-actions"><Button disabled={busy} onClick={onClose}>取消</Button>{(needsRefresh||refreshed)&&<Button disabled={busy} onClick={()=>void refreshState()}>刷新最新状态</Button>}<Button primary type="submit" disabled={busy||needsRefresh||!allowed||!note.trim()}>{busy?'处理中…':`确认${action}`}</Button></div>
 </form></Dialog>;
}
