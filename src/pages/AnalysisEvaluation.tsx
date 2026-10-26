import { useEffect, useRef, useState } from 'react';
import { Button, Icon, Metrics, Panel } from '../components/ui';
import { Dialog, Pager, RemoteState, useRemote } from './Settings';
import { analysisApi, emptyAnalysisFilters } from '../services/analysis';
import type { AnalysisData, AnalysisFilters, AnalysisReport, Measure, SchoolAnalysis } from '../services/analysis';
import '../analysis-evaluation.css';

const tabs = ['区域分析报告','学校对比分析','公平与差异分析','增值评价'];
const fmt=(v:number|null|undefined)=>v==null?'—':v.toFixed(1);
const signed=(v:number|null)=>v==null?'—':`${v>0?'+':''}${v.toFixed(1)}`;
const colors=['#2586ff','#30c9b5','#ffad36','#9b64ff','#5d7498','#eb7096'];
const quadrants=['均分较高 · 变化非负','均分较高 · 变化为负','均分较低 · 变化非负','均分较低 · 变化为负'];
const pointColor=['#1682ff','#ffa61b','#09ba8c','#ff797b'];
function Empty({children}:{children:React.ReactNode}) {return <div className="ae-empty">{children}</div>;}
function Ranking({schools}:{schools:SchoolAnalysis[]}) {
 const rows=schools.filter(s=>s.rank!==null).slice(0,10);
 return <svg role="img" aria-label="学校均分前十排名" viewBox="0 0 430 260" className="ae-chart ae-ranking">
  <text x="4" y="16" fill="#7485a3">排名</text><text x="56" y="16" fill="#7485a3">学校</text><text x="183" y="16" fill="#7485a3">{rows.length?'发展指数 / 主题均分':'暂无可排名学校'}</text>
  {!rows.length&&<text x="215" y="125" textAnchor="middle" fill="#7485a3">暂无有效样本达到5人的学校</text>}
  {rows.map((s,i)=><g key={s.id}><title>{s.name}：{fmt(s.average)}，有效{s.count}人</title><rect x="11" y={28+i*20} width="20" height="16" rx="4" fill={i===0?'#ff7779':i<3?'#ffb13d':'#e7eef8'}/><text x="21" y={40+i*20} textAnchor="middle" fill={i<3?'white':'#3a5581'}>{s.rank}</text><text x="56" y={40+i*20} fill="#283f64">{s.name.length>8?s.name.slice(0,8)+'…':s.name}</text><rect x="183" y={28+i*20} width={Math.max(0,Math.min(100,s.average??0))*1.9} height="14" rx="3" fill={i===0?'#087aff':i===2?'#30c5ce':i<3?'#57a7ff':'#a6d5ff'}/><text x={190+Math.max(0,Math.min(100,s.average??0))*1.9} y={40+i*20} fill="#294773">{fmt(s.average)}</text></g>)}
  <line x1="183" x2="373" y1="237" y2="237" stroke="#b7c8df"/>{[0,20,40,60,80,100].map(n=><text key={n} x={183+n*1.9} y="254" fill="#6c81a3" textAnchor="middle">{n}</text>)}
 </svg>;
}
function Scatter({data,attention}:{data:AnalysisData;attention:boolean}) {
 const points=data.schools.filter(s=>s.average!=null&&s.delta!=null&&(!attention||s.attention>0));
 const max=Math.max(10,...points.map(s=>Math.abs(s.delta!)))*1.15;
 const x=(v:number)=>48+v*3.48, y=(v:number)=>131-v/max*92;
 const baseline=data.summary.average??50;
 return <svg role="img" aria-label="学校均分与配对变化四象限图" viewBox="0 0 430 260" className="ae-chart">
  <rect x="48" y="35" width="348" height="192" fill="#f4f8ff"/>
  {[-1,-.5,0,.5,1].map(t=><g key={t}><line x1="48" x2="396" y1={y(t*max)} y2={y(t*max)} stroke="#dce6f3"/><text x="40" y={y(t*max)+4} textAnchor="end" fill="#667d9d">{(t*max).toFixed(0)}</text></g>)}
  {[0,25,50,75,100].map(n=><g key={n}><text x={x(n)} y="243" textAnchor="middle" fill="#667d9d">{n}</text></g>)}
  <line x1={x(baseline)} x2={x(baseline)} y1="35" y2="227" stroke="#819bc3" strokeDasharray="4 4"/><line x1="48" x2="396" y1="131" y2="131" stroke="#819bc3" strokeDasharray="4 4"/>
  <text x="54" y="24" fill="#6082ac">配对平均变化（分）</text><text x="310" y="257" fill="#6082ac">本次均分</text>
  <text x="55" y="51" fill="#a0acc1">均分较低 · 非负</text><text x="286" y="51" fill="#a0acc1">均分较高 · 非负</text><text x="55" y="216" fill="#a0acc1">均分较低 · 负</text><text x="286" y="216" fill="#a0acc1">均分较高 · 负</text>
  {points.map(s=><circle key={s.id} cx={x(s.average!)} cy={y(s.delta!)} r="4.2" stroke="white" strokeWidth="1" fill={pointColor[(s.average!>=baseline?0:2)+(s.delta!>=0?0:1)]}><title>{s.name}：均分{fmt(s.average)}，变化{signed(s.delta)}，配对{s.pairs}人</title></circle>)}
  {!points.length&&<text x="225" y="113" textAnchor="middle" fill="#6c819f">暂无足够的可比配对样本</text>}
 </svg>;
}
function Distribution({groups}:{groups:(Measure & {name:string})[]}) {
 const max=Math.max(50,...groups.flatMap(g=>g.distribution??[]));
 const width=58/Math.max(1,groups.length);
 return <svg role="img" aria-label="不同群体分数区间分布" viewBox="0 0 430 260" className="ae-chart">
 <text x="8" y="19" fill="#6982a8">有效样本占比（%）</text>
 {[0,1,2,3,4,5].map(n=><g key={n}><line x1="42" x2="416" y1={218-n*34.4} y2={218-n*34.4} stroke="#e0e8f2"/><text x="33" y={222-n*34.4} textAnchor="end" fill="#6c81a3">{Math.round(n*max/5)}</text></g>)}
 {['<60','60–<75','75–<85','≥85'].map((label,i)=><g key={label}><text x={88+i*93} y="240" textAnchor="middle" fill="#627b9f">{label}</text>{groups.map((g,j)=>g.distribution&&<rect key={g.name} x={59+i*93+j*width} y={218-g.distribution[i]/max*172} width={Math.max(2,width-2)} height={g.distribution[i]/max*172} fill={colors[j%colors.length]}><title>{g.name}：{label}分 {g.distribution[i]}%，有效{g.count}人</title></rect>)}</g>)}
 {!groups.some(g=>g.distribution)&&<text x="227" y="120" textAnchor="middle" fill="#6c819f">暂无足够的有效样本</text>}
 </svg>;
}
function StatsTable({rows}:{rows:(Measure & {name:string})[]}) {
 return <div className="ae-table-scroll"><table><thead><tr>{['学校 / 群体','有效 / 名册','均分','配对数','变化（分）','标准差（分）'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.name}><td title={r.name}>{r.name}</td><td>{r.count} / {r.students}</td><td>{fmt(r.average)}</td><td>{r.pairs}</td><td>{signed(r.delta)}</td><td>{fmt(r.dispersion)}</td></tr>)}</tbody></table></div>;
}
function ReportDialog({filters,initial,onClose,onGenerate,busy,parentError}:{filters:AnalysisFilters;initial:AnalysisReport|null;onClose:()=>void;onGenerate:()=>void;busy:boolean;parentError:string}) {
 const [page,setPage]=useState(1),[selected,setSelected]=useState(initial),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const remote=useRemote(()=>analysisApi.reports(filters,page),JSON.stringify([filters,page,initial?.id]));
 useEffect(()=>setSelected(initial),[initial]);
 async function open(id:string){setLoading(true);setError('');try{setSelected(await analysisApi.report(id));}catch(e){setError((e as Error).message);}finally{setLoading(false);}}
 async function save(){if(!selected)return;try{await analysisApi.exportReport(selected.id);}catch(e){setError((e as Error).message);}}
 return <Dialog title={selected?'已保存的区域分析报告':'报告历史 · 当前筛选范围'} busy={busy||loading} onClose={onClose}>
  {(error||parentError)&&<p role="alert" className="ae-error">{error||parentError}</p>}
  {selected?<><div className="ae-report-heading"><h3>{selected.title}</h3><small>{new Date(selected.createdAt).toLocaleString('zh-CN')} · 编号 {selected.id}</small></div><p>学校范围：{selected.snapshot.filters.schoolId?selected.snapshot.schools[0]?.name||'无学校':'全部学校'} · 学段：{selected.snapshot.filters.stage||'全部'} · 比较波次：{selected.snapshot.previousWave?.name||'无可比波次'}</p><ol className="ae-report-findings">{selected.snapshot.findings.map(t=><li key={t}>{t}</li>)}</ol><StatsTable rows={selected.snapshot.schools}/><p className="ae-method">{selected.snapshot.methodNote}</p><div className="ae-modal-actions"><Button onClick={()=>setSelected(null)}>返回报告历史</Button><Button primary icon="Download" onClick={save}>下载报告 HTML</Button></div></>:<><RemoteState remote={remote}>{remote.data?.items.length?<div className="ae-report-list">{remote.data.items.map(r=><button key={r.id} disabled={loading} onClick={()=>open(r.id)}><span>{r.title}</span><small>{new Date(r.createdAt).toLocaleString('zh-CN')}</small><Icon name="ChevronRight" size={16}/></button>)}<Pager page={page} total={remote.data.total} size={10} onChange={setPage}/></div>:<Empty>当前范围尚未生成报告</Empty>}</RemoteState><div className="ae-modal-actions"><Button primary disabled={busy} onClick={onGenerate}>{busy?'正在生成…':'生成当前范围报告'}</Button></div></>}
 </Dialog>;
}

export default function AnalysisEvaluation() {
 const options=useRemote(analysisApi.options,'analysis-options');
 return <div className="analysis-evaluation"><RemoteState remote={options}>{options.data&&<AnalysisContent options={options.data}/>}</RemoteState></div>;
}
function AnalysisContent({options}:{options:Awaited<ReturnType<typeof analysisApi.options>>}) {
 const defaults={...emptyAnalysisFilters,waveId:options.defaultWaveId};
 const [draft,setDraft]=useState(defaults),[filters,setFilters]=useState(defaults),[tab,setTab]=useState(0),[draftTab,setDraftTab]=useState(0);
 const [page,setPage]=useState(1),[search,setSearch]=useState(''),[group,setGroup]=useState<'stage'|'grade'>('stage'),[attention,setAttention]=useState(false),[compare,setCompare]=useState<string[]>([]);
 const [detail,setDetail]=useState<SchoolAnalysis|null>(null),[rankOpen,setRankOpen]=useState(false),[reportsOpen,setReportsOpen]=useState(false),[saved,setSaved]=useState<AnalysisReport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const busyRef=useRef(false),chartsRef=useRef<HTMLDivElement>(null);
 const remote=useRemote(()=>analysisApi.overview(filters),JSON.stringify(filters));
 const data=remote.data;
 useEffect(()=>{const handler=(e:Event)=>{setSearch(String((e as CustomEvent).detail));setPage(1);};window.addEventListener('edumetrics:analysis-search',handler);return()=>window.removeEventListener('edumetrics:analysis-search',handler);},[]);
 const commit=(f:AnalysisFilters)=>{setFilters(f);setPage(1);setSearch('');setCompare([]);setError('');setDetail(null);setAttention(false);};
 async function action(fn:()=>Promise<void>){if(busyRef.current)return;busyRef.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError((e as Error).message);}finally{setBusy(false);busyRef.current=false;}}
 function generate(){void action(async()=>{const result=await analysisApi.generate(filters);setSaved(result);setReportsOpen(true);remote.retry();});}
 function addCompare(id:string){setCompare(prev=>prev.includes(id)?prev:prev.length<4?[...prev,id]:prev);setTab(1);setDraftTab(1);}
 function downloadCharts(){
  if(!chartsRef.current||!data)return;
  const svgs=Array.from(chartsRef.current.querySelectorAll('svg.ae-chart'));
  const title=['学校均分排名','学校均分与配对变化','群体分数区间分布'];
  const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const markup=`<svg xmlns="http://www.w3.org/2000/svg" width="1350" height="360" viewBox="0 0 1350 360"><rect width="1350" height="360" fill="white"/><style>text{font:14px Arial,"Microsoft YaHei",sans-serif}</style><text x="20" y="24">${escape(`${data.region} · ${data.wave?.name||'无波次'} · ${data.themeName} · ${filters.stage||'全部学段'} · ${filters.schoolId?data.schools[0]?.name||'无学校':'全部学校'} · ${group==='stage'?'按学段':'按年级'} · ${attention?'仅含关注学生学校':'全部学校散点'}`)}</text>${svgs.map((s,i)=>`<g transform="translate(${i*450+10},42)"><text x="8" y="15">${title[i]}</text><svg x="0" y="25" width="430" height="260" viewBox="0 0 430 260">${s.innerHTML}</svg></g>`).join('')}<text x="20" y="342">样本不足5不展示；分数变化与标准差为描述统计，非正式增值或公平评价。数据读取：${escape(data.asOf)}</text></svg>`;
  const url=URL.createObjectURL(new Blob([markup],{type:'image/svg+xml'}));const a=document.createElement('a');a.href=url;a.download='区域分析图表.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const allGroups=data?.groups[group]??[];
 const chartGroups=allGroups.length>6?[...allGroups.slice(0,5),allGroups[allGroups.length-1]]:allGroups;
 const filtered=data?.schools.filter(s=>s.name.includes(search.trim()))??[];
 const displayed=filtered.slice((page-1)*10,page*10);
 const themeOptions=options.themes[draft.waveId]||[{id:'overall',name:'综合指数'}];
 return <>
 <div className="ae-title"><div><h1>分析评价中心</h1><p>围绕区域监测结果开展学校对比、公平差异分析与增值评价</p></div><div><span>数据读取时间：{data?new Date(data.asOf).toLocaleString('zh-CN',{hour12:false}):'—'}</span><Button icon="Download" disabled={!data||busy} onClick={()=>{setSaved(null);setReportsOpen(true);}}>导出报告</Button></div></div>
 <form className="ae-filters" onSubmit={e=>{e.preventDefault();commit(draft);setTab(draftTab);}}>
 <label>波次<select aria-label="波次" value={draft.waveId} onChange={e=>setDraft({...draft,waveId:e.target.value,theme:'overall'})}>{!options.waves.length&&<option value="">暂无已发布波次</option>}{options.waves.map(w=><option value={w.id} key={w.id}>{w.name}</option>)}</select></label>
 <label>学段<select aria-label="学段" value={draft.stage} onChange={e=>setDraft({...draft,stage:e.target.value})}><option value="">全部学段</option>{[...new Set(options.classes.map(c=>c.stage))].filter(Boolean).sort().map(s=><option key={s}>{s}</option>)}</select></label>
 <label>指标主题<select aria-label="指标主题" value={draft.theme} onChange={e=>setDraft({...draft,theme:e.target.value})}>{themeOptions.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
 <label>学校范围<select aria-label="学校范围" value={draft.schoolId} onChange={e=>setDraft({...draft,schoolId:e.target.value})}><option value="">全区学校</option>{options.schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <label>分析类型<select aria-label="分析类型" value={draftTab} onChange={e=>setDraftTab(Number(e.target.value))}>{['综合分析','学校对比','公平差异','增值评价'].map((t,i)=><option key={t} value={i}>{t}</option>)}</select></label><Button primary type="submit">查询</Button><Button onClick={()=>{setDraft(defaults);commit(defaults);setTab(0);setDraftTab(0);}}>重置</Button>
 </form>
 {error&&<div role="alert" className="ae-error">{error}<button aria-label="关闭错误" onClick={()=>setError('')}><Icon name="X" size={16}/></button></div>}
 <RemoteState remote={remote}>{data&&<>
 <Metrics items={[
 {label:'已生成报告数',value:String(data.summary.reports),unit:'份',foot:'当前筛选范围 · 已保存',icon:'FileText',color:'blue'},
 {label:'含关注学生学校数',value:String(data.summary.attentionSchools),unit:'所',foot:`关注学生 ${data.summary.attention} 人`,icon:'TriangleAlert',color:'red'},
 {label:'配对平均变化',value:signed(data.summary.delta),unit:'分',foot:`同口径配对 ${data.summary.pairs} 人`,icon:'ChartNoAxesColumn',color:'purple'},
 {label:'分数离散度',value:fmt(data.summary.dispersion),unit:'分',foot:'总体标准差 · 描述差异',icon:'Scale',color:'green'},
 {label:'本月生成报告',value:String(data.summary.monthReports),unit:'份',foot:'当前筛选范围 · 自然月',icon:'Archive',color:'orange'},
 ]}/>
 <div className="ae-tabs"><div role="tablist" aria-label="分析视图">{tabs.map((t,i)=><button role="tab" aria-selected={tab===i} aria-controls="analysis-content" key={t} className={tab===i?'active':''} onClick={()=>{setTab(i);setDraftTab(i);setPage(1);}}>{t}</button>)}</div><div className="ae-tools"><Button primary icon="Sparkles" disabled={busy||!data.summary.count} onClick={generate}>{busy?'处理中…':'一键生成报告'}</Button><Button icon="Download" disabled={busy} onClick={()=>void action(()=>analysisApi.export(filters))}>导出分析</Button><Button icon="Image" onClick={downloadCharts}>下载图表</Button></div></div>
 <div id="analysis-content" role="tabpanel" aria-label={tabs[tab]}>
 {tab===3&&<div className="ae-context"><Icon name="Info" size={17}/><span>当前展示同口径配对成绩变化；正式增值模型尚未配置。比较波次：{data.previousWave?.name||'无可比历史波次'} → {data.wave?.name||'暂无波次'}。配对不足5人不展示。</span></div>}
 {tab===2&&<div className="ae-context"><Icon name="Info" size={17}/><span>图表最多显示前5组与当前范围，完整数据见下表。当前展示分数分布与总体标准差；不推断群体差异原因，不作为正式教育公平指数。</span></div>}
 <div className="ae-charts" ref={chartsRef}>
 <Panel title={data.filters.theme==='overall'?'学校综合发展指数排名':'学校主题均分排名'} actions={<button className="ae-link" onClick={()=>setRankOpen(true)}>查看更多 <Icon name="ChevronRight" size={13}/></button>}><Ranking schools={data.schools}/><p className="ae-chart-note">有效样本 ≥ {data.minSample} 人 · 前10所</p></Panel>
 <Panel title="学校表现与配对变化四象限图" actions={<select aria-label="散点学校范围" value={attention?'attention':'all'} onChange={e=>setAttention(e.target.value==='attention')}><option value="all">全部学校</option><option value="attention">含关注学生</option></select>}><Scatter data={data} attention={attention}/><div className="ae-legend ae-quadrants">{quadrants.map((q,i)=><span key={q}><i style={{background:pointColor[i]}}/>{q}</span>)}</div></Panel>
 <Panel title="不同群体学生分数分布" actions={<select aria-label="分布分组" value={group} onChange={e=>setGroup(e.target.value as 'stage'|'grade')}><option value="stage">按学段</option><option value="grade">按年级</option></select>}><Distribution groups={chartGroups}/><div className="ae-legend">{chartGroups.map((g,i)=><span key={g.name} title={`有效${g.count}人${g.suppressed?'，样本不足':''}`}><i style={{background:colors[i%colors.length]}}/>{g.name}{g.suppressed?'（不足5）':''}</span>)}</div></Panel>
 </div>
 <div className="ae-bottom">
 <Panel title={tab===0?<>学校分析结果列表 <small>（共 {filtered.length} 所）</small></>:tab===1?'学校对比分析':tab===2?'群体差异分析明细':'同口径配对变化明细'} actions={tab===0||tab===3?<label className="ae-search"><Icon name="Search" size={15}/><input aria-label="搜索学校名称" placeholder="搜索学校名称…" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>:undefined}>
 {tab===0?<><div className="ae-table-scroll"><table className="ae-school-table"><thead><tr>{['序号','学校','发展 / 主题均分','变化(分)','标准差(分)','关注人数','操作'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{displayed.map((s,i)=><tr key={s.id}><td>{(page-1)*10+i+1}</td><td title={s.name}>{s.name}</td><td title={`有效${s.count}/${s.students}人`}>{fmt(s.average)}</td><td title={`配对${s.pairs}人`}>{signed(s.delta)}</td><td>{fmt(s.dispersion)}</td><td><span className={`ae-badge ${s.attention?'attention':''}`}>{s.attention} 人</span></td><td><button onClick={()=>setDetail(s)}>查看报告</button><button onClick={()=>addCompare(s.id)}>对比分析</button><details><summary>更多</summary><button onClick={()=>{const f={...filters,schoolId:s.id};setDraft(f);commit(f);}}>筛选该校</button></details></td></tr>)}</tbody></table></div>{!displayed.length&&<Empty>没有符合条件的学校</Empty>}<Pager page={page} total={filtered.length} size={10} onChange={setPage}/></>:tab===1?<><div className="ae-compare-select"><span>选择2–4所学校</span><select aria-label="添加对比学校" value="" disabled={compare.length>=4} onChange={e=>addCompare(e.target.value)}><option value="">添加学校…</option>{data.schools.filter(s=>!compare.includes(s.id)).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>{compare.map(id=><button key={id} onClick={()=>setCompare(compare.filter(x=>x!==id))}>{data.schools.find(s=>s.id===id)?.name}<Icon name="X" size={13}/></button>)}</div>{compare.length>=2?<StatsTable rows={data.schools.filter(s=>compare.includes(s.id))}/>:<Empty>请选择至少两所学校进行比较；样本规模与配对覆盖同时展示。</Empty>}</>:tab===2?<StatsTable rows={data.groups[group]}/>:<><StatsTable rows={displayed}/>{!displayed.length&&<Empty>没有符合条件的学校</Empty>}<Pager page={page} total={filtered.length} size={10} onChange={setPage}/></>}
 <p className="ae-table-note">— 表示无成绩或有效 / 配对样本不足5；变化和标准差单位为分。列表搜索仅作用于本表。</p>
 </Panel>
 <Panel title={<>区域分析报告摘要 <span className="ae-summary-label">统计摘要</span></>} actions={<button className="ae-link" onClick={()=>{setSaved(null);setReportsOpen(true);}}>历史报告</button>} className="ae-summary"><div><h3><Icon name="ClipboardList" size={19}/>核心发现</h3><ol>{data.findings.map((t,i)=><li key={t}><b>{i+1}</b><span>{t}</span></li>)}</ol></div></Panel>
 </div>
 </div>
 <footer className="ae-footnote"><span>{data.wave?.name||'暂无已发布测评'} · {data.themeName} · 有效 {data.summary.count} / 名册 {data.summary.students} 人 · 比较：{data.previousWave?.name||'无可比波次'}</span><span>方法版本 {data.method} · <button className="ae-link" onClick={()=>setRankOpen(true)}>统计口径</button></span></footer>
 </>}</RemoteState>
 {detail&&data&&<Dialog title={`${detail.name} · 学校分析报告预览`} onClose={()=>setDetail(null)}>{error&&<p className="ae-error" role="alert">{error}</p>}<p>{data.wave?.name} · {data.themeName} · {filters.stage||'全部学段'} · 比较：{data.previousWave?.name||'无可比波次'}</p><StatsTable rows={[detail,{name:'当前范围总体',...data.summary}]}/><p>关注学生 {detail.attention} 人；缺测 {detail.missing} 人。本预览读取当前分析结果，尚未保存为历史报告。</p><p className="ae-method">{data.methodNote}</p><div className="ae-modal-actions"><Button onClick={()=>{addCompare(detail.id);setDetail(null);}}>加入学校对比</Button><Button primary disabled={busy} onClick={()=>void action(async()=>{setSaved(await analysisApi.generate({...filters,schoolId:detail.id}));setDetail(null);setReportsOpen(true);remote.retry();})}>保存该校报告</Button></div></Dialog>}
 {rankOpen&&data&&<Dialog title="全部学校排名与统计口径" onClose={()=>setRankOpen(false)}><p className="ae-method">{data.methodNote}</p><StatsTable rows={data.schools}/></Dialog>}
 {reportsOpen&&<ReportDialog filters={filters} initial={saved} onClose={()=>setReportsOpen(false)} onGenerate={generate} busy={busy} parentError={error}/>}
 </>;
}
