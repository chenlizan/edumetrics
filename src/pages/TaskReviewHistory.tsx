import {SubmissionFileLinks} from './SubmissionAttachments';
import {useState} from 'react';
import {Badge,Button} from '../components/ui';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {taskReviewHistory} from '../services/task-review-history';
import type {ReviewHistoryFilter} from '../services/task-review-history';
const time=(s:string)=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});

export function TaskReviewHistory({taskId,onBack}:{taskId:string;onBack:()=>void}){
 const [page,setPage]=useState(1),[action,setAction]=useState<ReviewHistoryFilter>(''),[expanded,setExpanded]=useState(''),[revision,setRevision]=useState(0);
 const remote=useRemote(()=>taskReviewHistory.list(taskId,page,action),JSON.stringify([taskId,page,action,revision]));
 return <Dialog title="批量审核记录" onClose={onBack}><div className="to-review-history">
 <p className="to-note">仅展示当前有权查看完整名单的批次。历史结果保留审核时的状态，不会随学生重交而改变；逐条审核不在此列表中。</p>
 <div className="to-history-filters"><label>审核操作<select aria-label="审核记录操作" value={action} onChange={e=>{setAction(e.target.value as ReviewHistoryFilter);setPage(1);setExpanded('');}}><option value="">全部操作</option><option value="审核通过">批量通过</option><option value="退回修改">批量退回</option></select></label><span>{remote.data?`共 ${remote.data.total} 个批次`:''}</span><Button small onClick={()=>{setExpanded('');setRevision(v=>v+1);}}>刷新记录</Button></div>
 <RemoteState remote={remote}>{remote.data?.items.map(batch=><article className="to-history-batch" key={batch.id}><header><Badge>{batch.action==='审核通过'?'批量通过':'批量退回'}</Badge><b>{batch.count} 份</b><time>{time(batch.createdAt)}</time></header><div className="to-history-actor"><span>审核人：{batch.actor}{batch.actorSource==='current'?'（当前资料）':''}</span><Button small onClick={()=>setExpanded(expanded===batch.id?'':batch.id)}>{expanded===batch.id?'收起记录':'查看记录'}</Button></div>{expanded===batch.id&&<BatchDetail key={batch.id} taskId={taskId} id={batch.id}/>}</article>)}{remote.data?.total===0&&<p className="to-empty">暂无可查看的批量审核记录</p>}<Pager page={page} total={remote.data?.total||0} size={5} onChange={next=>{setPage(next);setExpanded('');}}/></RemoteState>
 <div className="settings-dialog-actions"><Button onClick={onBack}>返回任务详情</Button></div>
 </div></Dialog>;
}

function BatchDetail({taskId,id}:{taskId:string;id:string}){
 const remote=useRemote(()=>taskReviewHistory.detail(taskId,id),`${taskId}:${id}`);
 return <div className="to-history-detail"><RemoteState remote={remote}>{remote.data&&<><h3>统一审核说明</h3><p className="to-preserve">{remote.data.note}</p><p className="to-note">审核时任务版本 {remote.data.taskVersion} · 共 {remote.data.count} 份</p><div className="to-history-targets">{remote.data.items.map(item=><section key={item.id}><header><div><b>{item.name}</b><small>学号：{item.studentNo||'未记录'}{item.nameSource==='current'?' · 姓名与学号取自当前资料':' · 审核时资料'}</small></div><Badge>{item.status}</Badge></header><p className="to-note">当次提交版本 {item.submittedVersion} → 审核后版本 {item.version}</p>{item.submittedNote===null?<p className="to-history-legacy">此历史批次未保存提交正文快照</p>:<details><summary>查看当时提交内容</summary><p className="to-preserve">{item.submittedNote||'当时提交内容为空'}</p></details>}<SubmissionFileLinks id={item.id} items={item.attachments||[]}/></section>)}</div></>}</RemoteState></div>;
}
