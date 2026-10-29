import {SubmissionAttachmentEditor} from './SubmissionAttachments';
import {useEffect, useRef, useState} from 'react';
import {Badge, Button, Icon, Metrics, Panel} from '../components/ui';
import AssessmentTabs from '../components/AssessmentTabs';
import {LineChart} from '../components/charts';
import {Dialog, Pager, RemoteState, useRemote} from './Settings';
import {studentPortal as api, actionableStates, sameAssessment, taskStates} from '../services/student-portal';
import type {StudentOverview} from '../services/student-portal';
import type {UserIdentity} from '../services/auth';
import {live} from '../services/live';
import {taskAttachments,taskAttachmentFileSize} from '../services/task-attachments';
import type {TaskAttachmentState} from '../services/task-attachments';
import {indicatorResultsHref} from '../roles/config';
import '../student-portal.css';
import {useDraftGuard} from './useStudentDraftGuard';
import {StudentGrowthArchive, StudentLiteracy} from './StudentDevelopment';

const number = (n: number | null | undefined) => n == null ? '—' : String(n);
const time = (s: string) => new Date(s).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai',hour12:false});
const subjects = ['语文','数学','英语','物理','化学','生物'];
const titleFor: Record<string,string> = {overview:'我的首页',academic:'学业表现',tasks:'成长任务',feedback:'互动反馈',archive:'我的成长档案',literacy:'综合素养'};


export default function StudentPortal({page,user}:{page:string;user:UserIdentity}) {
  return <div className="student-portal">
    <div className="page-title"><div><h1>{titleFor[page]}</h1><p>记录每一步成长，关注自己的进步</p></div><span className="sp-personal"><Icon name="ShieldCheck" size={16}/>仅本人数据</span></div>
    {page==='overview' ? <Home/> : page==='academic' ? <Academic/> : page==='tasks' ? <Tasks/> : page==='feedback' ? <Feedback user={user}/> : page==='archive' ? <StudentGrowthArchive/> : <StudentLiteracy/>}
  </div>;
}

function Home() {
  const remote=useRemote(api.overview,'student-home');
  const data=remote.data, current=data?.history.at(-1);
  return <RemoteState remote={remote}>{data && <>
    <div className="sp-welcome"><div className="sp-avatar">{data.student.name.slice(-2)}</div><div><small>欢迎回来</small><h2>{data.student.name}，让成长看得见</h2><p>{data.student.school} · {data.student.className.startsWith(data.student.grade) ? data.student.className : data.student.grade + " · " + data.student.className} · 学号 {data.student.studentNo}</p></div><Button icon="RefreshCw" onClick={remote.retry}>刷新</Button></div>
    <Metrics items={[
      {label:'最近测评总分',value:number(current?.score),icon:'ChartNoAxesColumn',color:'blue',foot:current?.label||'尚无测评记录'},
      {label:'待处理成长任务',value:String(actionableStates.reduce((n,s)=>n+(data.tasks.counts[s]||0),0)),unit:'项',icon:'ClipboardList',color:'orange',foot:`其中 ${data.tasks.overdue} 项已逾期`},
      {label:'已通过成长任务',value:String(data.tasks.counts['已通过']||0),unit:'项',icon:'CircleCheck',color:'green',foot:`本人共 ${data.tasks.total} 项成长任务`},
      {label:'未读老师消息',value:String(data.unread),unit:'条',icon:'MessageSquare',color:'purple',foot:'进入互动反馈后阅读'},
    ]}/>
    <div className="sp-columns"><Panel title="我的待办" actions={<a href="#student/tasks">查看全部 →</a>}><div className="sp-todos">{data.tasks.recent.length?data.tasks.recent.map(t=><a key={t.id} href={`#student/tasks?taskId=${encodeURIComponent(t.id)}`}><span className="sp-todo-icon"><Icon name="ClipboardList"/></span><span><b>{t.name}</b><small>截止 {t.dueDate||'未设置'}{t.overdue?' · 已逾期':''}</small></span><Badge>{t.status}</Badge><Icon name="ChevronRight" size={16}/></a>):<div className="sp-empty">当前没有待处理任务</div>}</div></Panel>
    <Panel title="本次测评"><div className="sp-result"><small>{current?.label||'尚无测评记录'}</small><strong>{number(current?.score)}</strong><p>{current?.assessmentMode==='indicators'?current.indicatorVersionName:'固定六维测评'} · 总分</p><a href="#student/academic">查看学业详情 →</a></div><p className="sp-note">成绩用于了解当前表现，具体改进方向可以与老师共同讨论。</p></Panel></div>
    <Panel title="成长入口"><div className="sp-shortcuts">{[['academic','GraduationCap','学业表现','回顾不同波次的学习表现'],['tasks','ClipboardList','成长任务','记录行动，查看老师反馈'],['feedback','MessageSquare','互动反馈','与老师沟通你的学习情况']].map(([id,icon,title,note])=><a key={id} href={`#student/${id}`}><Icon name={icon} size={26}/><span><b>{title}</b><small>{note}</small></span><Icon name="ArrowRight" size={18}/></a>)}</div></Panel>
  </>}</RemoteState>;
}

function Academic() {
  const remote=useRemote(api.overview,'student-academic');
  return <><AssessmentTabs role="student" parent="academic"/><RemoteState remote={remote}>{remote.data && <AcademicData data={remote.data}/>}</RemoteState></>;
}
function AcademicData({data}:{data:StudentOverview}) {
  const [wave,setWave]=useState(data.history.at(-1)?.waveId||'');
  const current=data.history.find(p=>p.waveId===wave);
  const series=current?data.history.filter(p=>sameAssessment(p,current)):[];
  const previous=current?series[series.findIndex(p=>p.waveId===current.waveId)-1]:undefined;
  const delta=current?.score!=null&&previous?.score!=null?Math.round((current.score-previous.score)*10)/10:null;
  return <>
    <div className="sp-filter"><label>测评波次<select aria-label="测评波次" value={wave} onChange={e=>setWave(e.target.value)}>{data.history.length?data.history.map(p=><option value={p.waveId} key={p.waveId}>{p.label}</option>):<option value="">暂无测评</option>}</select></label><span>个人成绩 · 0分保留，缺失显示“—”</span></div>
    <Metrics items={[
      {label:'本次测评总分',value:number(current?.score),icon:'GraduationCap',color:'blue',foot:current?.label||'暂无测评'},
      {label:'较上次同口径变化',value:delta==null?'—':`${delta>0?'+':''}${delta}`,icon:'ChartLine',color:'green',foot:previous?.label||'尚无可比较的前次结果'},
      {label:'个人监测记录',value:String(data.history.length),unit:'次',icon:'CalendarDays',color:'purple',foot:'包含不同测评口径'},
    ]}/>
    <div className="sp-columns"><Panel title="同口径总分趋势"><p className="sp-note">{current?.assessmentMode==='indicators'?current.indicatorVersionName:'固定六维测评'} · 仅连接同一测评口径的结果，缺失处断开</p>{series.length?<LineChart data={[series.map(p=>p.score??NaN)]} labels={series.map(p=>p.label)} names={['个人总分']} minimum={0} height={225}/>:<div className="sp-empty">暂无测评记录</div>}</Panel>
    <Panel title="学科表现">{current?.assessmentMode==='indicators'?<div className="sp-empty"><p>本次使用指标版本测评，请查看对应指标结果。</p><a href={indicatorResultsHref('student',{waveId:current.waveId})}>查看指标测评结果 →</a></div>:<div className="sp-table"><table><thead><tr><th>学科</th><th>本次分数</th><th>上次同口径</th></tr></thead><tbody>{subjects.map((name,i)=><tr key={name}><td>{name}</td><td>{number(current?.subjects[i])}</td><td>{number(previous?.subjects[i])}</td></tr>)}</tbody></table></div>}</Panel></div>
    <Panel title="个人测评历史"><div className="sp-table"><table><thead><tr><th>波次</th><th>总分</th><th>测评日期</th><th>测评口径</th><th>详情</th></tr></thead><tbody>{data.history.map(p=><tr key={p.waveId}><td>{p.label}</td><td>{number(p.score)}</td><td>{p.date}</td><td>{p.assessmentMode==='indicators'?p.indicatorVersionName:'固定六维测评'}</td><td><button className="sp-link" onClick={()=>setWave(p.waveId)}>查看本次</button></td></tr>)}</tbody></table>{!data.history.length&&<div className="sp-empty">暂无个人测评历史</div>}</div></Panel>
  </>;
}

function Tasks() {
  const [q,setQ]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState(''),[overdue,setOverdue]=useState(false),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
  const [selected,setSelected]=useState<string|null>(()=>new URLSearchParams(location.hash.split('?')[1]||'').get('taskId'));
  const remote=useRemote(()=>api.tasks(q,status,overdue,page),JSON.stringify([q,status,overdue,page,revision]));
  const stats=useRemote(api.overview,`task-stats:${revision}`);
  return <>
    <Metrics items={taskStates.map((s,i)=>({label:s,value:number(stats.data?.tasks.counts[s]),unit:'项',icon:['ClipboardList','CirclePlay','Clock','RefreshCw','CircleCheck'][i],color:['blue','purple','orange','red','green'][i],foot:'本人全部成长任务'}))}/>
    {stats.error&&<RemoteState remote={stats}>{null}</RemoteState>}
    <form className="sp-filter" onSubmit={e=>{e.preventDefault();setQ(search);setPage(1);}}><label>任务名称<input aria-label="任务名称" placeholder="搜索成长任务" maxLength={100} value={search} onChange={e=>setSearch(e.target.value)}/></label><label>我的状态<select aria-label="我的状态" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">全部状态</option>{taskStates.map(s=><option key={s}>{s}</option>)}</select></label><label className="sp-checkbox"><input type="checkbox" checked={overdue} onChange={e=>{setOverdue(e.target.checked);setPage(1);}}/>仅逾期待处理</label><Button primary type="submit" icon="Search">查询</Button><Button onClick={()=>{setSearch('');setQ('');setStatus('');setOverdue(false);setPage(1);}}>重置</Button><Button icon="RefreshCw" onClick={()=>setRevision(v=>v+1)}>刷新</Button></form>
    <Panel title="我的成长任务" actions={<span className="sp-muted">提交后由负责教师审核</span>}><RemoteState remote={remote}><div className="sp-table"><table><thead><tr><th>任务名称</th><th>截止日期</th><th>我的状态</th><th>操作</th></tr></thead><tbody>{remote.data?.items.map(t=><tr key={t.id}><td><b>{t.name}</b></td><td>{t.dueDate||'—'}{t.overdue&&<small className="sp-overdue">已逾期，可继续补交</small>}</td><td><Badge>{t.status}</Badge></td><td><Button small onClick={()=>setSelected(t.id)}>{actionableStates.includes(t.status)?'查看并处理':'查看记录'}</Button></td></tr>)}</tbody></table>{!remote.data?.total&&<div className="sp-empty">暂无符合条件的成长任务</div>}</div><Pager page={page} total={remote.data?.total||0} size={8} onChange={setPage}/></RemoteState></Panel>
    {selected&&<TaskDetail key={selected} id={selected} onClose={()=>setSelected(null)} onSaved={()=>setRevision(v=>v+1)}/>}
  </>;
}
function TaskDetail({id,onClose,onSaved}:{id:string;onClose:()=>void;onSaved:()=>void}) {
  const remote=useRemote(()=>api.task(id),id);
  const attachments=useRemote(()=>taskAttachments.list(id),`${id}:attachments`);
  const [draft,setDraft]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
  const [attachmentVersion,setAttachmentVersion]=useState<number|null>(null),[attachmentPending,setAttachmentPending]=useState(false);
  const guard=useRef(false);
  const sub=remote.data?.submission, text=draft??sub?.note??'', dirty=draft!==null&&draft!==(sub?.note??'');
  useDraftGuard(dirty||attachmentPending,busy);
  const close=()=>{if(!(dirty||attachmentPending)||window.confirm('尚有未提交的记录或未上传文件，确定关闭吗？'))onClose();};
  const act=async(action:string)=>{
    if(guard.current||!sub||attachmentPending)return;
    guard.current=true;setBusy(true);setError('');setSuccess('');
    try {
      await live.transitionTask(id,{action,note:text.trim(),expectedVersion:attachmentVersion??sub.version});
      setAttachmentVersion(null);setDraft(null);setSuccess(action==='开始任务'?'任务已开始':'记录已提交，等待教师审核');remote.retry();onSaved();
    } catch(e) {setAttachmentVersion(null);setError(`${(e as Error).message}；输入已保留，请核对最新状态后再操作。`);remote.retry();}
    finally {guard.current=false;setBusy(false);}
  };
  return <Dialog title="成长任务详情" onClose={close} busy={busy}><RemoteState remote={remote}>{remote.data&&<div className="sp-task-detail"><h2>{remote.data.task.name}</h2><div className="sp-task-meta"><Badge>{sub?.status}</Badge><span>截止 {remote.data.task.dueDate||'未设置'}</span><span>发布人 {String(remote.data.task.owner||'教师')}</span></div><h3>任务要求</h3><p className="sp-prose">{remote.data.task.note||'暂无补充要求'}</p><StudentTaskAttachments remote={attachments} taskId={id}/>{sub?.reviewNote&&<div className="sp-review"><b>教师审核意见</b><p>{sub.reviewNote}</p></div>}{sub&&<SubmissionAttachmentEditor id={sub.id} disabled={busy} onVersion={setAttachmentVersion} onPending={setAttachmentPending} onBusy={setBusy}/>}<label className="sp-record-label">我的完成记录<textarea aria-label="我的完成记录" rows={5} maxLength={4000} disabled={busy||!actionableStates.includes(sub?.status||'')} value={text} onChange={e=>setDraft(e.target.value)}/></label><small className="sp-muted">{text.length}/4000 · 请说明完成内容与收获</small><div className="sp-actions">{['待开始','已退回'].includes(sub?.status||'')&&<Button disabled={busy||attachmentPending} onClick={()=>act('开始任务')}>开始任务</Button>}{actionableStates.includes(sub?.status||'')&&<Button primary disabled={busy||attachmentPending||!text.trim()} onClick={()=>act('提交记录')}>{busy?'处理中…':'提交记录'}</Button>}<Button onClick={close} disabled={busy}>关闭</Button></div></div>}</RemoteState>{error&&<p role="alert" className="sp-error">{error}</p>}{success&&<p role="status" className="sp-success">{success}</p>}</Dialog>;
}
function StudentTaskAttachments({remote,taskId}:{remote:{data:TaskAttachmentState|null;loading:boolean;error:string;retry:()=>void};taskId:string}) {
  return <section className="sp-attachments" aria-label="任务附件"><h3>任务附件 <small>{remote.data?.items.length??0}</small></h3><RemoteState remote={remote}>{remote.data?.items.length?<div>{remote.data.items.map(item=><article key={item.id}><span><b>{item.filename}</b><small>{taskAttachmentFileSize(item.size)}</small></span><Button small onClick={()=>void taskAttachments.download(taskId,item)}>下载</Button></article>)}</div>:<p className="sp-muted">老师尚未上传附件</p>}</RemoteState></section>;
}

function Feedback({user}:{user:UserIdentity}) {
  const remote=useRemote(api.contact,'student-contact');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const guard=useRef(false);
  return <RemoteState remote={remote}>{remote.data&&<div className="sp-feedback"><aside><Panel title="我的沟通老师"><div className="sp-contact"><div className="sp-avatar"><Icon name="User" size={28}/></div><h2>{remote.data.teacherName||'尚未建立会话'}</h2><Badge>师生沟通</Badge></div><p className="sp-note">进入会话后，收到的消息会标记为已读。</p>{!remote.data.threadId&&<Button icon="RefreshCw" onClick={remote.retry}>刷新联系人</Button>}</Panel><Panel title="沟通小提示"><p className="sp-note">可以告诉老师遇到的困难、任务完成情况或自己的想法。把问题说具体，更容易获得帮助。</p><a href="#student/tasks">查看成长任务 →</a></Panel></aside>{remote.data.threadId?<Conversation key={remote.data.threadId} id={remote.data.threadId} name={remote.data.teacherName||'老师'} user={user}/>:<Panel title="与老师交流"><div className="sp-empty"><Icon name="MessageSquare" size={48}/><h2>{remote.data.reason}</h2><p>{remote.data.canCreate?'点击下方按钮，与当前负责老师建立沟通。':'请联系学校确认负责教师与会话归属后重试。'}</p><Button primary disabled={busy||!remote.data.canCreate} onClick={async()=>{if(guard.current)return;guard.current=true;setBusy(true);setError('');try{await live.createThread(user.studentId!);remote.retry();}catch(e){setError((e as Error).message);}finally{guard.current=false;setBusy(false);}}}>{busy?'建立中…':'发起沟通'}</Button>{error&&<p role="alert" className="sp-error">{error}</p>}</div></Panel>}</div>}</RemoteState>;
}
function Conversation({id,name,user}:{id:string;name:string;user:UserIdentity}) {
  const [page,setPage]=useState(1),[revision,setRevision]=useState(0),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const guard=useRef(false),initial=useRef(true),box=useRef<HTMLDivElement>(null);
  const remote=useRemote(()=>live.messages(id,page),`${id}:${page}:${revision}`);
  useDraftGuard(Boolean(draft.trim()));
  useEffect(()=>{
    if(!remote.data)return;
    if(initial.current){initial.current=false;const last=Math.max(1,Math.ceil(remote.data.total/100));if(last!==page){setPage(last);return;}}
    let active=true;
    live.markRead(id).catch(e=>{if(active)setError((e as Error).message);});
    if(box.current)box.current.scrollTop=page===Math.max(1,Math.ceil(remote.data.total/100))?box.current.scrollHeight:0;
    return()=>{active=false;};
  },[remote.data,id,page]);
  useEffect(()=>{const refresh=()=>setRevision(v=>v+1);window.addEventListener('focus',refresh);return()=>window.removeEventListener('focus',refresh);},[]);
  return <Panel title={`与${name}的沟通`} actions={<Button small onClick={()=>setRevision(v=>v+1)}>刷新记录</Button>} className="sp-conversation"><RemoteState remote={remote}><div className="sp-messages" ref={box}>{remote.data?.items.length?remote.data.items.map(m=><article className={m.senderId===user.id?'mine':''} key={m.id}><small>{m.name} · {time(m.createdAt)}</small><p>{m.note}</p><span>{m.senderId===user.id?m.status:'老师消息'}</span></article>):<div className="sp-empty">暂无消息，向老师说说你的想法吧</div>}</div><Pager page={page} total={remote.data?.total||0} size={100} onChange={setPage}/></RemoteState><form className="sp-composer" onSubmit={async e=>{e.preventDefault();if(guard.current||!draft.trim()||!remote.data)return;guard.current=true;setBusy(true);setError('');setNotice('');try{await live.sendMessage(id,draft.trim());setDraft('');setPage(Math.max(1,Math.ceil((remote.data.total+1)/100)));setRevision(v=>v+1);setNotice('消息已发送');}catch(err){setError(`${(err as Error).message}；草稿已保留，请刷新记录确认是否送达后再发送。`);remote.retry();}finally{guard.current=false;setBusy(false);}}}><label>发送给老师<textarea aria-label="发送给老师" rows={4} maxLength={4000} value={draft} disabled={busy} placeholder="写下你的问题、进展或想法…" onChange={e=>setDraft(e.target.value)}/></label><div><span>{draft.length}/4000</span><Button primary type="submit" icon="Send" disabled={busy||!draft.trim()||!remote.data}>{busy?'发送中…':'发送消息'}</Button></div>{error&&<p role="alert" className="sp-error">{error}</p>}{notice&&<p role="status" className="sp-success">{notice}</p>}</form></Panel>;
}
