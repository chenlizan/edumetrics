import {Button} from '../components/ui';
import type {SubmissionRow} from '../services/live';
import type {ReviewAction} from '../services/task-batch-review';

export const REVIEW_SELECTION_LIMIT=50;

export function TaskReviewSelection({selected,visibleRows,pageReady,enabled,note,onChange,onAction,onClear}:{selected:SubmissionRow[];visibleRows:SubmissionRow[];pageReady:boolean;enabled:boolean;note:string;onChange:(rows:SubmissionRow[])=>void;onAction:(action:ReviewAction)=>void;onClear:()=>void}){
 const selectedIds=new Set(selected.map(r=>r.id)),visibleIds=new Set(visibleRows.map(r=>r.id));
 const pending=visibleRows.filter(r=>r.status==='待审核');
 const additions=pending.filter(r=>!selectedIds.has(r.id));
 const currentCount=selected.filter(r=>visibleIds.has(r.id)).length;
 const all=pending.length>0&&additions.length===0,partial=!all&&pending.some(r=>selectedIds.has(r.id));
 const remaining=REVIEW_SELECTION_LIMIT-selected.length,exceeds=additions.length>remaining;
 return <section className="to-review-selection" aria-label="批量审核选择">
 <div className="to-batch-toolbar"><label><input type="checkbox" aria-label="全选本页待审核" ref={node=>{if(node)node.indeterminate=partial;}} checked={all} disabled={!enabled||!pending.length||(!all&&exceeds)} onChange={e=>{if(e.target.checked){if(!exceeds)onChange([...selected,...additions]);}else{const ids=new Set(pending.map(r=>r.id));onChange(selected.filter(r=>!ids.has(r.id)));}}}/>全选本页待审核</label>
 <span aria-live="polite">已选 {selected.length}/{REVIEW_SELECTION_LIMIT} 份{pageReady?` · 本页 ${currentCount} 份 · 本页外 ${selected.length-currentCount} 份`:' · 本页读取后显示分布'}</span>
 <Button small primary disabled={!enabled||!selected.length} onClick={()=>onAction('审核通过')}>批量通过</Button><Button small disabled={!enabled||!selected.length} onClick={()=>onAction('退回修改')}>批量退回</Button>
 <Button small disabled={!enabled||!currentCount} onClick={()=>onChange(selected.filter(r=>!visibleIds.has(r.id)))}>取消本页选择</Button>
 {(selected.length>0||note)&&<Button small disabled={!enabled} onClick={onClear}>清空批量草稿</Button>}
 <small>翻页保留选择，最多50份。核对页会展示全部已选记录。</small>
 {exceeds&&!all&&<small className="to-selection-limit" role="status">{remaining===0?'已达到50份上限，请移除部分记录后再选。':`还可选择 ${remaining} 份；全选本页将超过上限，请逐条勾选。`}</small>}
 {note&&<small>上次审核说明已保留，选择记录后可继续核对。</small>}</div>
 {selected.length>0&&<details className="to-selected-roster"><summary>查看已选名单（{selected.length}份）</summary><p>保留勾选时的内容和版本，提交时会重新核验。</p><ul>{selected.map(row=><li key={row.id}><span><b>{row.name}</b><small>{pageReady?(visibleIds.has(row.id)?'本页':'本页外'):'所在页待核对'} · 勾选时版本 {row.version}</small></span><button type="button" className="button small" disabled={!enabled} onClick={()=>onChange(selected.filter(r=>r.id!==row.id))} aria-label={`移除${row.name}`}>移除</button></li>)}</ul></details>}
 </section>;
}
