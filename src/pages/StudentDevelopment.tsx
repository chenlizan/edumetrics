import {useRef, useState} from 'react';
import {Badge, Button, Icon, Metrics, Panel} from '../components/ui';
import {Dialog, Pager, RemoteState, useRemote} from './Settings';
import {studentPortal, personalEntries, growthCategories, sameAssessment} from '../services/student-portal';
import type {PersonalEntry, PersonalEntryFields, StudentOverview} from '../services/student-portal';
import {HttpError} from '../services/http';
import {indicatorResultsHref} from '../roles/config';
import {useDraftGuard} from './useStudentDraftGuard';
import {dimensions, scoreText, scoreChange} from './student-development-data';
import type {Dimension} from './student-development-data';
import '../student-development.css';
import StudentAttachments from './StudentAttachments';

export function StudentGrowthArchive() {
  const remote=useRemote(studentPortal.overview,'growth-profile');
  const passed=useRemote(()=>studentPortal.tasks('','已通过',false,1),'growth-passed');
  return <>
    <RemoteState remote={remote}>{remote.data&&<>
      <div className="sp-welcome"><div className="sp-avatar">{remote.data.student.name.slice(-2)}</div><div><small>我的成长档案</small><h2>{remote.data.student.name}</h2><p>{remote.data.student.school} · {remote.data.student.className.startsWith(remote.data.student.grade) ? remote.data.student.className : remote.data.student.grade + " · " + remote.data.student.className}</p><p className="sd-profile-no">学号 {remote.data.student.studentNo}</p></div><a className="sd-profile-link" href="#student/literacy">查看综合素养 →</a></div>
      <Metrics items={[
        {label:'个人测评记录',value:String(remote.data.history.length),unit:'次',icon:'ChartLine',color:'blue',foot:'来自已记录的本人测评'},
        {label:'最近测评总分',value:scoreText(remote.data.history.at(-1)?.score),icon:'GraduationCap',color:'purple',foot:remote.data.history.at(-1)?.label||'尚无测评'},
        {label:'已通过成长任务',value:String(remote.data.tasks.counts['已通过']||0),unit:'项',icon:'CircleCheck',color:'green',foot:'教师审核通过的本人提交'},
      ]}/>
    </>}</RemoteState>
    <PersonalEntries/>
    <div className="sp-columns sd-history"><Panel title="测评足迹" actions={<a href="#student/academic">查看全部 →</a>}><RemoteState remote={remote}><div className="sd-measurements">{remote.data?.history.slice(-5).reverse().map(p=><a key={p.waveId} href={p.assessmentMode==='indicators'?indicatorResultsHref('student',{waveId:p.waveId}):'#student/academic'}><span className="sd-point"/><span><b>{p.label}</b><small>{p.date} · {p.assessmentMode==='indicators'?p.indicatorVersionName:'固定六维测评'}</small></span><strong>{scoreText(p.score)}</strong></a>)}{!remote.data?.history.length&&<div className="sp-empty">暂无个人测评记录</div>}</div></RemoteState></Panel>
      <Panel title="已通过的成长任务" actions={<a href="#student/tasks">全部任务 →</a>}><RemoteState remote={passed}><div className="sp-todos">{passed.data?.items.slice(0,5).map(t=><a key={t.id} href={`#student/tasks?taskId=${encodeURIComponent(t.id)}`}><Icon name="CircleCheck" size={22}/><span><b>{t.name}</b><small>查看完成记录与任务审核意见</small></span><Badge>已通过</Badge></a>)}{!passed.data?.total&&<div className="sp-empty">完成成长任务并通过审核后，会在这里留下记录</div>}</div></RemoteState></Panel></div>
  </>;
}

export function StudentLiteracy() {
  const remote=useRemote(studentPortal.overview,'literacy-overview');
  return <><RemoteState remote={remote}>{remote.data&&<LiteracyData data={remote.data}/>}</RemoteState><PersonalEntries activityOnly/></>;
}
function LiteracyData({data}:{data:StudentOverview}) {
  const [wave,setWave]=useState(data.history.at(-1)?.waveId||'');
  const current=data.history.find(p=>p.waveId===wave);
  const series=current?data.history.filter(p=>sameAssessment(p,current)):[];
  const previous=series[series.findIndex(p=>p.waveId===wave)-1];
  const dims=dimensions(current), previousById=new Map(dimensions(previous).map(d=>[d.id,d.score]));
  const mode=current?.assessmentMode==='indicators'?current.indicatorVersionName||'指标版本测评':'固定六维测评';
  return <>
    <div className="sp-filter"><label>素养测评波次<select aria-label="素养测评波次" value={wave} onChange={e=>setWave(e.target.value)}>{data.history.length?data.history.map(p=><option key={p.waveId} value={p.waveId}>{p.label}</option>):<option value="">暂无测评</option>}</select></label><span>真实测评结果 · 自主活动记录不计入分数</span></div>
    <Metrics items={[
      {label:'本次测评总分',value:scoreText(current?.score),icon:'ChartNoAxesColumn',color:'blue',foot:current?.label||'尚无测评'},
      {label:'较上次同口径变化',value:scoreChange(current?.score,previous?.score),icon:'ChartLine',color:'green',foot:previous?.label||'暂无可比较的前次结果'},
      {label:'已记录维度／主题',value:String(dims.filter(d=>d.score!=null).length),unit:`/ ${dims.length}`,icon:'Layers',color:'purple',foot:current?mode:'尚无测评'},
    ]}/>
    <div className="sp-columns sd-literacy-grid"><Panel title={current?.assessmentMode==='indicators'?'指标主题表现':'六维成长画像'}><p className="sp-note">{current?mode:'暂无测评'} · 缺失显示“—”，0分按实际展示</p>{!dims.length?<div className="sp-empty">{current?'本次结果尚无主题维度数据':'暂无素养测评记录'}</div>:current?.assessmentMode==='indicators'?<div className="sd-bars">{dims.map(d=><div key={d.id}><span>{d.name}</span><strong>{scoreText(d.score)}</strong><div className="sd-track"><i style={{width:`${Math.max(0,Math.min(100,d.score??0))}%`}}/></div></div>)}</div>:<DimensionRadar dims={dims}/>}</Panel>
      <Panel title="维度详情" actions={current?.assessmentMode==='indicators'?<a href={indicatorResultsHref('student',{waveId:current.waveId})}>查看指标 →</a>:<a href="#student/academic">学业表现 →</a>}><p className="sp-note">变化对比：{previous?.label||'尚无同口径前次测评'}</p><div className="sd-dimensions">{dims.map(d=><article key={d.id}><span>{d.name}</span><strong>{scoreText(d.score)}<small> / 100</small></strong><small>较上次 <b>{scoreChange(d.score,previousById.get(d.id))}</b></small></article>)}</div>{!dims.length&&<div className="sp-empty">暂无可展示维度</div>}</Panel></div>
    <Panel title="同口径成长历程" actions={<span className="sp-muted">按测评日期排列</span>}><p className="sp-note">仅展示相同模式及指标版本，不跨版本比较。总分直接使用测评结果。</p><div className="sp-table"><table><thead><tr><th>测评波次</th><th>日期</th><th>总分</th>{dims.map(d=><th key={d.id}>{d.name}</th>)}</tr></thead><tbody>{series.map(p=>{const byId=new Map(dimensions(p).map(d=>[d.id,d.score]));return <tr key={p.waveId} className={p.waveId===wave?'sd-selected':''}><td>{p.label}</td><td>{p.date}</td><td>{scoreText(p.score)}</td>{dims.map(d=><td key={d.id}>{scoreText(byId.get(d.id))}</td>)}</tr>;})}</tbody></table>{!series.length&&<div className="sp-empty">暂无同口径测评历史</div>}</div></Panel>
  </>;
}
function DimensionRadar({dims}:{dims:Dimension[]}) {
  const point=(i:number,r:number)=>[180+Math.cos(-Math.PI/2+i*Math.PI/3)*r,153+Math.sin(-Math.PI/2+i*Math.PI/3)*r];
  const polygon=(r:number)=>dims.map((_,i)=>point(i,r).join(',')).join(' ');
  const available=dims.filter(d=>d.score!=null).length;
  return <div className="sd-radar"><svg viewBox="0 0 360 310" role="img" aria-label="六维测评雷达图，完整分数见维度详情">{[1,.8,.6,.4,.2].map(r=><polygon key={r} points={polygon(r*104)} fill={r===1?'#f5f9ff':'none'} stroke="#dfe9f7"/>)}{dims.map((d,i)=><g key={d.id}><line x1="180" y1="153" x2={point(i,104)[0]} y2={point(i,104)[1]} stroke="#dfe9f7"/><text x={point(i,132)[0]} y={point(i,132)[1]} textAnchor="middle" dominantBaseline="middle" fill="#7186a3" fontSize="12">{d.name}</text></g>)}{available===dims.length&&<polygon points={dims.map((d,i)=>point(i,Math.max(0,Math.min(100,d.score!))*1.04).join(',')).join(' ')} fill="#418ef024" stroke="#418ef0" strokeWidth="2"/>}{dims.map((d,i)=>d.score!=null&&<circle key={d.id} cx={point(i,Math.max(0,Math.min(100,d.score))*1.04)[0]} cy={point(i,Math.max(0,Math.min(100,d.score))*1.04)[1]} r="4" fill="#418ef0"/>)}</svg><p className="sp-note">{available===0?'本次六维分值尚未录入':available<dims.length?'部分维度缺失，仅标记已有分值':'六个维度展示本次测评得分'}</p></div>;
}

function PersonalEntries({activityOnly=false}:{activityOnly?:boolean}) {
  const [kind,setKind]=useState(activityOnly?'activity':''),[q,setQ]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
  const [editing,setEditing]=useState<PersonalEntry|'new'|null>(null),[notice,setNotice]=useState('');
  const remote=useRemote(()=>personalEntries.list(kind,q,page),JSON.stringify([kind,q,page,revision]));
  const refresh=()=>setRevision(v=>v+1);
  return <Panel title={activityOnly?'我的活动经历':'我的成长记录'} className="sd-entries" actions={<Button primary icon="Plus" onClick={()=>setEditing('new')}>{activityOnly?'记录活动':'记录成长'}</Button>}>
    <div className="sd-private"><Icon name="Lock" size={18}/><span><b>个人自主记录 · 仅本人可见</b><small>未经教师审核，不计入正式测评分数</small></span><span className="sd-counts">成长感悟 {remote.data?.counts.reflection??'—'} · 活动经历 {remote.data?.counts.activity??'—'}</span></div>
    <form className="sp-filter sd-record-filter" onSubmit={e=>{e.preventDefault();setQ(search);setPage(1);}}><label>记录标题<input aria-label="记录标题查询" value={search} maxLength={100} onChange={e=>setSearch(e.target.value)} placeholder="搜索我的记录"/></label>{!activityOnly&&<label>记录类型<select aria-label="记录类型筛选" value={kind} onChange={e=>{setKind(e.target.value);setPage(1);}}><option value="">全部类型</option><option value="reflection">成长感悟</option><option value="activity">活动经历</option></select></label>}<Button type="submit" icon="Search">查询</Button><Button onClick={()=>{setSearch('');setQ('');setKind(activityOnly?'activity':'');setPage(1);}}>重置</Button><Button icon="RefreshCw" onClick={refresh}>刷新记录</Button></form>
    {notice&&<p className="sp-success" role="status">{notice}</p>}
    <RemoteState remote={remote}><div className="sd-timeline">{remote.data?.items.map(entry=><article key={entry.id}><div className="sd-entry-icon"><Icon name={entry.kind==='activity'?'Star':'BookOpen'} size={20}/></div><div className="sd-entry-content"><div className="sd-entry-heading"><h3>{entry.title}</h3><Badge>{entry.kind==='activity'?'活动经历':'成长感悟'}</Badge></div><p className="sd-entry-meta">{entry.occurredOn} · {entry.category} · 未经教师审核{entry.attachmentCount>0?` · ${entry.attachmentCount}个附件`:""}</p><p className="sd-entry-preview">{entry.body}</p><button className="sp-link" onClick={()=>setEditing(entry)}>查看与编辑 →</button></div></article>)}</div>{!remote.data?.total&&<div className="sp-empty"><Icon name="NotebookPen" size={36}/><h2>{q?'没有符合条件的记录':activityOnly?'还没有活动经历':'从记录一次小小的成长开始'}</h2><p>{q?'试试其他标题或重置筛选。':'写下做过的事、自己的收获和下一步想法。'}</p></div>}<Pager page={page} size={8} total={remote.data?.total||0} onChange={setPage}/></RemoteState>
    {editing&&<EntryEditor entry={editing==='new'?null:editing} defaultKind={activityOnly?'activity':'reflection'} today={remote.data?.today} onAttachmentsChanged={refresh} onClose={()=>setEditing(null)} onSaved={message=>{setEditing(null);setNotice(message);setPage(1);refresh();}}/>}
  </Panel>;
}

function EntryEditor({entry,defaultKind,today,onClose,onSaved,onAttachmentsChanged}:{entry:PersonalEntry|null;defaultKind:PersonalEntryFields['kind'];today?:string;onClose:()=>void;onSaved:(message:string)=>void;onAttachmentsChanged:()=>void}) {
  const [base,setBase]=useState(entry);
  const [draft,setDraft]=useState<PersonalEntryFields>(()=>entry?pick(entry):{kind:defaultKind,title:'',occurredOn:today||'',category:'其他',body:''});
  const [initial,setInitial]=useState(()=>JSON.stringify(draft));
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
  const guard=useRef(false),requestId=useRef(crypto.randomUUID()),attempt=useRef<string|null>(null);
  const [attachmentBusy,setAttachmentBusy]=useState(false),[attachmentDirty,setAttachmentDirty]=useState(false),[attachmentReset,setAttachmentReset]=useState(0);
  const textDirty=JSON.stringify(draft)!==initial,dirty=textDirty||attachmentDirty,locked=busy||attachmentBusy;
  useDraftGuard(dirty||locked,locked);
  const close=()=>{if(!locked&&(!dirty||window.confirm('尚有未保存内容，确定关闭吗？')))onClose();};
  const run=async(action:()=>Promise<void>)=>{if(guard.current||attachmentBusy)return;guard.current=true;setBusy(true);setError('');setConflict(false);try{await action();}catch(e){setError(`${(e as Error).message}；输入已保留。`);setConflict(e instanceof HttpError&&e.status===409);}finally{guard.current=false;setBusy(false);}};
  const reload=(preserveFile=false)=>{if(dirty&&!preserveFile&&!window.confirm('载入最新记录将替换当前输入，确定继续吗？'))return;void run(async()=>{const latest=await personalEntries.detail(base?.id||requestId.current);setBase(latest);setDraft(pick(latest));setInitial(JSON.stringify(pick(latest)));if(!preserveFile){setAttachmentDirty(false);setAttachmentReset(v=>v+1);}});};
  return <Dialog title={base?'成长记录详情':'新增自主记录'} busy={locked} onClose={close}><form className="sd-editor" onSubmit={e=>{e.preventDefault();void run(async()=>{const payload={...draft,title:draft.title.trim(),body:draft.body.trim()};if(base)await personalEntries.update(base,payload);else {const serialized=JSON.stringify(payload);if(attempt.current&&attempt.current!==serialized){
          // Resolve an uncertain previous create before assigning another request id.
          try {const saved=await personalEntries.detail(requestId.current);setBase(saved);throw new Error('上次记录已保存，请核对后保存当前修改');}catch(e){if(!(e instanceof HttpError&&e.status===404))throw e;requestId.current=crypto.randomUUID();}
        }attempt.current=serialized;await personalEntries.create(requestId.current,payload);}onSaved('记录已保存，仅本人可见');});}}>
    <p className="sd-editor-note"><Icon name="ShieldCheck" size={17}/>仅本人可见 · 个人自主记录 · 未经教师审核</p>
    <fieldset disabled={locked||attachmentDirty}><label>标题<input aria-label="记录标题" required maxLength={100} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label><div className="sd-editor-row"><label>类型<select aria-label="记录类型" value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value as PersonalEntryFields['kind']})}><option value="reflection">成长感悟</option><option value="activity">活动经历</option></select></label><label>发生日期<input aria-label="发生日期" type="date" required max={today} value={draft.occurredOn} onChange={e=>setDraft({...draft,occurredOn:e.target.value})}/></label><label>成长方向<select aria-label="成长方向" value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}>{growthCategories.map(c=><option key={c}>{c}</option>)}</select></label></div><label>内容与收获<textarea aria-label="内容与收获" required rows={7} maxLength={4000} placeholder="做了什么？有哪些收获？接下来想怎样尝试？" value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></label><small className="sp-muted">{draft.body.length}/4000 · 成长方向仅用于个人整理，不影响测评分数</small></fieldset>
    {base?<StudentAttachments key={`${base.id}:${attachmentReset}`} entry={base} disabled={busy} textDirty={textDirty} onBusy={setAttachmentBusy} onDirty={setAttachmentDirty} onReload={()=>reload(true)} onSaved={result=>{setBase(result.entry);setDraft(pick(result.entry));setInitial(JSON.stringify(pick(result.entry)));onAttachmentsChanged();}}/>:<p className="sp-note">保存记录后，可在详情中上传私人附件。</p>}
    {base&&<p className="sp-note">最近保存：{new Date(base.updatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</p>}
    {error&&<p className="sp-error" role="alert">{error}</p>}{conflict&&<Button disabled={locked} onClick={()=>reload()}>载入最新记录</Button>}
    <div className="sp-actions">{base&&<Button disabled={locked||attachmentDirty} onClick={()=>{if(window.confirm('确定删除这条个人记录吗？删除后将从成长档案和活动经历中移除，并清除全部附件。'))void run(async()=>{await personalEntries.remove(base);onSaved('记录已删除');});}}>删除记录</Button>}<Button disabled={locked} onClick={close}>关闭</Button><Button primary type="submit" disabled={locked||attachmentDirty||!draft.title.trim()||!draft.body.trim()||!draft.occurredOn}>{busy?'保存中…':'保存记录'}</Button></div>
  </form></Dialog>;
}
function pick(entry:PersonalEntry):PersonalEntryFields {return {kind:entry.kind,title:entry.title,occurredOn:entry.occurredOn,category:entry.category,body:entry.body};}
