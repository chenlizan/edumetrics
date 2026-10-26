import {SubmissionFileLinks} from './SubmissionAttachments';
import {useState} from 'react';
import {Badge,Button} from '../components/ui';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {individualReviewHistory} from '../services/task-individual-review';
import type {ReviewHistoryFilter} from '../services/task-review-history';

export function TaskIndividualReviewHistory({taskId,onBack}:{taskId:string;onBack:()=>void}){
 const [page,setPage]=useState(1),[action,setAction]=useState<ReviewHistoryFilter>(''),[revision,setRevision]=useState(0);
 const remote=useRemote(()=>individualReviewHistory(taskId,page,action),JSON.stringify([taskId,page,action,revision]));
 return <Dialog title="逐条审核记录" onClose={onBack}><div className="to-review-history">
 <p className="to-note">仅展示此功能启用后保存的逐条审核；更早记录无法还原完整内容。批量操作请查看“批量审核记录”。历史正文和结果不会随学生重交而改变。</p>
 <div className="to-history-filters"><label>审核操作<select aria-label="逐条审核操作" value={action} onChange={e=>{setAction(e.target.value as ReviewHistoryFilter);setPage(1);}}><option value="">全部操作</option><option value="审核通过">审核通过</option><option value="退回修改">退回修改</option></select></label><span>{remote.data?`共 ${remote.data.total} 条记录`:''}</span><Button small onClick={()=>setRevision(v=>v+1)}>刷新记录</Button></div>
 <RemoteState remote={remote}>{remote.data?.items.map(item=><article className="to-history-batch to-individual-history" key={`${item.id}:${revision}:${page}:${action}`}><header><Badge>{item.status}</Badge><b>{item.name}</b><time>{new Date(item.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</time></header><p className="to-note">学号：{item.studentNo||'未记录'} · 审核人：{item.actor} · 均为审核时资料</p><h3>审核说明</h3><p className="to-preserve">{item.note}</p><p className="to-note">审核时任务版本 {item.taskVersion} · 当次提交版本 {item.submittedVersion} → 审核后版本 {item.version}</p><details><summary>查看当时提交内容</summary><p className="to-preserve">{item.submittedNote||'当时提交内容为空'}</p></details><SubmissionFileLinks id={item.submissionId} items={item.attachments||[]}/></article>)}{remote.data?.total===0&&<p className="to-empty">暂无可查看的逐条审核记录</p>}<Pager page={page} total={remote.data?.total||0} size={5} onChange={setPage}/></RemoteState>
 <div className="settings-dialog-actions"><Button onClick={onBack}>返回任务详情</Button></div>
 </div></Dialog>;
}
