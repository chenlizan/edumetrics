import ManagementTaskHistory from './ManagementTaskHistory';
import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Icon,
  Metrics,
  Panel,
  Progress as ProgressBar,
} from "../components/ui";
import type { UserIdentity } from "../services/auth";
import { download, params, request } from "../services/http";
import { collections } from "../services/collections";
import type {
  ClassRecord,
  CollectionConfig,
  CollectionRow,
  Filters,
  Preview,
} from "../services/collections";
import { live } from "../services/live";
import { waves } from "../services/waves";
import { Dialog, GridTable, Pager, RemoteState, useRemote } from "./Settings";
import {
  errorText,
  ImportDialog,
  Picker,
  StageField,
} from "./IndicatorWidgets";
import "../collections.css";
import "../management-dialogs.css";
import { indicatorResultsHref } from "../roles/config";
const empty: Filters = {
  q: "",
  year: "",
  waveId: "",
  schoolId: "",
  stage: "",
  status: "",
  overdue: "",
};
const num = (n: number | null | undefined) => (n == null ? "—" : String(n));
const rate = (n: number | null | undefined) => (n == null ? "—" : `${n}%`);
const time = (s: string | null) =>
  s
    ? new Date(s.endsWith("Z") ? s : s + "Z").toLocaleString("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour12: false,
      })
    : "—";
const waveChoices = (q: string, page: number) =>
  waves.list({ q, page, size: 20 });
const schoolChoices = (q: string, page: number) =>
  live.list<{ id: string; name: string }>("schools", { q, page, size: 20 });

export default function CollectionManagement({ user }: { user: UserIdentity }) {
  const [view,setView]=useState('collection');
  const management=['school','bureau'].includes(user.role);
  return <>{management&&<nav className="wf-section-tabs" aria-label="采集与任务历史"><button aria-pressed={view==='collection'} onClick={()=>setView('collection')}>{user.role==='school'?'数据填报':'数据采集'}</button><button aria-pressed={view==='history'} onClick={()=>setView('history')}>教师任务历史</button></nav>}{management&&view==='history'?<ManagementTaskHistory bureau={user.role==='bureau'}/>:<CollectionContent user={user}/>}</>;
}
function CollectionContent({ user }: { user: UserIdentity }) {
  const [draft, setDraft] = useState<Filters>(empty),
    [query, setQuery] = useState<Filters>(empty),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState(
      () =>
        new URLSearchParams(location.hash.split("?")[1] || "").get("record") ||
        "",
    ),
    [modal, setModal] = useState<{
      mode: "create" | "edit" | "publish" | "close";
      row?: CollectionRow;
    } | null>(null),
    [toast, setToast] = useState(""),
    [error, setError] = useState(""),
    [importing, setImporting] = useState<{
      waveId: string;
      mode: string;
    } | null>(null);
  const bureau = user.role === "bureau",
    teacher = user.role === "teacher";
  const list = useRemote(
    () => collections.list(query, page),
    JSON.stringify({ query, page, revision }),
  );
  const stats = useRemote(
    () => collections.summary(query),
    JSON.stringify({ query, revision }),
  );
  const activeId = selected || list.data?.items[0]?.id || "";
  const detail = useRemote(
    () => (activeId ? collections.detail(activeId) : Promise.resolve(null)),
    `${activeId}:${revision}`,
  );
  const row = detail.data;
  useEffect(() => {
    const update = () =>
      setSelected(
        new URLSearchParams(location.hash.split("?")[1] || "").get("record") ||
          "",
      );
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  const refresh = () => setRevision((v) => v + 1);
  const done = (r: CollectionRow) => {
    setModal(null);
    setSelected(r.id);
    refresh();
    setToast("操作已完成，数据已刷新");
  };
  return (
    <div className="collection-management">
      <div className="page-title">
        <div className="title-main">
          <Icon name="Database" size={34} />
          <div>
            <h1>{bureau ? "数据采集管理" : "数据填报"}</h1>
            <p>
              {bureau
                ? "管理区域采集任务，跟踪学校审核汇总与独立成绩导入"
                : teacher
                  ? "提交负责班级的填报说明，查看学校审核意见"
                  : "组织本校班级填报、审核退回与汇总提交"}
            </p>
          </div>
        </div>
        <Button icon="RefreshCw" onClick={refresh}>
          刷新数据
        </Button>
      </div>
      {toast && (
        <div className="collection-feedback" role="status">
          {toast}
          <button aria-label="关闭提示" onClick={() => setToast("")}>
            ×
          </button>
        </div>
      )}
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
      <form
        className="collection-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery({ ...draft });
          setPage(1);
          setSelected("");
        }}
      >
        <label>
          任务名称
          <input
            aria-label="搜索任务名称"
            placeholder="搜索任务名称"
            value={draft.q}
            onChange={(e) => setDraft((v) => ({ ...v, q: e.target.value }))}
          />
        </label>
        <label>
          学年
          <input
            aria-label="筛选学年"
            placeholder="全部，例如2026-2027"
            value={draft.year}
            onChange={(e) => setDraft((v) => ({ ...v, year: e.target.value }))}
          />
        </label>
        <label>
          学段
          <select
            aria-label="筛选学段"
            value={draft.stage}
            onChange={(e) => setDraft((v) => ({ ...v, stage: e.target.value }))}
          >
            <option value="">全部学段</option>
            {["小学", "初中", "高中"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          状态
          <select
            aria-label="筛选任务状态"
            value={draft.status}
            onChange={(e) =>
              setDraft((v) => ({ ...v, status: e.target.value }))
            }
          >
            <option value="">全部状态</option>
            {["草稿", "已发布", "已完成", "已关闭"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="collection-check">
          <input
            type="checkbox"
            checked={draft.overdue === "true"}
            onChange={(e) =>
              setDraft((v) => ({
                ...v,
                overdue: e.target.checked ? "true" : "",
              }))
            }
          />
          仅逾期
        </label>
        <Picker
          label="筛选波次"
          nullable
          value={draft.waveId || null}
          fetcher={waveChoices}
          queryKey="collection-filter-wave"
          onChange={(id) => setDraft((v) => ({ ...v, waveId: id || "" }))}
        />
        {bureau && (
          <Picker
            label="筛选学校"
            nullable
            value={draft.schoolId || null}
            fetcher={schoolChoices}
            queryKey="collection-filter-school"
            onChange={(id) => setDraft((v) => ({ ...v, schoolId: id || "" }))}
          />
        )}
        <Button primary type="submit">
          查询
        </Button>
        <Button
          onClick={() => {
            setDraft(empty);
            setQuery(empty);
            setPage(1);
            setSelected("");
          }}
        >
          重置
        </Button>
      </form>
      <RemoteState remote={stats}>
        <Metrics
          items={[
            {
              label: "采集任务",
              value: num(stats.data?.taskCount),
              unit: "项",
              icon: "ClipboardList",
              color: "blue",
            },
            {
              label: teacher ? "负责班级审核" : "已汇总学校任务",
              value: teacher
                ? rate(stats.data?.completionRate)
                : num(stats.data?.completedSchools),
              unit: teacher ? "" : "项",
              icon: "School",
              color: "green",
            },
            {
              label: "待审核班级",
              value: num(stats.data?.pendingClasses),
              unit: "个",
              icon: "Clock",
              color: "orange",
            },
            {
              label: "审核完成率",
              value: rate(stats.data?.completionRate),
              unit: "",
              icon: "ChartPie",
              color: "purple",
            },
            {
              label: "当前退回班级",
              value: num(stats.data?.returnedClasses),
              unit: "个",
              icon: "TriangleAlert",
              color: "red",
            },
          ]}
        />
      </RemoteState>
      <div className="collection-grid-real">
        <div className="stack">
          <Panel
            title="采集任务列表"
            accent
            actions={
              <>
                {!teacher && (
                  <Button
                    primary
                    icon="Plus"
                    onClick={() => setModal({ mode: "create" })}
                  >
                    新建任务
                  </Button>
                )}
                <Button
                  icon="Download"
                  onClick={async () => {
                    try {
                      await download(
                        `/collection-tasks/export?${params(query)}`,
                        "采集任务.csv",
                      );
                    } catch (e) {
                      setError(errorText(e));
                    }
                  }}
                >
                  导出CSV
                </Button>
              </>
            }
          >
            <RemoteState remote={list}>
              <GridTable
                headers={[
                  "任务名称／波次",
                  "采集类型",
                  "时间范围",
                  "目标学生／班级",
                  "审核完成率",
                  "负责人",
                  "状态／版本",
                  "操作",
                ]}
              >
                {list.data?.items.map((r) => (
                  <tr
                    key={r.id}
                    className={r.id === activeId ? "selected" : ""}
                  >
                    <td>
                      <button
                        className="text-link collection-task-name"
                        title={r.name}
                        onClick={() => setSelected(r.id)}
                      >
                        {r.name}
                      </button>
                      <small className="collection-task-wave" title={`${r.wave || "历史独立任务"} · ${r.stages.join("、") || "学段未登记"}`}>
                        {r.wave || "历史独立任务"} ·{" "}
                        {r.stages.join("、") || "学段未登记"}
                      </small>
                    </td>
                    <td>
                      班级说明填报
                      <small>
                        {r.assessmentMode === "indicators"
                          ? "指标版本成绩"
                          : "固定成绩"}
                      </small>
                    </td>
                    <td>
                      {r.startsAt}
                      <small>
                        至 {r.endsAt}
                        {r.overdue ? " · 逾期" : ""}
                      </small>
                    </td>
                    <td>
                      {num(r.studentCount)} 人
                      <small>{r.classCount} 个班级</small>
                    </td>
                    <td>
                      {r.completionRate !== null ? (
                        <ProgressBar value={r.completionRate} />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{r.owner}</td>
                    <td>
                      <Badge>{r.status}</Badge>
                      <small>
                        版本 {r.version}
                        {r.legacy ? " · 历史任务" : ""}
                      </small>
                      {r.waveStatus === "已关闭" && (
                        <small>关联波次已关闭</small>
                      )}
                    </td>
                    <td>
                      <div className="collection-actions">
                        <button
                          className="text-link"
                          onClick={() => setSelected(r.id)}
                        >
                          查看
                        </button>
                        {r.manageable && r.status === "草稿" && (
                          <>
                            <button
                              className="text-link"
                              onClick={() => setModal({ mode: "edit", row: r })}
                            >
                              编辑
                            </button>
                            <button
                              className="text-link"
                              onClick={() =>
                                setModal({ mode: "publish", row: r })
                              }
                            >
                              发布
                            </button>
                          </>
                        )}
                        {r.manageable && r.status === "已发布" && (
                          <button
                            className="text-link"
                            onClick={() => setModal({ mode: "close", row: r })}
                          >
                            关闭
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </GridTable>
              {!list.data?.items.length && (
                <p className="settings-empty">没有符合条件的采集任务</p>
              )}
              <Pager
                page={page}
                total={list.data?.total || 0}
                onChange={setPage}
              />
            </RemoteState>
          </Panel>
          {activeId && (
            <RemoteState remote={detail}>
              {row && (
                <>
                  <Panel title={`${row.name} · 任务配置`} className="collection-config-panel" accent>
                    <div className="collection-config-content">
                    <p className="collection-note">{row.note}</p>
                    <div className="collection-detail-line">
                      <Badge>{row.status}</Badge>
                      <span>目标学段：{row.stages.join("、") || "—"}</span>
                      <span>目标学生：{num(row.studentCount)}</span>
                      <span>
                        班级已提交：{row.submittedClasses}/{row.classCount}
                      </span>
                    </div>
                    {row.closeReason && <p>关闭原因：{row.closeReason}</p>}
                    {row.waveStatus === "已关闭" && (
                      <p className="settings-error">
                        关联波次已关闭，填报、审核和汇总均已停止。
                      </p>
                    )}
                    {row.waveId && (
                      <p>
                        <span>
                          波次测评完成率（
                          {bureau ? "区域" : teacher ? "负责班级" : "本校"}）：
                          {rate(row.assessmentCompletionRate)}
                        </span>
                        {row.assessmentMode === "indicators" && (
                          <>
                            {" "}
                            ·{" "}
                            <a
                              href={indicatorResultsHref(user.role, { waveId: row.waveId })}
                            >
                              查看指标测评结果
                            </a>
                          </>
                        )}{" "}
                        · 测评进度独立于说明填报，不以审核通过代替成绩。
                      </p>
                    )}
                    {bureau && row.waveId && (
                      <div className="collection-config-actions">
                      <Button
                        icon="Upload"
                        disabled={row.waveStatus !== "已发布"}
                        onClick={() =>
                          setImporting({
                            waveId: row.waveId,
                            mode: row.assessmentMode,
                          })
                        }
                      >
                        导入关联波次成绩
                      </Button>
                      </div>
                    )}
                    </div>
                  </Panel>
                  {row.status !== "草稿" && (
                    <CollectionRecords
                      key={`${row.id}:${revision}`}
                      row={row}
                      user={user}
                      onSuccess={() => {
                        refresh();
                        setToast("处理已完成，进度已刷新");
                      }}
                    />
                  )}
                </>
              )}
            </RemoteState>
          )}
        </div>
        <div className="stack">
          <Panel title="采集工作流程" accent>
            <div className="collection-flow">
              {[
                {
                  name: "发布任务",
                  icon: "Send",
                  text: "确认波次目标，冻结采集范围",
                },
                {
                  name: "教师说明填报",
                  icon: "FileText",
                  text: "负责教师逐班提交说明",
                },
                {
                  name: "学校审核",
                  icon: "ShieldCheck",
                  text: "审核通过或填写意见退回",
                },
                {
                  name: "学校汇总",
                  icon: "Lock",
                  text: "所有班级通过后确认汇总",
                },
              ].map((f, i) => (
                <div key={f.name}>
                  <span>
                    <Icon name={f.icon} size={24} />
                  </span>
                  <b>
                    {i + 1}. {f.name}
                  </b>
                  <p>{f.text}</p>
                </div>
              ))}
            </div>
            <p className="settings-note">
              截止日期仅提示逾期，可补报；已通过／已汇总记录不支持撤回。
            </p>
          </Panel>
          {bureau ? (
            row?.waveId ? (
              <ImportQuality
                key={`${row.waveId}:${revision}`}
                waveId={row.waveId}
              />
            ) : (
              <Panel title="波次成绩导入校验概览">
                <p className="settings-empty">选择关联波次的任务后查看。</p>
              </Panel>
            )
          ) : (
            row && (
              <Panel title="班级审核概览" accent>
                <div className="collection-quality-counts">
                  <p>
                    待提交{" "}
                    <b>
                      {row.classCount -
                        row.submittedClasses -
                        row.returnedClasses}
                    </b>
                  </p>
                  <p>
                    待审核 <b>{row.pendingClasses}</b>
                  </p>
                  <p>
                    已通过 <b>{row.approvedClasses}</b>
                  </p>
                  <p>
                    当前退回 <b>{row.returnedClasses}</b>
                  </p>
                </div>
                <p className="settings-note">下方操作记录保留真实退回历史。</p>
              </Panel>
            )
          )}
          {row && row.status !== "草稿" && (
            <EventLog key={`${row.id}:${revision}`} id={row.id} />
          )}
        </div>
      </div>
      {modal && (
        <TaskDialog
          user={user}
          mode={modal.mode}
          row={modal.row}
          onClose={() => setModal(null)}
          onSuccess={done}
        />
      )}
      {importing && (
        <ImportDialog
          kind={
            importing.mode === "indicators"
              ? "dynamic-assessments"
              : "assessments"
          }
          waveId={importing.waveId}
          onClose={() => {
            setImporting(null);
            refresh();
          }}
          onSuccess={() => {
            refresh();
            setToast("成绩已导入；班级审核进度保持原流程");
          }}
        />
      )}
    </div>
  );
}

function SchoolPicker({
  waveId,
  value,
  onChange,
}: {
  waveId: string;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1);
  const remote = useRemote(
    () => collections.eligibleSchools(waveId, search, page),
    `${waveId}:${search}:${page}`,
  );
  return (
    <section className="collection-school-picker">
      <b>目标学校 · 已选择 {value.length} 所（跨页保留）</b>
      <div className="settings-filters">
        <input
          aria-label="搜索目标学校"
          placeholder="学校名称／编码"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button
          onClick={() => {
            setSearch(q);
            setPage(1);
          }}
        >
          搜索学校
        </Button>
        <Button onClick={() => onChange([])}>清空选择</Button>
      </div>
      <RemoteState remote={remote}>
        <div className="collection-school-options">
          {remote.data?.items.map((s) => (
            <label key={s.id}>
              <input
                type="checkbox"
                checked={value.includes(s.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...value, s.id]
                      : value.filter((id) => id !== s.id),
                  )
                }
              />
              {s.name}
            </label>
          ))}
        </div>
        {!remote.data?.items.length && <p>没有符合条件的学校</p>}
        <Pager page={page} total={remote.data?.total || 0} onChange={setPage} />
      </RemoteState>
    </section>
  );
}

function TaskDialog({
  user,
  mode,
  row,
  onClose,
  onSuccess,
}: {
  user: UserIdentity;
  mode: "create" | "edit" | "publish" | "close";
  row?: CollectionRow;
  onClose: () => void;
  onSuccess: (r: CollectionRow) => void;
}) {
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Shanghai",
  });
  const [form, setForm] = useState<CollectionConfig>(() =>
    row
      ? {
          name: row.name,
          note: row.note,
          waveId: row.waveId || "",
          startsAt: row.startsAt,
          endsAt: row.endsAt,
          schoolIds: row.schoolIds,
          stages: row.stages,
        }
      : {
          name: "",
          note: "",
          waveId: "",
          startsAt: today,
          endsAt: today,
          schoolIds: user.role === "school" ? [user.schoolId!] : [],
          stages: [],
        },
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState<Preview | null>(null),
    [reason, setReason] = useState("");
  const run = async (action: "save" | "preview" | "publish" | "close") => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "preview") {
        setPreview(await collections.preview(row!.id, row!.version));
        return;
      }
      const result =
        action === "publish"
          ? await collections.publish(row!.id, row!.version, preview!.token)
          : action === "close"
            ? await collections.close(row!.id, row!.version, reason)
            : mode === "edit"
              ? await collections.edit(row!.id, form, row!.version)
              : await collections.create(form);
      onSuccess(result);
    } catch (e) {
      setError(errorText(e));
      if (action === "publish") setPreview(null);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={
        mode === "create"
          ? "新建采集任务"
          : mode === "edit"
            ? "编辑采集草稿"
            : mode === "publish"
              ? "发布采集任务"
              : "提前关闭采集任务"
      }
      busy={busy}
      onClose={onClose}
    >
      <form className={`collection-dialog-form${mode === "create" || mode === "edit" ? " collection-dialog-wide" : ""}`}
        onSubmit={(e) => { e.preventDefault(); if (mode === "create" || mode === "edit") void run("save"); }}>
      <div className="modal-body collection-task-body">
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
        {mode === "create" || mode === "edit" ? (
            <fieldset disabled={busy} className="collection-form">
              <h3 className="collection-section-title">基本信息</h3>
              <div className="collection-form-grid">
              <label>
                任务名称
                <input
                  aria-label="任务名称"
                  required
                  maxLength={180}
                  value={form.name}
                  onChange={(e) =>
                    setForm((v) => ({ ...v, name: e.target.value }))
                  }
                />
              </label>
              <Picker
                label="关联波次"
                value={form.waveId || null}
                name={row?.wave}
                queryKey="collection-create-wave"
                fetcher={collections.eligibleWaves}
                onChange={(id) =>
                  setForm((v) => ({
                    ...v,
                    waveId: id || "",
                    schoolIds: user.role === "school" ? [user.schoolId!] : [],
                    stages: [],
                  }))
                }
              />
              </div>
              <h3 className="collection-section-title">采集时间</h3>
              <div className="collection-dates">
                <label>
                  开始日期
                  <input
                    aria-label="开始日期"
                    type="date"
                    required
                    value={form.startsAt}
                    onChange={(e) =>
                      setForm((v) => ({ ...v, startsAt: e.target.value }))
                    }
                  />
                </label>
                <label>
                  截止日期
                  <input
                    aria-label="截止日期"
                    type="date"
                    required
                    value={form.endsAt}
                    onChange={(e) =>
                      setForm((v) => ({ ...v, endsAt: e.target.value }))
                    }
                  />
                </label>
              </div>
              <h3 className="collection-section-title">目标范围</h3>
              <StageField
                value={form.stages}
                onChange={(stages) => setForm((v) => ({ ...v, stages }))}
              />
              {user.role === "school" ? (
                <p>目标学校固定为本校：{user.organization}</p>
              ) : form.waveId ? (
                <SchoolPicker
                  key={form.waveId}
                  waveId={form.waveId}
                  value={form.schoolIds}
                  onChange={(schoolIds) =>
                    setForm((v) => ({ ...v, schoolIds }))
                  }
                />
              ) : (
                <p className="settings-note">先选择波次，再选择目标学校。</p>
              )}
              <h3 className="collection-section-title">填报要求</h3>
              <label>
                要求与说明
                <textarea aria-label="填报要求" required maxLength={4000} rows={4}
                  value={form.note} onChange={(e) => setForm((v) => ({ ...v, note: e.target.value }))} />
              </label>
              <p className="settings-note">
                保存为草稿，发布时确认目标名单；日期仅提醒，不限制补报。
              </p>
            </fieldset>
        ) : mode === "publish" ? (
          <>
            <p>发布后配置固定，生成学校子任务和班级填报记录。</p>
            <p>
              {row?.name} · {row?.wave}
            </p>
            {preview && (
              <>
                <p>
                  目标学校 {preview.schoolCount} 所 · 班级 {preview.classCount}{" "}
                  个 · 学生 {preview.studentCount} 人
                </p>
                <GridTable headers={["学校", "班级", "学生"]}>
                  {preview.schools.map((s) => (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>{s.classCount}</td>
                      <td>{s.studentCount}</td>
                    </tr>
                  ))}
                </GridTable>
                {preview.errors.map((s, i) => (
                  <p className="settings-error" key={i}>
                    {s}
                  </p>
                ))}
                {preview.warnings.map((s, i) => (
                  <p className="settings-note" key={i}>
                    {s}
                  </p>
                ))}
              </>
            )}
          </>
        ) : (
          <>
            <p>
              确认提前关闭“{row?.name}
              ”？关闭后停止填报、审核和汇总，保留真实进度。成绩导入仍由波次状态控制。
            </p>
            <label>
              关闭原因
              <textarea
                aria-label="关闭原因"
                maxLength={2000}
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          </>
        )}
      </div>
      <div className="modal-footer">
        <Button disabled={busy} onClick={onClose}>取消</Button>
        {mode === "create" || mode === "edit" ? (
          <Button primary type="submit" disabled={busy || !form.waveId || !form.stages.length || !form.schoolIds.length}>保存草稿</Button>
        ) : mode === "publish" ? (
          <>
            <Button primary={!preview} disabled={busy} onClick={() => void run("preview")}>
              {preview ? "重新预览名单" : "预览发布名单"}
            </Button>
            {preview && <Button primary disabled={busy || preview.errors.length > 0} onClick={() => void run("publish")}>确认发布任务</Button>}
          </>
        ) : <Button primary disabled={busy || !reason.trim()} onClick={() => void run("close")}>确认提前关闭</Button>}
      </div>
      </form>
    </Dialog>
  );
}

function CollectionRecords({
  row,
  user,
  onSuccess,
}: {
  row: CollectionRow;
  user: UserIdentity;
  onSuccess: () => void;
}) {
  const [page, setPage] = useState(1),
    [group, setGroup] = useState("school"),
    [progressPage, setProgressPage] = useState(1),
    [status, setStatus] = useState("");
  const [action, setAction] = useState<{
    name: string;
    record?: ClassRecord;
    taskId: string;
    version: number;
  } | null>(null);
  const classes = useRemote(
    () => collections.classes(row.id, page, status),
    `${row.id}:${page}:${status}`,
  );
  const progress = useRemote(
    () => collections.progress(row.id, group, progressPage),
    `${row.id}:${group}:${progressPage}`,
  );
  const school = user.role === "school",
    teacher = user.role === "teacher";
  return (
    <>
      {!teacher && (
        <Panel
          title={group === "school" ? "学校上报进度" : "按学段审核进度"}
          accent
          actions={
            <>
              <Button
                small
                onClick={() => {
                  setGroup("school");
                  setProgressPage(1);
                }}
              >
                按学校
              </Button>
              <Button
                small
                onClick={() => {
                  setGroup("stage");
                  setProgressPage(1);
                }}
              >
                按学段
              </Button>
            </>
          }
        >
          <RemoteState remote={progress}>
            <GridTable
              headers={[
                "学校／学段",
                "目标学生",
                "班级已提交",
                "审核通过",
                "审核完成率",
                "未配教师班级",
                "状态／汇总时间",
                "操作",
              ]}
            >
              {progress.data?.items.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{num(p.studentCount)}</td>
                  <td>
                    {p.submittedClasses}/{p.classCount}
                  </td>
                  <td>{p.approvedClasses}</td>
                  <td>{rate(p.completionRate)}</td>
                  <td>{p.unassignedClasses}</td>
                  <td>
                    {p.status || "—"}
                    <small>{time(p.submittedAt)}</small>
                  </td>
                  <td>
                    {school &&
                      p.taskId &&
                      p.version &&
                      p.status !== "已完成" &&
                      p.classCount > 0 &&
                      p.approvedClasses === p.classCount &&
                      row.status === "已发布" &&
                      (!row.waveId || row.waveStatus === "已发布") && (
                        <Button
                          small
                          primary
                          onClick={() =>
                            setAction({
                              name: "汇总提交",
                              taskId: p.taskId!,
                              version: p.version!,
                            })
                          }
                        >
                          学校汇总提交
                        </Button>
                      )}
                  </td>
                </tr>
              ))}
            </GridTable>
            {!progress.data?.items.length && (
              <p className="settings-empty">暂无目标学校进度</p>
            )}
            <Pager
              page={progressPage}
              total={progress.data?.total || 0}
              onChange={setProgressPage}
            />
          </RemoteState>
        </Panel>
      )}
      <Panel
        title={teacher ? "负责班级填报记录" : "班级提交与审核"}
        accent
        actions={
          <select
            aria-label="筛选班级提交状态"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">全部状态</option>
            {["待提交", "待审核", "已通过", "已退回"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        }
      >
        <RemoteState remote={classes}>
          <GridTable
            headers={[
              "学校／班级",
              "目标学生",
              "状态",
              "提交说明／时间",
              "审核意见／时间",
              "操作",
            ]}
          >
            {classes.data?.items.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.school}
                  <small>
                    {s.class} · {s.stage}
                  </small>
                </td>
                <td>{num(s.studentCount)}</td>
                <td>
                  <Badge>{s.status}</Badge>
                </td>
                <td className="collection-note">
                  {s.note || "—"}
                  <small>{time(s.submittedAt)}</small>
                </td>
                <td className="collection-note">
                  {s.reviewNote || "—"}
                  <small>{time(s.reviewedAt)}</small>
                </td>
                <td>
                  <div className="collection-actions">
                    {s.writable &&
                      teacher &&
                      ["待提交", "已退回"].includes(s.status) && (
                        <Button
                          small
                          primary
                          onClick={() =>
                            setAction({
                              name: "提交学校",
                              record: s,
                              taskId: s.taskId,
                              version: s.version,
                            })
                          }
                        >
                          提交说明
                        </Button>
                      )}
                    {s.writable && school && s.status === "待审核" && (
                      <>
                        <Button
                          small
                          primary
                          onClick={() =>
                            setAction({
                              name: "学校审核通过",
                              record: s,
                              taskId: s.taskId,
                              version: s.version,
                            })
                          }
                        >
                          审核通过
                        </Button>
                        <Button
                          small
                          onClick={() =>
                            setAction({
                              name: "退回填报",
                              record: s,
                              taskId: s.taskId,
                              version: s.version,
                            })
                          }
                        >
                          退回填报
                        </Button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </GridTable>
          {!classes.data?.items.length && (
            <p className="settings-empty">暂无符合条件的班级提交记录</p>
          )}
          <Pager
            page={page}
            total={classes.data?.total || 0}
            onChange={setPage}
          />
        </RemoteState>
      </Panel>
      {action && (
        <TransitionDialog
          action={action}
          onClose={() => setAction(null)}
          onSuccess={onSuccess}
        />
      )}
    </>
  );
}

function TransitionDialog({
  action,
  onClose,
  onSuccess,
}: {
  action: {
    name: string;
    record?: ClassRecord;
    taskId: string;
    version: number;
  };
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [note, setNote] = useState(
      action.name === "提交学校" ? action.record?.note || "" : "",
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <Dialog
      title={`${action.name}${action.record ? " · " + action.record.class : ""}`}
      busy={busy}
      onClose={onClose}
    >
      <form
        className="collection-dialog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            await live.transitionTask(action.taskId, {
              action: action.name,
              note,
              targetId: action.record?.id,
              expectedVersion: action.version,
            });
            onSuccess();
            onClose();
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="modal-body collection-transition-body">
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
        {action.name === "汇总提交" && (
          <p>确认本校全部班级已审核通过，汇总后不可撤回。</p>
        )}
        <label>
          处理说明
          <textarea
            aria-label="处理说明"
            required
            maxLength={4000}
            rows={5}
            disabled={busy}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        </div>
        <div className="modal-footer">
        <Button disabled={busy} onClick={onClose}>取消</Button>
        <Button primary type="submit" disabled={busy || !note.trim()}>
          确认{action.name}
        </Button>
        </div>
      </form>
    </Dialog>
  );
}

function EventLog({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const remote = useRemote(() => collections.events(id, page), `${id}:${page}`);
  return (
    <Panel title="已完成操作记录" accent>
      <RemoteState remote={remote}>
        {remote.data?.items.map((e) => (
          <div className="collection-event" key={e.id}>
            <b>{e.action}</b>
            <span>
              {e.actor} · {time(e.createdAt)}
            </span>
            {typeof e.changes.note === "string" && <p>{e.changes.note}</p>}
            {typeof e.changes.reason === "string" && <p>{e.changes.reason}</p>}
          </div>
        ))}
        {!remote.data?.items.length && (
          <p className="settings-empty">
            暂无可追溯操作记录；历史任务不补造日志。
          </p>
        )}
        <Pager page={page} total={remote.data?.total || 0} onChange={setPage} />
      </RemoteState>
    </Panel>
  );
}

function ImportQuality({ waveId }: { waveId: string }) {
  const [page, setPage] = useState(1),
    [batch, setBatch] = useState(""),
    [issuePage, setIssuePage] = useState(1);
  const remote = useRemote(
    () => collections.batches(waveId, page),
    `${waveId}:${page}`,
  );
  const issues = useRemote(
    () =>
      batch ? collections.issues(batch, issuePage) : Promise.resolve(null),
    `${batch}:${issuePage}`,
  );
  return (
    <Panel title="波次成绩导入校验概览" accent>
      <p className="settings-note">
        本卡按关联波次展示，不局限于所选任务学校；历史校验缺失不追溯。
      </p>
      <RemoteState remote={remote}>
        <div className="collection-quality-counts">
          <p>
            预览批次 <b>{remote.data?.summary.batchCount || 0}</b>
          </p>
          <p>
            已提交批次 <b>{remote.data?.summary.committedBatches || 0}</b>
          </p>
          <p>
            校验问题 <b>{remote.data?.summary.errorCount || 0}</b>
          </p>
          <p>
            历史不可追溯 <b>{remote.data?.summary.untraceableBatches || 0}</b>
          </p>
        </div>
        {remote.data?.items.map((b) => (
          <div className="collection-event" key={b.id}>
            <b>
              {b.status} · {b.rowCount} 行
            </b>
            <span>
              {b.actor} · {time(b.createdAt)}
            </span>
            <p>
              {b.traceable ? `${b.errorCount} 项校验问题` : "历史校验不可追溯"}
              {b.traceable && b.errorCount !== 0 && (
                <button
                  className="text-link"
                  onClick={() => {
                    setBatch(b.id);
                    setIssuePage(1);
                  }}
                >
                  查看问题
                </button>
              )}
            </p>
          </div>
        ))}
        {!remote.data?.items.length && (
          <p className="settings-empty">暂无该波次导入批次</p>
        )}
        <Pager page={page} total={remote.data?.total || 0} onChange={setPage} />
      </RemoteState>
      {batch && (
        <Dialog title="导入校验问题" onClose={() => setBatch("")}>
          <div className="modal-body collection-issues">
            <RemoteState remote={issues}>
              <GridTable headers={["行号", "字段", "错误原因"]}>
                {issues.data?.items.map((i, n) => (
                  <tr key={n}>
                    <td>{i.row}</td>
                    <td>{i.column}</td>
                    <td>{i.message}</td>
                  </tr>
                ))}
              </GridTable>
              <Pager
                page={issuePage}
                total={issues.data?.total || 0}
                onChange={setIssuePage}
              />
            </RemoteState>
          </div>
          <div className="modal-footer"><Button onClick={() => setBatch("")}>关闭</Button></div>
        </Dialog>
      )}
    </Panel>
  );
}
