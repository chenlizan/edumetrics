import {CasePlanHistory} from './CasePlanHistory';
import {useEffect,useRef,useState} from 'react';
import {Button,Icon,Metrics,Panel} from '../components/ui';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {emptyInterventionFilters,interventionApi} from '../services/intervention';
import type {CaseComparison,InterventionFilters,TargetDetail,TargetKind,TargetRow} from '../services/intervention';
import '../intervention-feedback.css';

const kinds:TargetKind[]=['school','class','student'];
const labels={school:'学校预警',class:'班级预警',student:'学生预警'};
const fmt=(v:number|null|undefined)=>v==null?'—':v.toFixed(1);
const time=(v:string)=>new Date(v).toLocaleString('zh-CN',{hour12:false});
const tone=(value:string)=>/高风险|效果不佳/.test(value)?'red':/中风险|跟踪中|待复核/.test(value)?'orange':/已制定|已结案|有效|待结案/.test(value)?'green':'blue';
function Tag({children}:{children:string}){return <span className={`if-tag ${tone(children)}`}>{children}</span>;}
function Empty({children}:{children:React.ReactNode}){return <div className="if-empty">{children}</div>;}
export function Trend({data}:{data:CaseComparison}){
 const rows=data.trend;const series=['target','peers','region'] as const;const colors=['#087bff','#10bc91','#ff9c32'];
 const x=(i:number)=>48+i*320/Math.max(1,rows.length-1),y=(v:number)=>109-v*.88;
 return <svg className="if-trend" viewBox="0 0 410 145" preserveAspectRatio="none" role="img" aria-label="对象与同口径参照测评趋势">
  {[0,20,40,60,80,100].map(v=><g key={v}><line x1="40" x2="388" y1={y(v)} y2={y(v)} stroke="#e4edf7"/><text x="32" y={y(v)+4} textAnchor="end" fill="#7285a4">{v}</text></g>)}
  {series.map((s,j)=><g key={s}>{rows.map((r,i)=>{const value=r[s].score,prev=rows[i-1]?.[s].score;return <g key={r.wave.id}>{i>0&&prev!=null&&value!=null&&<line x1={x(i-1)} x2={x(i)} y1={y(prev)} y2={y(value)} stroke={colors[j]} strokeWidth="2"/>}{value!=null&&<circle cx={x(i)} cy={y(value)} r="4" fill={colors[j]}><title>{r.wave.name}：{fmt(value)}分，有效{r[s].count}人</title></circle>}</g>;})}</g>)}
  {rows.map((r,i)=><text key={r.wave.id} x={x(i)} y="134" textAnchor="middle" fill="#536a90"><title>{r.wave.name}</title>{r.wave.name.length>8?r.wave.date:r.wave.name}</text>)}
  {!rows.some(r=>r.target.score!=null)&&<text x="216" y="70" textAnchor="middle" fill="#7c8eaa">暂无足够的对象测评样本</text>}
 </svg>;
}
export function Effect({data}:{data:CaseComparison}){
 const rows=data.metrics.slice(0,6),step=570/Math.max(rows.length,1);
 return <svg className="if-effect-chart" viewBox="0 0 640 145" preserveAspectRatio="none" role="img" aria-label="同口径配对测评前后比较">
 {[0,20,40,60,80,100].map(v=><g key={v}><line x1="36" x2="625" y1={110-v*.95} y2={110-v*.95} stroke="#e6edf6"/><text x="27" y={114-v*.95} fill="#7082a3" textAnchor="end">{v}</text></g>)}
 {rows.map((r,i)=><g key={r.name}><title>{r.name}：前{fmt(r.before)}，后{fmt(r.after)}，配对{r.pairs}人</title>{[r.before,r.after].map((v,j)=>v!=null&&<g key={j}><rect x={48+i*step+j*step*.31} y={110-v*.95} width={step*.28} height={v*.95} fill={j?'#2ac59c':'#2387ff'}/><text x={48+i*step+j*step*.31+step*.14} y={104-v*.95} textAnchor="middle" fill="#42597d">{fmt(v)}</text></g>)}<text x={48+i*step+step*.3} y="135" textAnchor="middle" fill="#5d7393">{r.name.length>6?r.name.slice(0,6)+'…':r.name}</text></g>)}
 {!rows.some(r=>r.before!=null)&&<text x="330" y="75" textAnchor="middle" fill="#7c8eaa">暂无足够的同口径配对样本</text>}
 </svg>;
}
export function MetricTable({data}:{data:CaseComparison}){return <div className="if-modal-table"><table><thead><tr><th>指标</th><th>本次</th><th>有效数</th><th>前次配对</th><th>本次配对</th><th>变化</th><th>配对数</th></tr></thead><tbody>{data.metrics.map(r=><tr key={r.name}><td>{r.name}</td><td>{fmt(r.current)}</td><td>{r.count}</td><td>{fmt(r.before)}</td><td>{fmt(r.after)}</td><td>{fmt(r.delta)}</td><td>{r.pairs}</td></tr>)}</tbody></table></div>;}
function ActionDialog({data,action,waveId,onClose,onSaved}:{data:TargetDetail;action:string;waveId:string;onClose:()=>void;onSaved:()=>void}){
 const [owner,setOwner]=useState(data.plan.owner),[plan,setPlan]=useState(data.plan.content),[dueDate,setDueDate]=useState(data.plan.dueDate),[note,setNote]=useState(''),[outcome,setOutcome]=useState('待观察'),[busy,setBusy]=useState(false),[error,setError]=useState('');const active=useRef(false);
 async function submit(e:React.FormEvent){e.preventDefault();if(active.current)return;active.current=true;setBusy(true);setError('');try{const input={expectedVersion:data.plan.version,note:note.trim()};if(action==='效果评估')await interventionApi.evaluate(data.target.kind,data.target.id,{...input,outcome,waveId});else await interventionApi.transition(data.target.kind,data.target.id,{...input,action,...(action==='制定方案'?{owner:owner.trim(),plan:plan.trim(),dueDate}:{})});onSaved();}catch(e){setError((e as Error).message);}finally{active.current=false;setBusy(false);}}
 return <Dialog title={`${action} · ${data.target.name}`} busy={busy} onClose={onClose}><form className="if-form" onSubmit={submit}>
 {action==='制定方案'&&<><label>负责人<input aria-label="方案负责人" value={owner} maxLength={100} required onChange={e=>setOwner(e.target.value)}/></label><label>截止日期<input aria-label="方案截止日期" type="date" value={dueDate} required onChange={e=>setDueDate(e.target.value)}/></label><label>支持方案<textarea aria-label="支持方案" rows={4} value={plan} maxLength={10000} required onChange={e=>setPlan(e.target.value)} placeholder="填写支持目标、具体措施与跟踪安排"/></label></>}
 {action==='效果评估'&&<><label>人工评估结论<select aria-label="人工评估结论" value={outcome} onChange={e=>setOutcome(e.target.value)}>{['待观察','有效','无明显改善','效果不佳'].map(v=><option key={v}>{v}</option>)}</select></label><p className="if-help">保存所选波次的比较快照与评估依据。测评变化不等同干预因果效果；没有可比成绩时请说明定性证据。</p></>}
 <label>{action==='效果评估'?'评估依据':'处理说明'}<textarea aria-label="处理说明" rows={4} required maxLength={4000} value={note} onChange={e=>setNote(e.target.value)} placeholder="填写可核对的执行记录、复核依据或后续安排"/></label>
 {error&&<div className="if-error" role="alert">{error}{/刷新|变化/.test(error)&&<p>请关闭弹窗后点击“刷新详情”获取最新版本，再核对后操作。此处不会自动覆盖他人修改。</p>}</div>}
 <div className="if-form-actions"><Button disabled={busy} onClick={onClose}>取消</Button><Button primary type="submit" disabled={busy||!note.trim()||(action==='制定方案'&&(!owner.trim()||!plan.trim()||!dueDate))}>{busy?'保存中…':`确认${action}`}</Button></div>
 </form></Dialog>;
}

export default function InterventionFeedback(){const remote=useRemote(interventionApi.options,'intervention-options');return <div className="intervention-feedback"><RemoteState remote={remote}>{remote.data&&<InterventionContent options={remote.data}/>}</RemoteState></div>;}
function InterventionContent({options}:{options:Awaited<ReturnType<typeof interventionApi.options>>}){
 const [draft,setDraft]=useState(emptyInterventionFilters),[filters,setFilters]=useState(emptyInterventionFilters),[kind,setKind]=useState<TargetKind>('class'),[page,setPage]=useState(1),[selected,setSelected]=useState<{kind:TargetKind;id:string}|null>(null),[checked,setChecked]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0),[wave,setWave]=useState('');
 const list=useRemote(()=>interventionApi.list(filters,kind,page),JSON.stringify([filters,kind,page,revision]));
 const examples=useRemote(interventionApi.examples,`examples-${revision}`);
 const chosen=selected??(list.data?.items[0]?{kind,id:list.data.items[0].id}:null);
 const commit=(f:InterventionFilters)=>{setFilters(f);setPage(1);setSelected(null);setChecked([]);setError('');};
 useEffect(()=>{const handler=(e:Event)=>{const q=String((e as CustomEvent).detail);setDraft(v=>({...v,q}));setFilters(v=>({...v,q}));setPage(1);setSelected(null);setChecked([]);};window.addEventListener('edumetrics:intervention-search',handler);return()=>window.removeEventListener('edumetrics:intervention-search',handler);},[]);
 async function download(report=false){if(busy)return;setBusy(true);setError('');try{if(report)await interventionApi.report(filters,kind);else await interventionApi.export(filters,kind,checked);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 function choose(target:{kind:TargetKind;id:string}){setSelected(target);}
 function refresh(){if(chosen)setSelected(chosen);setRevision(v=>v+1);}
 const availableClasses=options.classes.filter(c=>(!draft.schoolId||c.schoolId===draft.schoolId)&&(!draft.grade||c.grade===draft.grade));
 const stats=list.data?.summary;
 return <>
 <div className="if-title"><div><h1><Icon name="Heart" size={33}/>区域干预反馈闭环管理</h1><p>识别预警学校、班级与学生，制定方案、跟踪过程并评估区域改进效果</p></div><div><span>数据读取时间：{list.data?time(list.data.asOf):'—'}</span><Button icon="Download" disabled={!list.data||busy} onClick={()=>void download(true)}>导出报告</Button></div></div>
 <form className="if-filters" onSubmit={e=>{e.preventDefault();commit(draft);}}>
 <label>预警级别<select aria-label="预警级别" value={draft.risk} onChange={e=>setDraft({...draft,risk:e.target.value})}><option value="">全部</option>{options.risks.map(v=><option key={v}>{v}</option>)}</select></label>
 <label>学校<select aria-label="学校" value={draft.schoolId} onChange={e=>setDraft({...draft,schoolId:e.target.value,grade:'',classId:''})}><option value="">全部学校</option>{options.schools.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
 <label>年级<select aria-label="年级" value={draft.grade} onChange={e=>setDraft({...draft,grade:e.target.value,classId:''})}><option value="">全部年级</option>{[...new Set(options.classes.filter(c=>!draft.schoolId||c.schoolId===draft.schoolId).map(c=>c.grade))].sort().map(v=><option key={v}>{v}</option>)}</select></label>
 <label>班级<select aria-label="班级" value={draft.classId} onChange={e=>setDraft({...draft,classId:e.target.value})}><option value="">全部班级</option>{availableClasses.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
 <label>预警主题<select aria-label="预警主题" value={draft.topic} onChange={e=>setDraft({...draft,topic:e.target.value})}><option value="">全部主题</option>{options.topics.map(v=><option key={v}>{v}</option>)}</select></label>
 <label>状态<select aria-label="状态" value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}><option value="">全部状态</option>{options.statuses.map(v=><option key={v}>{v}</option>)}</select></label><Button type="submit" primary>查询</Button><Button onClick={()=>{setDraft(emptyInterventionFilters);commit(emptyInterventionFilters);}}>重置</Button>
 </form>
 {error&&<p role="alert" className="if-error">{error}</p>}
 <RemoteState remote={list}>{stats&&list.data&&<>
 <Metrics items={[
 {label:'预警建档学生数',value:String(stats.students),unit:'人',foot:'当前筛选相关学生',icon:'TriangleAlert',color:'red'},
 {label:'涉及预警班级数',value:String(stats.classes),unit:'个',foot:'当前筛选涉及班级',icon:'Building2',color:'blue'},
 {label:'已制定方案',value:String(stats.plans),unit:'项',foot:`当前层级覆盖率 ${fmt(stats.coverage)}%`,icon:'ClipboardList',color:'green'},
 {label:'跟踪中方案',value:String(stats.tracking),unit:'项',foot:'当前对象层级 · 实时状态',icon:'Clock',color:'orange'},
 {label:'人工评估有效率',value:fmt(stats.effectRate),unit:stats.effectRate==null?'':'%',foot:`有效 ${stats.effective} / 已评估 ${stats.evaluated}`,icon:'ChartNoAxesColumn',color:'purple'},
 ]}/>
 <div className="if-board">
 <Panel title="预警对象列表" className="if-roster" actions={<Button small icon="Download" disabled={busy} onClick={()=>void download(false)}>{checked.length?`导出勾选(${checked.length})`:'导出数据'}</Button>}>
 <div className="if-tabs" role="tablist" aria-label="预警对象层级">{kinds.map(k=><button key={k} role="tab" aria-selected={kind===k} className={kind===k?'active':''} onClick={()=>{setKind(k);setPage(1);setSelected(null);setChecked([]);}}>{labels[k]}（{list.data!.counts[k]}）</button>)}</div>
 <div className="if-roster-scroll"><table><thead><tr><th><input type="checkbox" aria-label="勾选本页全部对象" checked={list.data.items.length>0&&list.data.items.every(r=>checked.includes(r.id))} onChange={e=>setChecked(e.target.checked?list.data!.items.map(r=>r.id):[])}/></th><th>{kind==='class'?'班级名称':kind==='school'?'学校名称':'学生姓名'}</th><th>所属学校</th><th>年级</th><th>预警级别</th><th>主要预警主题</th><th>人数</th><th>状态</th><th>操作</th></tr></thead><tbody>{list.data.items.map(r=><tr key={r.id} className={chosen?.id===r.id&&chosen.kind===kind?'selected':''}><td><input aria-label={`勾选${r.name}`} type="checkbox" checked={checked.includes(r.id)} onChange={e=>setChecked(e.target.checked?[...checked,r.id]:checked.filter(id=>id!==r.id))}/></td><td title={r.name}><button onClick={()=>choose({kind,id:r.id})}>{r.name}</button></td><td title={r.school}>{r.school}</td><td>{r.grade||'—'}</td><td><Tag>{r.risk}</Tag></td><td title={r.topics.join('、')}>{r.topics.join('、')||'—'}</td><td>{r.count}</td><td><Tag>{r.status}</Tag></td><td><button onClick={()=>choose({kind,id:r.id})}>查看</button></td></tr>)}</tbody></table>{!list.data.items.length&&<Empty>暂无符合条件的预警对象</Empty>}</div>
 <div className="if-list-footer"><Pager page={page} size={8} total={list.data.total} onChange={p=>{setPage(p);setSelected(null);setChecked([]);}}/><small>来源：已有人工建档 · 含已结案记录</small></div>
 </Panel>
 {chosen?<TargetPanels key={`${chosen.kind}-${chosen.id}-${revision}`} selected={chosen} wave={wave} setWave={setWave} options={options} examples={examples} onSelect={choose} onRefresh={refresh}/>:<Panel title="预警对象详情" className="if-detail"><Empty>请选择一个预警对象查看方案与行动</Empty></Panel>}
 </div>
 <div className="if-footnote"><span>学校／班级独立方案与学生个案分别管理；详情展示完整对象，列表可按主题和级别筛选。</span><span>预警标签来自人工建档 · 自动触发规则未配置</span></div>
 </>}</RemoteState>
 </>;
}
function TargetPanels({selected,wave,setWave,options,examples,onSelect,onRefresh}:{wave:string;setWave:(value:string)=>void;selected:{kind:TargetKind;id:string};options:Awaited<ReturnType<typeof interventionApi.options>>;examples:ReturnType<typeof useRemote<{items:TargetRow[]}>>;onSelect:(target:{kind:TargetKind;id:string})=>void;onRefresh:()=>void}){
 const [modal,setModal]=useState(''),[action,setAction]=useState('');
 const remote=useRemote(()=>interventionApi.detail(selected.kind,selected.id,wave),JSON.stringify([selected,wave]));
 const data=remote.data;
 const actions:Record<string,string[]>={'未制定':['制定方案'],'方案已制定':['开始跟踪'],'跟踪中':['提交复核'],'待复核':['退回跟踪','复核通过'],'待结案':['结案'],'已结案':[]};
 return <><Panel title="预警对象详情" className="if-detail" actions={<button className="if-link" onClick={()=>document.querySelector('.if-roster')?.scrollIntoView({behavior:'smooth',block:'nearest'})}><Icon name="ChevronLeft" size={12}/>返回列表</button>}>
 <RemoteState remote={remote}>{data&&<>
 <div className="if-object"><Icon name={selected.kind==='student'?'User':'Building2'} size={20}/><strong>{data.target.school} {selected.kind==='school'?'':`${data.target.name.includes(data.target.grade)?'':data.target.grade} ${data.target.name}`}</strong><Tag>{data.target.risk}</Tag><Tag>{data.plan.status}</Tag></div>
 <p className="if-object-meta">当前名册 {data.target.students} 人 ｜ 预警建档 {data.target.count} 人（{data.target.students?(data.target.count/data.target.students*100).toFixed(1):'—'}%） ｜ 主要主题：{data.target.topics.join('、')||'未标注'}</p>
 <div className="if-detail-top">
 <section className="if-inner"><h3><Icon name="ChartLine"/>监测指标与趋势<span className="if-line-legend"><i/>本对象<i/>同年级/学段<i/>区域</span></h3><Trend data={data.comparison}/><select className="if-wave" aria-label="监测波次" value={wave||data.comparison.wave?.id||''} onChange={e=>setWave(e.target.value)}>{!options.waves.length&&<option value="">暂无监测波次</option>}{options.waves.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></section>
 <section className="if-inner if-current"><h3><Icon name="ChartNoAxesColumn"/>最近监测指标<button className="if-link" onClick={()=>setModal('metrics')}>查看全部</button></h3>{data.comparison.metrics.slice(0,5).map(m=><div key={m.name}><Icon name="ChartLine" size={13}/><span title={m.name}>{m.name}</span><b>{fmt(m.current)}</b><small title={`同口径配对${m.pairs}人`}>{m.delta==null?'—':`${m.delta>0?'+':''}${fmt(m.delta)}`}</small></div>)}{!data.comparison.metrics.length&&<Empty>暂无监测指标</Empty>}</section>
 </div>
 <div className="if-detail-bottom">
 <section className="if-inner if-plan"><h3><Icon name="ClipboardList"/>干预方案<button className="if-link" onClick={()=>setModal('plan')}>查看详情 <Icon name="ChevronRight" size={12}/></button></h3>{data.plan.content?<><dl><dt>方案范围</dt><dd>{data.target.name} · {labels[selected.kind]}</dd><dt>负责人</dt><dd>{data.plan.owner}</dd><dt>截止日期</dt><dd>{data.plan.dueDate}</dd><dt>支持措施</dt><dd className="if-plan-content" title={data.plan.content}>{data.plan.content}</dd></dl></>:<p className="if-no-plan">尚未制定独立支持方案，请明确目标、负责人和跟踪安排。</p>}<div className="if-workflow">{selected.kind==='student'&&data.plan.id&&<Button small onClick={()=>setModal('plan-history')}>方案修改历史</Button>}{(actions[data.plan.status]||[]).map(a=><Button small primary={a!=='退回跟踪'} key={a} onClick={()=>setAction(a)}>{a}</Button>)}<button className="if-link" onClick={remote.retry}>刷新详情</button></div></section>
 <section className="if-inner if-actions"><h3><Icon name="FileText"/>干预行动记录<Button small icon="Plus" disabled={data.plan.status==='已结案'||!data.plan.id} onClick={()=>setAction('记录行动')}>记录行动</Button></h3><div className="if-events">{data.events.length?data.events.slice(-5).reverse().map(e=><div key={e.id}><i/><time>{time(e.createdAt).split(' ')[0]}</time><button title={e.note} onClick={()=>setModal('events')}>{e.action} · {e.note}</button><span>已记录</span></div>):<Empty>暂无行动记录</Empty>}</div><button className="if-link" onClick={()=>setModal('events')}>查看全部 {data.events.length} 条</button></section>
 </div>
 </>}</RemoteState>
 </Panel>
 {data&&<div className="if-bottom">
 <Panel title={<><Icon name="FileText"/>干预效果对照</>} className="if-effect" actions={<div className="if-bar-legend"><span><i/>前次</span><span><i/>本次</span><button className="if-link" onClick={()=>setModal('metrics')}>完整数据</button></div>}><Effect data={data.comparison}/><p>{data.comparison.previousWave?.name||'无可比历史'} → {data.comparison.wave?.name||'暂无波次'} · 同学生配对，仅作测评变化参考</p></Panel>
 <Panel title={<><Icon name="CircleCheck"/>评估结论 {data.evaluations[0]&&<Tag>{data.evaluations[0].outcome}</Tag>}</>} className="if-conclusion" actions={<button className="if-link" onClick={()=>setModal('evaluations')}>历史</button>}>
 {data.evaluations[0]?<><p title={data.evaluations[0].note}>{data.evaluations[0].note}</p><small>{data.evaluations[0].actor} · {time(data.evaluations[0].createdAt)}<br/>人工评估 · 依据已留存</small></>:<p>尚未填写人工评估。请结合执行记录、测评变化与其他证据形成结论。</p>}<Button small primary disabled={!data.plan.content} onClick={()=>setAction('效果评估')}>填写效果评估</Button><small>有效率仅统计已评估结论，不代表因果效果。</small>
 </Panel>
 <Panel title={<><Icon name="Star"/>典型案例推荐</>} className="if-examples" actions={<button className="if-link" onClick={()=>setModal('examples')}>查看全部</button>}><RemoteState remote={examples}>{examples.data?.items.length?examples.data.items.slice(0,2).map(r=><button key={`${r.kind}-${r.id}`} onClick={()=>onSelect({kind:r.kind,id:r.id})}><img src="/assets/classroom.png" alt="通用课堂配图"/><span><b>{r.name}的支持记录</b><small>{r.school} · 已结案<br/>最近人工评估：有效</small></span></button>):<Empty>暂无已结案且人工评估有效的案例</Empty>}</RemoteState></Panel>
 </div>}
 {data&&action&&<ActionDialog data={data} action={action} waveId={wave||data.comparison.wave?.id||''} onClose={()=>setAction('')} onSaved={()=>{setAction('');onRefresh();}}/>}
 {data&&modal&&<Dialog title={{metrics:'监测指标与配对口径',plan:'干预方案详情',events:'干预行动记录',evaluations:'人工评估历史',examples:'典型案例 · 区域内参考','plan-history':'方案修改历史'}[modal]||'详情'} onClose={()=>setModal('')}><div className="if-modal-body">
 {modal==='plan-history'&&data.plan.id&&<CasePlanHistory id={data.plan.id}/>}
 {modal==='metrics'&&<><p>{data.comparison.previousWave?.name||'无历史'} → {data.comparison.wave?.name||'无波次'}</p><MetricTable data={data.comparison}/><p className="if-help">{data.comparison.method}</p></>}
 {modal==='plan'&&<><dl><dt>对象</dt><dd>{data.target.school} · {data.target.name}</dd><dt>状态</dt><dd>{data.plan.status}</dd><dt>负责人</dt><dd>{data.plan.owner||'未指定'}</dd><dt>截止日期</dt><dd>{data.plan.dueDate||'未设置'}</dd></dl><pre>{data.plan.content||'尚未制定独立方案'}</pre><h3>相关学生个案（{data.members.length}）</h3><div className="if-member-list">{data.members.map(m=><button key={m.id} onClick={()=>{setModal('');onSelect({kind:'student',id:m.id});}}>{m.name}<Tag>{m.status}</Tag><Icon name="ChevronRight" size={14}/></button>)}</div></>}
 {modal==='events'&&(data.events.length?<ol className="if-history">{data.events.map(e=><li key={e.id}><strong>{e.action}</strong><small>{time(e.createdAt)} · {e.actor}</small><p>{e.note}</p></li>)}</ol>:<Empty>暂无行动记录</Empty>)}
 {modal==='evaluations'&&(data.evaluations.length?<div className="if-history">{data.evaluations.map(r=><article key={r.id}><h3><Tag>{r.outcome}</Tag> {r.actor}</h3><small>{time(r.createdAt)} · 对象版本 {r.version}</small><p>{r.note}</p><p className="if-help">保存快照：{r.snapshot.previousWave?.name||'无历史'} → {r.snapshot.wave?.name||'无波次'}</p><MetricTable data={r.snapshot}/></article>)}</div>:<Empty>暂无人工评估记录</Empty>)}
 {modal==='examples'&&<RemoteState remote={examples}>{examples.data?.items.length?<div className="if-member-list">{examples.data.items.map(r=><button key={`${r.kind}-${r.id}`} onClick={()=>{setModal('');onSelect({kind:r.kind,id:r.id});}}>{r.school} · {r.name}<Tag>已结案</Tag><Icon name="ChevronRight" size={14}/></button>)}</div>:<Empty>暂无符合条件的案例</Empty>}</RemoteState>}
 </div></Dialog>}
 </>;
}
