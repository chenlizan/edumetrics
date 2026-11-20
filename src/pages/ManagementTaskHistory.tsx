import {useState} from 'react';
import {Button,Badge} from '../components/ui';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {request,params} from '../services/http';
import type {Page} from '../services/http';
import type {TaskRow} from '../services/live';
import {taskEditing} from '../services/task-editing';
import {TaskEditHistory} from './TaskEditor';
import {TaskReviewHistory} from './TaskReviewHistory';
import {TaskIndividualReviewHistory} from './TaskIndividualReviewHistory';
import '../teacher-operations.css';
import '../workflow-additions.css';
type Options={schools:{id:string;name:string}[];classes:{id:string;name:string;grade:string;schoolId:string}[]};
const initial={q:'',kind:'',schoolId:'',classId:''};
export default function ManagementTaskHistory({bureau}:{bureau:boolean}){
 const [draft,setDraft]=useState(initial),[filters,setFilters]=useState(initial),[page,setPage]=useState(1),[selected,setSelected]=useState(''),[revision,setRevision]=useState(0);
 const options=useRemote(()=>request<Options>('/management-task-history/options'),'management-task-options');
 const list=useRemote(()=>request<Page<TaskRow>>(`/management-task-history?${params({...filters,page})}`),JSON.stringify([filters,page,revision]));
 return <div className="collection-history"><div className="page-title"><div><h1>教师任务历史</h1><p className="wf-note">{bureau?'本区域':'本校'}教师成长任务与班级事务 · 只读核对修改和审核记录</p></div><Button onClick={()=>setRevision(v=>v+1)}>刷新任务历史</Button></div><section className="wf-panel"><RemoteState remote={options}>{options.data&&<form className="wf-filters" onSubmit={e=>{e.preventDefault();setFilters(draft);setPage(1);setSelected('');}}>{bureau&&<label>学校<select aria-label="历史学校" value={draft.schoolId} onChange={e=>setDraft({...draft,schoolId:e.target.value,classId:''})}><option value="">全部学校</option>{options.data.schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}<label>班级<select aria-label="历史班级" value={draft.classId} onChange={e=>setDraft({...draft,classId:e.target.value})}><option value="">全部班级</option>{options.data.classes.filter(c=>!draft.schoolId||c.schoolId===draft.schoolId).map(c=><option key={c.id} value={c.id}>{bureau?(options.data!.schools.find(s=>s.id===c.schoolId)?.name+' · '):''}{c.grade} · {c.name}</option>)}</select></label><label>类型<select aria-label="历史任务类型" value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value})}><option value="">全部类型</option><option value="growth">成长任务</option><option value="work">班级事务</option></select></label><label>任务名称<input aria-label="历史任务名称" maxLength={180} value={draft.q} onChange={e=>setDraft({...draft,q:e.target.value})}/></label><Button primary type="submit">查询历史任务</Button><Button onClick={()=>{setDraft(initial);setFilters(initial);setPage(1);}}>重置历史筛选</Button></form>}</RemoteState></section><section className="wf-panel"><RemoteState remote={list}>{list.data&&<><table><thead><tr><th style={{width:'28%'}}>任务</th><th>学校／班级</th><th>发布人</th><th>截止日期</th><th>状态</th><th>操作</th></tr></thead><tbody>{list.data.items.map(t=><tr key={t.id}><td><b>{t.name}</b><p className="wf-note">{t.kind==='growth'?'成长任务':'班级事务'}</p></td><td>{String(t.school)}<p className="wf-note">{String(t.grade)} · {String(t.class)}</p></td><td>{String(t.owner)}</td><td>{t.dueDate}</td><td><Badge>{t.status}</Badge></td><td><Button small onClick={()=>setSelected(t.id)}>查看任务历史</Button></td></tr>)}</tbody></table>{!list.data.total&&<p className="wf-note">暂无符合条件的教师任务</p>}<Pager page={page} total={list.data.total} size={10} onChange={setPage}/></>}</RemoteState></section>{selected&&<HistoryDetail key={selected} id={selected} onClose={()=>setSelected('')}/>}</div>;
}
function HistoryDetail({id,onClose}:{id:string;onClose:()=>void}){
 const [tab,setTab]=useState('edit'),remote=useRemote(()=>taskEditing.state(id),id);
 if(tab==='individual')return <TaskIndividualReviewHistory taskId={id} onBack={()=>setTab('edit')}/>;
 if(tab==='batch')return <TaskReviewHistory taskId={id} onBack={()=>setTab('edit')}/>;
 return <Dialog title="教师任务历史详情" onClose={onClose}><div className="modal-body wf-history"><RemoteState remote={remote}>{remote.data&&<><h2>{remote.data.task.name}</h2><p className="wf-note">{String(remote.data.task.school)} · {String(remote.data.task.class)} · {remote.data.task.status}</p><h3>当前任务要求</h3><pre>{remote.data.task.note}</pre>{remote.data.task.kind==='growth'&&<div className="wf-actions"><Button onClick={()=>setTab('individual')}>逐条审核记录</Button><Button onClick={()=>setTab('batch')}>批量审核记录</Button></div>}<h3>任务修改历史</h3><TaskEditHistory id={id}/></>}</RemoteState></div><div className="modal-footer"><Button onClick={onClose}>关闭任务历史</Button></div></Dialog>;
}
