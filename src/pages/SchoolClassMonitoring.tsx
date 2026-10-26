import SchoolClassManagement from './SchoolClassManagement';
import {useEffect,useMemo,useState} from 'react';
import {Button,Icon,Metrics,Panel} from '../components/ui';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {Radar,Trend} from './BureauDashboard';
import {schoolOverviewApi} from '../services/school-overview';
import type {SchoolClass,SchoolFilters,SchoolOptions,SchoolOverviewData} from '../services/school-overview';
import {live} from '../services/live';
import type {StudentRow} from '../services/live';
import '../school-class-monitoring.css';

const fmt=(v:number|null|undefined)=>v==null?'—':v.toFixed(1);
const actual=(href:string)=>`?mode=live${href}`;
type HeatRow={id:string;name:string;stage:string;grade:string;values:{id:string;name:string;students:number;count:number;missing:number;average:number|null;pairs:number;delta:number|null;attention:number;attentionRate:number|null;distribution:number[]|null}[]};
const overall=(row:HeatRow|undefined)=>row?.values?.find(v=>v.id==='overall');

function ClassTrend({data}:{data:SchoolOverviewData}){
  return <Trend data={data} period={4} themePage={0} maxLabel={7}/>;
}

function Detail({data,students}:{data:SchoolOverviewData;students:StudentRow[]}){
  const themeRows=data.radar.filter(r=>r.current.average!=null);
  const counts=useMemo(()=>({attention:students.filter(s=>['重点关注','高风险','中风险'].includes(String(s.risk))).length,potential:students.filter(s=>['低风险','潜在风险'].includes(String(s.risk))).length,normal:students.filter(s=>!['重点关注','高风险','中风险','低风险','潜在风险'].includes(String(s.risk))).length}),[students]);
  return <div className="scm-detail-grid">
    <Panel title={`班级画像 · ${data.filters.classId ? (data.heat[0]?.name||'当前班级') : '当前班级'}`} className="scm-profile">
      <div className="scm-profile-head"><span className="scm-profile-icon"><Icon name="Users" size={30}/></span><div><b>{data.heat[0]?.name||'当前班级'}</b><p>{data.heat[0]?.stage} · {data.heat[0]?.grade} · {data.summary.students} 人</p></div><div className="scm-score"><strong>{fmt(data.summary.average)}</strong><small>{data.themeName}</small></div></div>
      <div className="scm-kpis"><span><b>{data.summary.count}</b><small>有效测评</small></span><span><b>{data.summary.attention}</b><small>重点关注</small></span><span><b>{fmt(data.summary.delta)}</b><small>较前次</small></span></div>
      <div className="scm-section"><h3>触发指标（{themeRows.length}项）</h3><div className="scm-indicator-list">{themeRows.slice(0,6).map(r=><div key={r.id}><span>{r.name}</span><b>{fmt(r.current.average)}</b><em>{r.current.average!=null&&r.current.average<60?'需关注':r.current.average!=null&&r.current.average<75?'中风险':'正常'}</em></div>)}{!themeRows.length&&<p className="scm-empty">当前没有达到样本门槛的指标</p>}</div></div>
    </Panel>
    <Panel title="发展趋势（班级发展指数）" className="scm-trend"><ClassTrend data={data}/></Panel>
    <Panel title="班级发展热力矩阵" className="scm-heat"><div className="scm-heat-scroll"><table><thead><tr><th>班级</th>{data.themes.slice(0,6).map(t=><th key={t.id}>{t.name}</th>)}</tr></thead><tbody><tr><th>{data.heat[0]?.name||'当前班级'}</th>{data.themes.slice(0,6).map(t=>{const v=data.heat[0]?.values.find(x=>x.id===t.id);return <td key={t.id} title={`${t.name}：${fmt(v?.average)}`} style={{background:v?.average==null?'#edf2f7':`rgba(0,117,255,${.12+v.average*.0076})`}}>{fmt(v?.average)}</td>})}</tr></tbody></table></div><p className="scm-note">灰色为缺测或有效样本不足{data.minSample}人。</p></Panel>
    <Panel title="多维素养雷达图" className="scm-radar"><Radar data={data} mode="previous" themePage={0}/></Panel>
    <Panel title={`重点样本概览（${data.heat[0]?.name||'当前班级'}）`} className="scm-samples"><div className="scm-sample-cards"><div className="attention"><Icon name="User"/><b>{counts.attention}</b><small>重点关注学生</small></div><div className="potential"><Icon name="TriangleAlert"/><b>{counts.potential}</b><small>潜在风险学生</small></div><div className="normal"><Icon name="Users"/><b>{counts.normal}</b><small>需持续关注学生</small></div></div><a className="button primary" href={actual('#school/students')}>查看学生档案</a></Panel>
  </div>;
}

export default function SchoolClassMonitoring(){
  const [view,setView]=useState('monitor');
  return <><nav className="scm-view-switch" aria-label="班级管理视图"><button className={view==='monitor'?'active':''} aria-pressed={view==='monitor'} onClick={()=>setView('monitor')}>监测分析</button><button className={view==='daily'?'active':''} aria-pressed={view==='daily'} onClick={()=>setView('daily')}>日常管理</button></nav>{view==='monitor'?<Monitoring/>:<SchoolClassManagement/>}</>;
}

function Monitoring(){
  const revision=0; const options=useRemote(schoolOverviewApi.options,`school-class-options:${revision}`);
  return <div className="school-class-monitoring"><RemoteState remote={options}>{options.data&&<Content options={options.data}/>}</RemoteState></div>;
}

function Content({options}:{options:SchoolOptions}){
  const defaults:SchoolFilters={waveId:options.defaultWaveId,stage:'',grade:'',theme:'overall',q:''};
  const [draft,setDraft]=useState<SchoolFilters>(defaults),[filters,setFilters]=useState<SchoolFilters>(defaults),[selected,setSelected]=useState(''),[page,setPage]=useState(1),[detailOpen,setDetailOpen]=useState(false);
  useEffect(()=>{if(!selected&&options.classes[0])setSelected(options.classes[0].id)},[options.classes,selected]);
  useEffect(()=>{const search=(event:Event)=>{const q=String((event as CustomEvent).detail);setDraft(f=>({...f,q}));setFilters(f=>({...f,q}));setPage(1)};addEventListener('edumetrics:school-class-search',search);return()=>removeEventListener('edumetrics:school-class-search',search)},[]);
  const remote=useRemote(()=>schoolOverviewApi.overview(filters),JSON.stringify(filters));
  const detail=useRemote(()=>selected?schoolOverviewApi.overview({...filters,classId:selected}):Promise.resolve(null),JSON.stringify({...filters,classId:selected}));
  const students=useRemote(()=>selected?live.list<StudentRow>('students',{classId:selected,size:200}):Promise.resolve({items:[],total:0,page:1,size:200}),`scm-students:${selected}`);
  const data=remote.data; const classes=(data?.heat||[]).map(c=>{const v=overall(c as HeatRow);return {id:c.id,name:c.name,stage:c.stage,grade:c.grade,students:v?.students||0,count:v?.count||0,missing:v?.missing||0,average:v?.average||null,pairs:v?.pairs||0,delta:v?.delta||null,attention:v?.attention||0,attentionRate:v?.attentionRate||null,distribution:v?.distribution||null} as SchoolClass});
  const stages=[...new Set(options.classes.map(c=>c.stage).filter(Boolean))], grades=[...new Set(options.classes.filter(c=>!draft.stage||c.stage===draft.stage).map(c=>c.grade).filter(Boolean))];
  const selectedClass=classes.find(c=>c.id===selected)||classes[0];
  useEffect(()=>{if(data&&(!selectedClass||!classes.some(c=>c.id===selected)))setSelected(classes[0]?.id||'')},[data,classes,selected,selectedClass]);
  const commit=(next:SchoolFilters)=>{setFilters(next);setDraft(next);setPage(1);setSelected('')};
  return <>
    <div className="scm-title"><div><h1><span/>班级监测中心</h1><p>基于多维数据，动态监测班级发展状况，识别风险与优势，为班级管理提供科学依据</p></div><Button icon="Download" onClick={()=>setDetailOpen(true)}>查看统计口径</Button></div>
    <form className="scm-filters" onSubmit={e=>{e.preventDefault();commit(draft)}}><label>学段<select aria-label="学段" value={draft.stage} onChange={e=>setDraft({...draft,stage:e.target.value,grade:'',q:''})}><option value="">全部</option>{stages.map(v=><option key={v}>{v}</option>)}</select></label><label>年级<select aria-label="年级" value={draft.grade} onChange={e=>setDraft({...draft,grade:e.target.value})}><option value="">全部年级</option>{grades.map(v=><option key={v}>{v}</option>)}</select></label><label>班级<select aria-label="班级" value={draft.q} onChange={e=>setDraft({...draft,q:e.target.value})}><option value="">全部班级</option>{options.classes.filter(c=>!draft.stage||c.stage===draft.stage).filter(c=>!draft.grade||c.grade===draft.grade).map(c=><option key={c.id} value={c.name}>{c.name}</option>)}</select></label><label>波次<select aria-label="波次" value={draft.waveId} onChange={e=>setDraft({...draft,waveId:e.target.value,theme:'overall'})}>{options.waves.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label>指标主题<select aria-label="指标主题" value={draft.theme} onChange={e=>setDraft({...draft,theme:e.target.value})}>{(options.themes[draft.waveId]||[{id:'overall',name:'综合指数'}]).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><Button primary type="submit">查询</Button><Button onClick={()=>commit(defaults)}>重置</Button></form>
    <RemoteState remote={remote}>{data&&<><Metrics items={[{label:'监测班级数',value:String(data.summary.classes),unit:'个',foot:'当前筛选范围',icon:'Users',color:'blue'},{label:'重点预警班级',value:String(data.risks.classes.length),unit:'个',foot:'当前名册标记',icon:'TriangleAlert',color:'red'},{label:'平均发展指数',value:fmt(data.summary.average),unit:'',foot:`${data.themeName} · 有效 ${data.summary.count} 人`,icon:'ChartNoAxesColumn',color:'purple'},{label:'有效测评学生',value:String(data.summary.completed),unit:'人',foot:`名册 ${data.summary.students} 人`,icon:'GraduationCap',color:'green'},{label:'班级覆盖率',value:fmt(data.summary.completionRate),unit:data.summary.completionRate==null?'':'%',foot:'有效记录／当前名册',icon:'PieChart',color:'orange'}]}/><div className="scm-main-grid"><Panel title={`班级列表（共 ${classes.length} 个班级）`} className="scm-list"><div className="scm-search"><Icon name="Search" size={16}/><input aria-label="搜索班级名称" placeholder="请输入班级名称" value={draft.q} onChange={e=>setDraft({...draft,q:e.target.value})}/></div><table><thead><tr><th>班级</th><th>年级</th><th>学生数</th><th>发展指数</th><th>预警</th><th>操作</th></tr></thead><tbody>{classes.slice((page-1)*12,page*12).map(r=><tr key={r.id} className={r.id===selected?'selected':''} onClick={()=>setSelected(r.id)}><td>{r.name}</td><td>{r.grade}</td><td>{r.students}</td><td>{fmt(r.average)}</td><td>{r.attention? <span className="scm-risk">{r.attention}</span>:'—'}</td><td><button onClick={e=>{e.stopPropagation();setSelected(r.id);setDetailOpen(true)}}>详情</button></td></tr>)}</tbody></table>{!classes.length&&<p className="scm-empty">当前筛选范围暂无班级</p>}<Pager page={page} total={classes.length} size={12} onChange={setPage}/></Panel>{selectedClass&&<Panel title={`班级详情 · ${selectedClass.name}`} className="scm-selected"><div className="scm-selected-head"><span className="scm-profile-icon"><Icon name="Users" size={28}/></span><div><b>{selectedClass.name}</b><p>{selectedClass.grade} · {selectedClass.students}人</p></div><strong>{fmt(selectedClass.average)}</strong></div><p>有效测评 {selectedClass.count} 人 · 重点关注 {selectedClass.attention} 人 · 较前次 {fmt(selectedClass.delta)}</p><Button primary small onClick={()=>setDetailOpen(true)}>查看班级详情</Button></Panel>}</div>{detailOpen&&selectedClass&&<Dialog title={`班级监测详情 · ${selectedClass.name}`} onClose={()=>setDetailOpen(false)}><div className="scm-dialog"><RemoteState remote={detail}>{detail.data&&<Detail data={detail.data} students={students.data?.items||[]}/>}</RemoteState></div></Dialog>}</>}</RemoteState>
  </>;
}
