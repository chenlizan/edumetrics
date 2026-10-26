import Drawer from '../components/Drawer';
import { useEffect, useState } from "react";
import { Panel, Button, Table, Badge } from "../components/ui";
import { api, isOverdue, riskActions, riskEvaluation, MOCK_TODAY } from "../services/api";
import type { RiskAction } from "../services/api";
import type { PageProps } from "./types";

export default function Intervention({ rows, filters, targetId, onAction, onRefresh }: PageProps) {
  const [selectedId, setSelectedId] = useState("");
  const [action, setAction] = useState<RiskAction | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [page,setPage]=useState(1),scope=JSON.stringify(filters),ids=rows.map(r=>r.id).join('|');
  useEffect(()=>{setPage(1);},[scope,ids]);
  useEffect(()=>{if(selectedId&&!rows.some(r=>r.id===selectedId))setSelectedId('');},[ids,selectedId]);
  useEffect(()=>{if(targetId&&rows.some(r=>r.id===targetId))setSelectedId(targetId);},[targetId,ids]);
  const current = rows.find(r => r.id === selectedId),pages=Math.max(1,Math.ceil(rows.length/15));
  const evaluation = current ? riskEvaluation(current) : [];
  return <div className="intervention-workspace">
    <Panel title="预警对象列表" actions={<Button small icon="Download" onClick={() => onAction("导出数据")}>导出数据</Button>}>
      <p className="scope-note">当前筛选共 {rows.length} 条支持记录 · 截至 {MOCK_TODAY} · 点击对象查看方案与处理进展</p>
      <Table columns={[
        { key: "name", title: "班级 / 学生" }, { key: "school", title: "所属学校" },
        { key: "risk", title: "风险等级", render: r => <Badge>{r.risk}</Badge> },
        { key: "topic", title: "主要风险" }, { key: "count", title: "预警人数" },
        { key: "owner", title: "负责人" }, { key: "dueDate", title: "截止日期" },
        { key: "status", title: "处理状态", render: r => <Badge>{r.status}</Badge> },
        { key: "overdue", title: "时效", render: r => <span className={isOverdue(r) ? "negative" : "muted"}>{isOverdue(r) ? "已逾期" : r.status === "已结案" ? "已完成" : "期限内"}</span> },
        { key: "action", title: "操作", render: r => <button className="text-link" onClick={() => { setSelectedId(r.id); setAction(null); setError(""); }}>查看处理</button> },
      ]} rows={rows.slice((page-1)*15,page*15)} selected={current?.id} onSelect={r => { setSelectedId(r.id); setAction(null); setError(""); }} />
      <div className="pagination"><Button small disabled={page===1} onClick={()=>setPage(p=>p-1)}>上一页</Button><span>第 {page} / {pages} 页 · 共 {rows.length} 条</span><Button small disabled={page>=pages} onClick={()=>setPage(p=>p+1)}>下一页</Button></div>
    </Panel>
    {current && <Drawer title={`${current.school} · ${current.name}`} onClose={()=>{setSelectedId('');setAction(null);}}><Panel title={`${current.school} · ${current.name}`} actions={<Badge>{current.status}</Badge>}>
      <div className="case-summary">
        <span>负责人：<b>{current.owner}</b></span><span>截止：<b>{current.dueDate}</b></span>
        <span>预警：<b>{current.count} / {current.total} 人（{(Number(current.count) / Number(current.total) * 100).toFixed(1)}%）</b></span>
        {isOverdue(current) && <strong className="negative">已逾期，请优先处理</strong>}
      </div>
      <div className="case-columns">
        <section>
          <h3>干预方案与处理</h3>
          <p>{current.plan||'暂无支持方案，请先制定方案。'}</p>
          <p className="scope-note">目标：心理健康风险指数下降20%，学习动力指数提升15%。复核说明应包含执行证据与后续安排，结案不等同于指标全部达标。</p>
          <div className="workflow-actions">{current.status !== "已结案" && <Button onClick={() => { setAction("记录行动"); setNote(""); setError(""); }}>记录行动</Button>}{riskActions(current).map(a => <Button key={a} primary={a !== "退回跟踪"} onClick={() => { setAction(a); setNote(""); setError(""); }}>{a}</Button>)}</div>
          {action && <form className="workflow-form" onSubmit={async e => {
            e.preventDefault(); setBusy(true); setError("");
            try { await api.transitionRisk(current.id, action, note); setAction(null); setNote(""); onRefresh?.(); }
            catch (err) { setError(err instanceof Error ? err.message : "操作失败，请重试"); }
            finally { setBusy(false); }
          }}>
            <label><b>{action}说明</b><textarea aria-label="处理说明" required rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="填写执行记录、复核依据或结案后的跟踪安排" /></label>
            {error && <p role="alert" className="negative">{error}</p>}
            <div className="workflow-actions"><Button primary type="submit" disabled={busy}>{busy ? "保存中…" : `确认${action}`}</Button><Button disabled={busy} onClick={() => setAction(null)}>取消</Button></div>
          </form>}
          {current.status === "已结案" && <p className="positive">已完成复核与结案，处理记录已留存。</p>}
          <h3>处理记录</h3>
          <ol className="case-history">{String(current.history || "").split("\n").map((entry,i) => <li key={i}>{entry}</li>)}</ol>
        </section>
        <section>
          <h3>干预效果评估</h3>
          <p className="scope-note">同一对象干预前后对比 · 0–100分 · 相对变化以干预前为基数</p>
          <table className="evaluation-table"><thead><tr><th>指标 / 改善方向</th><th>干预前</th><th>干预后</th><th>变化</th></tr></thead><tbody>{evaluation.map(item => <tr key={item.name}>
            <td>{item.name}<small>{item.higherIsBetter ? "越高越好" : "越低越好"}</small></td><td>{item.before.toFixed(1)}</td><td>{item.after.toFixed(1)}</td>
            <td className={item.improved === null ? "muted" : item.improved ? "positive" : "negative"}>{item.direction}{item.percent === null ? "（基数为0）" : ` ${item.percent.toFixed(1)}%`}</td>
          </tr>)}</tbody></table>
          <div className="evaluation-conclusion"><h3>评估结论</h3><p>{evaluation.map(item => `${item.name}${item.direction}${item.percent === null ? "（无法计算变化率）" : item.percent.toFixed(1) + "%"}`).join("；")}。</p><p>{evaluation.some(item => item.improved === false) ? "仍有指标恶化，建议调整支持措施并持续跟踪。" : "当前指标未见恶化，请结合执行证据与目标达成情况复核。"}</p></div>
        </section>
      </div>
    </Panel></Drawer>}
  </div>;
}
