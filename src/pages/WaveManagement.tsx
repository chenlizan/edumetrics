import { Fragment, useEffect, useId, useState } from "react";
import { Badge, Button, Icon, Metrics, Panel } from "../components/ui";
import type { UserIdentity } from "../services/auth";
import { live } from "../services/live";
import type { LiveRow, TaskRow } from "../services/live";
import { indicators } from "../services/indicators";
import { Picker } from "./IndicatorWidgets";
import { waves } from "../services/waves";
import type {
  WaveConfig,
  WaveRow,
  WavePreview,
  WaveEvent,
} from "../services/waves";
import { Dialog, GridTable, Pager, RemoteState, useRemote } from "./Settings";
import "../waves.css";
import "../management-dialogs.css";
import AssessmentTabs from "../components/AssessmentTabs";
import { indicatorResultsHref } from "../roles/config";

const kinds = ["常规监测", "学业监测", "专项监测"];
const scheduleColors: Record<string, string> = {
  常规监测: "blue",
  学业监测: "green",
  专项监测: "orange",
};
const stages = ["小学", "初中", "高中"];
const labels: Record<string, string> = {
  create: "创建草稿",
  copy: "复制草稿",
  edit: "编辑草稿",
  publish: "发布波次",
  configure: "补齐历史配置",
  close: "关闭波次",
};
const changeLabels: Record<string, string> = {
  name: "名称",
  code: "编码",
  kind: "类型",
  startsAt: "开始日期",
  endsAt: "结束日期",
  stages: "目标学段",
  schoolIds: "目标学校",
  note: "说明",
  status: "状态",
  closeReason: "关闭原因",
  assessmentMode: "测评口径",
  indicatorVersionId: "指标版本",
};
const rate = (n: number | null) => (n === null ? "—" : `${n}%`);
const academicYear = () =>
  new Date().getFullYear() - (new Date().getMonth() < 8 ? 1 : 0);
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "请求失败，请重试";
type Mode =
  | "create"
  | "edit"
  | "copy"
  | "configure"
  | "publish"
  | "close"
  | "detail";
type Modal = { mode: Mode; row?: WaveRow };

export default function WaveManagement({ user }: { user: UserIdentity }) {
  const bureau = user.role === "bureau";
  const [draft, setDraft] = useState({
    q: "",
    academicYear: "",
    kind: "",
    status: "",
    stage: "",
  });
  const [query, setQuery] = useState(draft),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState(""),
    [modal, setModal] = useState<Modal | null>(null),
    [toast, setToast] = useState(""),
    [scheduleYear, setScheduleYear] = useState(academicYear());
  const remote = useRemote(
    () => waves.list({ ...query, page, size: 20 }),
    JSON.stringify({ query, page, revision }),
  );
  const stats = useRemote(
    () => waves.summary(query),
    JSON.stringify({ query, revision }),
  );
  const schedule = useRemote(
    () => waves.schedule(scheduleYear),
    `${scheduleYear}:${revision}`,
  );
  const current =
    remote.data?.items.find((r) => r.id === selected) || remote.data?.items[0];
  useEffect(() => {
    setSelected("");
  }, [query, page]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(id);
  }, [toast]);
  const done = (row: WaveRow) => {
    setModal(null);
    setRevision((v) => v + 1);
    setSelected(row.id);
    setToast("操作已完成，数据已刷新");
  };
  const count = (n: number | undefined) => (n === undefined ? "—" : String(n));
  return (
    <div className="wave-management">
      {!bureau && <AssessmentTabs role={user.role} parent="waves" />}
      <div className="page-title">
        <div className="title-main">
          <Icon name="ChartNoAxesColumn" size={36} />
          <div>
            <h1>波次管理</h1>
            <p>
              {bureau
                ? "管理监测波次的创建、发布与关闭，跟踪真实测评进度"
                : "查看本校参与的监测波次与真实测评进度"}
            </p>
          </div>
        </div>
        <div className="wave-title-actions">
          {bureau && <AssessmentTabs role={user.role} parent="waves" />}
          <Button icon="RefreshCw" onClick={() => setRevision((v) => v + 1)}>
            刷新数据
          </Button>
        </div>
      </div>
      <form
        className="wave-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery({ ...draft });
          setPage(1);
        }}
      >
        <label>
          学年
          <select
            aria-label="筛选学年"
            value={draft.academicYear}
            onChange={(e) =>
              setDraft((v) => ({ ...v, academicYear: e.target.value }))
            }
          >
            <option value="">全部学年</option>
            {[
              ...new Set([
                academicYear(),
                ...(stats.data?.academicYears || []),
              ]),
            ]
              .sort((a, b) => b - a)
              .map((y) => (
                <option key={y} value={y}>
                  {y}–{y + 1}学年
                </option>
              ))}
          </select>
        </label>
        <label>
          波次类型
          <select
            aria-label="筛选类型"
            value={draft.kind}
            onChange={(e) => setDraft((v) => ({ ...v, kind: e.target.value }))}
          >
            <option value="">全部类型</option>
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          状态
          <select
            aria-label="筛选状态"
            value={draft.status}
            onChange={(e) =>
              setDraft((v) => ({ ...v, status: e.target.value }))
            }
          >
            <option value="">全部状态</option>
            {(bureau ? ["草稿", "已发布", "已关闭"] : ["已发布", "已关闭"]).map(
              (k) => (
                <option key={k}>{k}</option>
              ),
            )}
          </select>
        </label>
        <label>
          适用学段
          <select
            aria-label="筛选学段"
            value={draft.stage}
            onChange={(e) => setDraft((v) => ({ ...v, stage: e.target.value }))}
          >
            <option value="">全部学段</option>
            {stages.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <input
          aria-label="搜索波次"
          placeholder="搜索波次名称、编码…"
          value={draft.q}
          onChange={(e) => setDraft((v) => ({ ...v, q: e.target.value }))}
        />
        <Button primary type="submit">
          查询
        </Button>
        <Button
          onClick={() => {
            const empty = {
              q: "",
              academicYear: "",
              kind: "",
              status: "",
              stage: "",
            };
            setDraft(empty);
            setQuery(empty);
            setPage(1);
          }}
        >
          重置
        </Button>
      </form>
      <RemoteState remote={stats}>
        <Metrics
          items={[
            {
              label: "波次总数",
              value: count(stats.data?.total),
              unit: "个",
              icon: "ClipboardList",
              color: "blue",
              foot: "当前筛选范围",
            },
            {
              label: "草稿波次",
              value: count(stats.data?.draft),
              unit: "个",
              icon: "NotebookPen",
              color: "orange",
              foot: "等待配置与发布",
            },
            {
              label: "已发布波次",
              value: count(stats.data?.published),
              unit: "个",
              icon: "CirclePlay",
              color: "green",
              foot: "可关联任务与测评",
            },
            {
              label: "已关闭波次",
              value: count(stats.data?.closed),
              unit: "个",
              icon: "CircleCheck",
              color: "purple",
              foot: "历史数据只读",
            },
            {
              label: "测评完成率",
              value: rate(stats.data?.completionRate ?? null),
              unit: "",
              icon: "PieChart",
              color: "red",
              foot: "按已固定目标学生加权",
            },
          ]}
        />
      </RemoteState>
      <Panel
        title="波次列表"
        className="wave-list"
        actions={
          bureau ? (
            <Button
              primary
              icon="Plus"
              onClick={() => setModal({ mode: "create" })}
            >
              新建波次
            </Button>
          ) : undefined
        }
      >
        <RemoteState remote={remote}>
          {remote.data?.items.length ? (
            <GridTable
              headers={[
                "序号",
                "波次名称 / 编码",
                "类型",
                "时间范围",
                "目标学段",
                "学校覆盖率",
                "状态",
                "版本",
                "负责人",
                "操作",
              ]}
            >
              {remote.data.items.map((row, i) => (
                <tr
                  key={row.id}
                  className={current?.id === row.id ? "wave-selected" : ""}
                >
                  <td>{(page - 1) * 20 + i + 1}</td>
                  <td>
                    <button
                      className="wave-name"
                      title={row.name}
                      onClick={() => setSelected(row.id)}
                    >
                      {row.name}
                    </button>
                    <div className="wave-meta">
                      <small className="wave-code" title={row.code}>{row.code}</small>
                      {row.legacy && (
                        <small className="wave-legacy">历史配置待补齐</small>
                      )}
                    </div>
                  </td>
                  <td>{row.kind}</td>
                  <td className="wave-dates">
                    {row.startsAt}
                    <span> ～ {row.endsAt || "待补齐"}</span>
                  </td>
                  <td title={row.stages.join(" · ")}><span className="wave-cell-text">{row.stages.join(" · ") || "—"}</span></td>
                  <td>
                    <RateBar value={row.coverageRate} />
                  </td>
                  <td>
                    <Badge>{row.status}</Badge>
                  </td>
                  <td>v{row.version}</td>
                  <td title={row.owner}><span className="wave-cell-text">{row.owner}</span></td>
                  <td>
                    <div className="wave-actions">
                      <button onClick={() => setModal({ mode: "detail", row })}>
                        查看
                      </button>
                      {bureau && (
                        <>
                          <button
                            onClick={() => setModal({ mode: "copy", row })}
                          >
                            复制
                          </button>
                          {row.status === "草稿" && (
                            <>
                              <button
                                onClick={() => setModal({ mode: "edit", row })}
                              >
                                编辑
                              </button>
                              <button
                                onClick={() =>
                                  setModal({ mode: "publish", row })
                                }
                              >
                                发布
                              </button>
                            </>
                          )}
                          {row.legacy ? (
                            <button
                              onClick={() =>
                                setModal({ mode: "configure", row })
                              }
                            >
                              补齐配置
                            </button>
                          ) : row.status === "已发布" ? (
                            <button
                              onClick={() => setModal({ mode: "close", row })}
                            >
                              关闭
                            </button>
                          ) : null}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </GridTable>
          ) : (
            <p className="settings-empty">暂无匹配波次</p>
          )}
          {remote.data && (
            <Pager page={page} total={remote.data.total} onChange={setPage} />
          )}
        </RemoteState>
      </Panel>
      <div className="wave-bottom">
        <Panel
          title="波次日程安排"
          className="wave-schedule-panel"
          actions={
            <select
              aria-label="日程学年"
              value={scheduleYear}
              onChange={(e) => setScheduleYear(Number(e.target.value))}
            >
              {[
                ...new Set([
                  scheduleYear,
                  academicYear(),
                  ...(stats.data?.academicYears || []),
                ]),
              ]
                .sort((a, b) => b - a)
                .map((y) => (
                  <option value={y} key={y}>
                    {y}–{y + 1}学年
                  </option>
                ))}
            </select>
          }
        >
          <RemoteState remote={schedule}>
            <Schedule
              rows={schedule.data || []}
              year={scheduleYear}
              onSelect={(r) => setModal({ mode: "detail", row: r })}
            />
          </RemoteState>
        </Panel>
        <Panel
          title={bureau ? "波次执行进度" : "本校测评进度"}
          className="wave-progress-panel"
          actions={
            <span className="wave-scope-label">
              {bureau ? "按目标学校" : "本校"}
            </span>
          }
        >
          {current ? (
            <SchoolProgress
              key={current.id}
              row={current}
              revision={revision}
            />
          ) : (
            <p className="settings-empty">请选择波次</p>
          )}
        </Panel>
        <VersionPanel
          key={current?.id || "empty"}
          row={current}
          revision={revision}
        />
      </div>
      {modal &&
        (modal.mode === "create" ? (
          <WaveForm
            mode="create"
            user={user}
            onClose={() => setModal(null)}
            onSuccess={done}
          />
        ) : (
          <LoadedModal
            key={`${modal.row!.id}:${modal.mode}`}
            modal={modal}
            user={user}
            onClose={() => setModal(null)}
            onSuccess={done}
          />
        ))}
      {toast && (
        <div className="toast" role="status">
          <Icon name="CircleCheck" />
          {toast}
        </div>
      )}
    </div>
  );
}
function RateBar({ value }: { value: number | null }) {
  return (
    <div className="wave-rate">
      <span>
        <i style={{ width: `${value ?? 0}%` }} />
      </span>
      <b>{rate(value)}</b>
    </div>
  );
}
function Schedule({
  rows,
  year,
  onSelect,
}: {
  rows: WaveRow[];
  year: number;
  onSelect: (r: WaveRow) => void;
}) {
  // Date-only calendar geometry: each month occupies exactly one grid column.
  const position = (date: string, inclusiveEnd = false) => {
    const [y, m, d] = date.split("-").map(Number);
    const month = (y - year) * 12 + m - 9;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Math.max(
      0,
      Math.min(
        100,
        ((month + (d - 1 + Number(inclusiveEnd)) / days) / 12) * 100,
      ),
    );
  };
  return rows.length ? (
    <>
      <div className="wave-chart-key" aria-label="波次类型图例">
        {kinds.map((kind) => (
          <span key={kind}>
            <i className={scheduleColors[kind]} />
            {kind}
          </span>
        ))}
      </div>
      <div
        className="wave-schedule"
        tabIndex={0}
        aria-label="波次日程，按学年月份排列"
      >
        <div className="wave-calendar-heading">
          <div className="wave-terms">
            <span>波次 / 日期</span>
            <div>
              <b>秋季学期（9月–1月）</b>
              <b>春季学期（2月–8月）</b>
            </div>
          </div>
          <div className="wave-months">
            <span>
              {year}–{year + 1}学年
            </span>
            <div>
              {Array.from({ length: 12 }, (_, i) => (
                <b key={i}>{((i + 8) % 12) + 1}月</b>
              ))}
            </div>
          </div>
        </div>
        {rows.map((r) => {
          const left = position(r.startsAt),
            right = r.endsAt ? position(r.endsAt, true) : left;
          const dates = `${r.startsAt} ～ ${r.endsAt || "结束日期待补齐"}`;
          return (
            <button
              key={r.id}
              onClick={() => onSelect(r)}
              className="wave-schedule-row"
              title={`${r.name} · ${r.kind} · ${dates}`}
              aria-label={`${r.name}，${r.kind}，${dates}，查看波次详情`}
            >
              <span>
                <b>{r.name}</b>
                <small>{dates}</small>
              </span>
              <div aria-hidden="true">
                <i
                  className={`${scheduleColors[r.kind] || "neutral"}${r.endsAt ? "" : " wave-date-unknown"}`}
                  style={{
                    left: `${left}%`,
                    width: `${Math.max(0, right - left)}%`,
                  }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </>
  ) : (
    <p className="settings-empty">该学年暂无波次日程</p>
  );
}
function SchoolProgress({ row, revision }: { row: WaveRow; revision: number }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [row.id]);
  const remote = useRemote(
    () => waves.schools(row.id, page),
    `${row.id}:${page}:${revision}`,
  );
  return (
    <>
      <p className="wave-card-context" title={row.name}>{row.name}</p>
      <div className="wave-chart-key" aria-label="测评进度图例">
        <span>
          <i className="blue" />
          已完成
        </span>
        <span>
          <i className="neutral" />
          未完成
        </span>
      </div>
      {row.legacy ? (
        <p className="settings-empty">历史配置待补齐，暂无固定目标名单</p>
      ) : row.status === "草稿" ? (
        <p className="settings-empty">发布后固定名单并计算真实进度</p>
      ) : (
        <RemoteState remote={remote}>
          <p className="wave-totals">
            {row.completedStudents} / {row.targetStudents} 名目标学生 · 完成率{" "}
            {rate(row.completionRate)}
          </p>
          <div
            className="wave-school-list"
            tabIndex={0}
            aria-label="目标学校测评进度列表"
          >
            {remote.data?.items.map((s) => (
              <div key={s.id} className="wave-school-progress">
                <span>
                  <span className="wave-school-name" title={s.name}>{s.name}</span>
                  <small>
                    {s.completedStudents} / {s.targetStudents} 人
                  </small>
                </span>
                <RateBar value={s.completionRate} />
              </div>
            ))}
            {!remote.data?.items.length && (
              <p className="settings-empty">暂无目标学校进度</p>
            )}
          </div>
          {remote.data && (
            <Pager page={page} total={remote.data.total} onChange={setPage} />
          )}
        </RemoteState>
      )}
    </>
  );
}
function VersionPanel({ row, revision }: { row?: WaveRow; revision: number }) {
  const [showAll, setShowAll] = useState(false);
  return (
    <Panel
      title="版本信息与变更日志"
      className="wave-version-panel"
      actions={
        <Button small disabled={!row} onClick={() => setShowAll(true)}>
          查看全部
          <Icon name="ChevronRight" size={13} />
        </Button>
      }
    >
      {row ? (
        <>
          <div className="wave-version-cards">
            <div>
              <Icon name="Box" size={21} />
              <span>
                波次版本<b>v{row.version}</b>
                <small>{row.status}</small>
              </span>
            </div>
            <div>
              <Icon name="Scale" size={21} />
              <span>
                测评口径
                <b>
                  {row.assessmentMode === "indicators"
                    ? "指标版本"
                    : "固定成绩"}
                </b>
                <small>
                  {row.assessmentMode === "indicators"
                    ? "动态计分"
                    : "原固定成绩"}
                </small>
              </span>
            </div>
            <div>
              <Icon name="Layers" size={21} />
              <span>
                指标版本
                <b title={row.indicatorVersionName || undefined}>
                  {row.assessmentMode === "indicators"
                    ? row.indicatorVersionName || "未绑定"
                    : "不适用"}
                </b>
                <small>
                  {row.assessmentMode === "indicators"
                    ? "波次绑定版本"
                    : "未使用指标版本"}
                </small>
              </span>
            </div>
          </div>
          <p className="wave-card-context" title={row.name}>{row.name}</p>
          <h3 className="wave-log-heading">最近变更日志</h3>
          <EventList
            key={`${row.id}:recent`}
            row={row}
            revision={revision}
            recent
          />
          {showAll && (
            <Dialog title="波次变更日志" onClose={() => setShowAll(false)}>
              <div className="modal-body wave-log-dialog">
                <p className="wave-card-context">
                  {row.name} · v{row.version}
                </p>
                <EventList
                  key={`${row.id}:all`}
                  row={row}
                  revision={revision}
                />
              </div>
              <div className="modal-footer">
                <Button onClick={() => setShowAll(false)}>关闭</Button>
              </div>
            </Dialog>
          )}
        </>
      ) : (
        <p className="settings-empty">请选择波次</p>
      )}
    </Panel>
  );
}
function EventList({
  row,
  revision,
  recent = false,
}: {
  row: WaveRow;
  revision: number;
  recent?: boolean;
}) {
  const [page, setPage] = useState(1),
    [expanded, setExpanded] = useState("");
  useEffect(() => {
    setPage(1);
    setExpanded("");
  }, [row.id]);
  const remote = useRemote(
    () => waves.events(row.id, page),
    `${row.id}:${page}:${revision}`,
  );
  const regionId = useId();
  return (
    <>
      <RemoteState remote={remote}>
        {remote.data?.items.length ? (
          <div
            className="wave-events"
            tabIndex={0}
            aria-label="波次变更日志表格"
          >
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>版本</th>
                  <th>变更内容</th>
                  <th>操作人</th>
                </tr>
              </thead>
              <tbody>
                {(recent
                  ? remote.data.items.slice(0, 5)
                  : remote.data.items
                ).map((e) => {
                  const timestamp = new Date(
                    /(?:Z|[+-]\d{2}:\d{2})$/.test(e.createdAt)
                      ? e.createdAt
                      : `${e.createdAt}Z`,
                  );
                  const time = timestamp.toLocaleString("zh-CN", {
                    hour12: false,
                  });
                  const date = timestamp.toLocaleDateString("sv-SE");
                  return (
                    <Fragment key={e.id}>
                      <tr>
                        <td>
                          <time dateTime={timestamp.toISOString()} title={time}>
                            {date}
                          </time>
                        </td>
                        <td>v{e.version}</td>
                        <td>
                          <button
                            onClick={() =>
                              setExpanded(expanded === e.id ? "" : e.id)
                            }
                            aria-expanded={expanded === e.id}
                            aria-controls={`${regionId}-${e.id}`}
                            aria-label={`${labels[e.action] || e.action}，v${e.version}，${expanded === e.id ? "收起" : "展开"}变更明细`}
                          >
                            <span>{labels[e.action] || e.action}</span>
                            <Icon name="ChevronDown" size={14} />
                          </button>
                        </td>
                        <td>{e.actor}</td>
                      </tr>
                      <tr id={`${regionId}-${e.id}`} hidden={expanded !== e.id}>
                        <td colSpan={4}>
                          {expanded === e.id && <EventChanges event={e} />}
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="settings-empty">暂无已记录变更</p>
        )}
        {!recent && remote.data && (
          <Pager page={page} total={remote.data.total} onChange={setPage} />
        )}
      </RemoteState>
    </>
  );
}
function EventChanges({ event }: { event: WaveEvent }) {
  const text = (value: unknown) =>
    Array.isArray(value) ? value.join("、") : String(value ?? "—");
  return (
    <dl className="wave-event-changes">
      {Object.entries(event.changes.after)
        .filter(
          ([k, v]) =>
            JSON.stringify(v) !== JSON.stringify(event.changes.before?.[k]),
        )
        .map(([k, v]) => (
          <div key={k}>
            <dt>{changeLabels[k] || k}</dt>
            <dd>
              {event.changes.before
                ? `${text(event.changes.before[k])} → `
                : ""}
              {k === "schoolIds"
                ? `${Array.isArray(v) ? v.length : 0} 所学校`
                : text(v)}
            </dd>
          </div>
        ))}
    </dl>
  );
}
function LoadedModal({
  modal,
  user,
  onClose,
  onSuccess,
}: {
  modal: Modal;
  user: UserIdentity;
  onClose: () => void;
  onSuccess: (r: WaveRow) => void;
}) {
  const remote = useRemote(() => waves.detail(modal.row!.id), modal.row!.id);
  if (!remote.data)
    return (
      <Dialog title="波次详情" onClose={onClose}>
        <div className="modal-body">
          <RemoteState remote={remote}>{null}</RemoteState>
        </div>
      </Dialog>
    );
  const row = remote.data;
  if (modal.mode === "detail")
    return <WaveDetail row={row} onClose={onClose} />;
  if (modal.mode === "publish" || modal.mode === "close")
    return (
      <WaveAction
        mode={modal.mode}
        row={row}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );
  return (
    <WaveForm
      mode={modal.mode as "edit" | "copy" | "configure"}
      row={row}
      user={user}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}
function WaveDetail({ row, onClose }: { row: WaveRow; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const tasks = useRemote(
    () => live.list<TaskRow>("tasks", { waveId: row.id, page, size: 20 }),
    `${row.id}:${page}`,
  );
  return (
    <Dialog title="波次详情" onClose={onClose}>
      <div className="modal-body wave-detail-body">
        <dl className="settings-detail">
          <dt>波次名称</dt>
          <dd>{row.name}</dd>
          <dt>编码 / 版本</dt>
          <dd>
            {row.code} · v{row.version}
          </dd>
          <dt>类型 / 状态</dt>
          <dd>
            {row.kind} · {row.status}
          </dd>
          <dt>时间范围</dt>
          <dd>
            {row.startsAt} ～ {row.endsAt || "待补齐"}
          </dd>
          <dt>目标学段</dt>
          <dd>{row.stages.join("、") || "待补齐"}</dd>
          <dt>目标学校</dt>
          <dd>
            {row.schools?.map((s) => s.name).join("、") || "历史配置待补齐"}
          </dd>
          <dt>测评进度</dt>
          <dd>
            {row.legacy
              ? "历史配置待补齐"
              : `${row.completedStudents} / ${row.targetStudents} 人 · ${rate(row.completionRate)}`}
          </dd>
          <dt>测评口径</dt>
          <dd>
            {row.assessmentMode === "indicators"
              ? `指标版本 · ${row.indicatorVersionName}`
              : "原固定成绩"}
            {row.assessmentMode === "indicators" && row.status !== "草稿" && (
              <p>
                <a
                  href={indicatorResultsHref(
                    location.hash
                      .slice(1)
                      .split("/")[0] as UserIdentity["role"],
                    { waveId: row.id },
                  )}
                >
                  查看指标测评结果／导入
                </a>
              </p>
            )}
          </dd>
          <dt>负责人</dt>
          <dd>{row.owner}</dd>
          <dt>说明</dt>
          <dd>{row.note || "—"}</dd>
          {row.closeReason && (
            <>
              <dt>关闭原因</dt>
              <dd>{row.closeReason}</dd>
            </>
          )}
        </dl>
        <h3>关联任务</h3>
        <RemoteState remote={tasks}>
          {tasks.data?.items.length ? (
            <ul className="wave-task-list">
              {tasks.data.items.map((t) => (
                <li key={t.id}>
                  {t.name}
                  <Badge>{t.status}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="settings-empty">
              暂无关联任务，发布波次不会自动生成任务
            </p>
          )}
          {tasks.data && (
            <Pager page={page} total={tasks.data.total} onChange={setPage} />
          )}
        </RemoteState>
      </div>
      <div className="modal-footer">
        <Button onClick={onClose}>关闭</Button>
      </div>
    </Dialog>
  );
}
function WaveAction({
  mode,
  row,
  onClose,
  onSuccess,
}: {
  mode: "publish" | "close";
  row: WaveRow;
  onClose: () => void;
  onSuccess: (r: WaveRow) => void;
}) {
  const [preview, setPreview] = useState<WavePreview | null>(null),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "close") onSuccess(await waves.close(row, reason));
      else if (!preview) setPreview(await waves.preview(row));
      else onSuccess(await waves.publish(row, preview.token));
    } catch (e) {
      setError(errorText(e));
      if (mode === "publish") setPreview(null);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={mode === "publish" ? "发布波次" : "确认关闭波次"}
      busy={busy}
      onClose={onClose}
    >
      <div className="modal-body wave-action-body">
        <h3>{row.name}</h3>
        {mode === "close" ? (
          <>
            <p className="settings-note">
              当前完成率 {rate(row.completionRate)}
              。关闭后不能继续写入该波次任务或测评，且本轮不支持重新开放。
            </p>
            <label className="wave-field">
              关闭原因
              <textarea
                aria-label="关闭原因"
                value={reason}
                maxLength={2000}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          </>
        ) : preview ? (
          <PreviewInfo preview={preview} />
        ) : (
          <p className="settings-note">
            发布前先预览目标名单；确认发布后配置及目标名单固定，采集任务需单独创建。
          </p>
        )}
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="modal-footer">
        <Button disabled={busy} onClick={onClose}>
          取消
        </Button>
        <Button
          primary
          disabled={busy || (mode === "close" && !reason.trim())}
          onClick={run}
        >
          {busy
            ? "正在提交…"
            : mode === "close"
              ? "确认关闭"
              : preview
                ? "确认发布"
                : "预览目标名单"}
        </Button>
      </div>
    </Dialog>
  );
}
function PreviewInfo({ preview }: { preview: WavePreview }) {
  return (
    <div className="wave-preview">
      <p>
        <b>
          {preview.targetSchools} 所学校 · {preview.targetStudents} 名目标学生
        </b>
      </p>
      <p>
        测评口径：
        {preview.assessmentMode === "indicators"
          ? `指标版本 · ${preview.indicatorVersionName}`
          : "原固定成绩"}
      </p>
      {preview.excludedMissingStage > 0 && (
        <p className="wave-legacy">
          {preview.excludedMissingStage}{" "}
          名学生未录入班级学段，未按学段纳入新目标；历史关联学生会保留。
        </p>
      )}
      <ul>
        {preview.schools.map((s) => (
          <li key={s.id}>
            {s.name}
            <b>{s.students} 人</b>
          </li>
        ))}
      </ul>
      <p className="settings-note">
        确认后固定名单。若名单发生变化，须重新预览。
      </p>
    </div>
  );
}
function WaveForm({
  mode,
  row,
  user,
  onClose,
  onSuccess,
}: {
  mode: "create" | "edit" | "copy" | "configure";
  row?: WaveRow;
  user: UserIdentity;
  onClose: () => void;
  onSuccess: (r: WaveRow) => void;
}) {
  const [cfg, setCfg] = useState<WaveConfig>(() => ({
    code: mode === "copy" ? "" : row?.code || "",
    name: mode === "copy" ? `${row?.name}（副本）` : row?.name || "",
    kind: row?.kind || kinds[0],
    startsAt: row?.startsAt || "",
    endsAt: row?.endsAt || "",
    stages: row?.stages.length ? row.stages : [],
    schoolIds: row?.schoolIds || [],
    note: row?.note || "",
    assessmentMode:
      row?.assessmentMode || (mode === "configure" ? "fixed" : "indicators"),
    indicatorVersionId: row?.indicatorVersionId || null,
  }));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState<WavePreview | null>(null);
  const change = <K extends keyof WaveConfig>(key: K, value: WaveConfig[K]) => {
    setCfg((v) => ({ ...v, [key]: value }));
    setPreview(null);
  };
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "configure") {
        if (!preview) setPreview(await waves.preview(row!, cfg));
        else onSuccess(await waves.publish(row!, preview.token, cfg));
      } else
        onSuccess(
          await (mode === "create"
            ? waves.create(cfg)
            : mode === "copy"
              ? waves.copy(row!, cfg)
              : waves.edit(row!, cfg)),
        );
    } catch (e) {
      setError(errorText(e));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={
        {
          create: "新建波次",
          edit: "编辑草稿",
          copy: "复制为新草稿",
          configure: "补齐历史波次配置",
        }[mode]
      }
      busy={busy}
      onClose={onClose}
    >
      <form
        className="wave-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="modal-body">
          <fieldset disabled={busy} className="wave-form-fields">
            <h3 className="wave-section-title">基本信息</h3>
            <div className="wave-form-grid">
              <label>
                波次编码
                <input
                  aria-label="波次编码"
                  required
                  maxLength={50}
                  disabled={mode === "configure"}
                  value={cfg.code}
                  onChange={(e) => change("code", e.target.value)}
                />
              </label>
              <label>
                波次名称
                <input
                  aria-label="波次名称"
                  required
                  maxLength={120}
                  value={cfg.name}
                  onChange={(e) => change("name", e.target.value)}
                />
              </label>
              <label>
                类型
                <select
                  aria-label="波次类型"
                  value={cfg.kind}
                  onChange={(e) => change("kind", e.target.value)}
                >
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
            </div>
            <h3 className="wave-section-title">监测时间</h3>
            <div className="wave-form-grid">
              <label>
                开始日期
                <input
                  aria-label="开始日期"
                  required
                  type="date"
                  value={cfg.startsAt}
                  onChange={(e) => change("startsAt", e.target.value)}
                />
              </label>
              <label>
                结束日期
                <input
                  aria-label="结束日期"
                  required
                  type="date"
                  min={cfg.startsAt}
                  value={cfg.endsAt}
                  onChange={(e) => change("endsAt", e.target.value)}
                />
              </label>
            </div>
            <h3 className="wave-section-title">测评口径与目标范围</h3>
            <div className="wave-form-grid">
              <label>
                测评口径
                <select
                  aria-label="测评口径"
                  disabled={mode === "configure"}
                  value={cfg.assessmentMode}
                  onChange={(e) => {
                    change(
                      "assessmentMode",
                      e.target.value as "fixed" | "indicators",
                    );
                    change("indicatorVersionId", null);
                  }}
                >
                  <option value="indicators">指标版本（动态计分）</option>
                  <option value="fixed">原固定成绩</option>
                </select>
              </label>
              {cfg.assessmentMode === "indicators" && (
                <Picker
                  label="指标版本"
                  name={row?.indicatorVersionName || ""}
                  value={cfg.indicatorVersionId}
                  queryKey="wave-indicator-version"
                  fetcher={(q, p) =>
                    indicators.versions({ q, page: p, size: 20 })
                  }
                  onChange={(id) => change("indicatorVersionId", id)}
                />
              )}
            </div>
            <div className="wave-stages">
              <span>目标学段</span>
              {stages.map((s) => (
                <label key={s}>
                  <input
                    type="checkbox"
                    checked={cfg.stages.includes(s)}
                    onChange={(e) =>
                      change(
                        "stages",
                        e.target.checked
                          ? [...cfg.stages, s]
                          : cfg.stages.filter((v) => v !== s),
                      )
                    }
                  />
                  {s}
                </label>
              ))}
            </div>
            <SchoolPicker
              selected={cfg.schoolIds}
              initial={row?.schools || []}
              onChange={(ids) => change("schoolIds", ids)}
              regionId={user.regionId}
            />
            <h3 className="wave-section-title">补充说明</h3>
            <label className="wave-field">
              说明
              <textarea
                aria-label="波次说明"
                maxLength={4000}
                value={cfg.note}
                onChange={(e) => change("note", e.target.value)}
              />
            </label>
          </fieldset>
          {mode === "configure" && (
            <p className="settings-note">
              历史编码固定；补齐时保留已有任务与测评涉及的学生，原成绩不会修改。
            </p>
          )}
          {preview && <PreviewInfo preview={preview} />}
          <p className="settings-note">
            {mode === "configure"
              ? "确认后进入完整管理。"
              : "保存为草稿；发布后配置和名单固定。"}
          </p>
          {error && (
            <p className="settings-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="modal-footer">
          <Button disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button
            primary
            type="submit"
            disabled={busy || !cfg.stages.length || !cfg.schoolIds.length}
          >
            {busy
              ? "正在提交…"
              : mode === "configure"
                ? preview
                  ? "确认补齐"
                  : "预览目标名单"
                : "保存草稿"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function SchoolPicker({
  selected,
  initial,
  onChange,
  regionId,
}: {
  selected: string[];
  initial: { id: string; name: string }[];
  onChange: (ids: string[]) => void;
  regionId: string;
}) {
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [names, setNames] = useState<Record<string, string>>(() =>
      Object.fromEntries(initial.map((s) => [s.id, s.name])),
    );
  const remote = useRemote(
    () => live.list<LiveRow>("schools", { q, page, size: 20, regionId }),
    `${regionId}:${q}:${page}`,
  );
  useEffect(() => {
    if (remote.data)
      setNames((v) => ({
        ...v,
        ...Object.fromEntries(remote.data!.items.map((s) => [s.id, s.name])),
      }));
  }, [remote.data]);
  return (
    <div className="wave-school-picker">
      <label>
        目标学校
        <input
          aria-label="搜索目标学校"
          placeholder="搜索学校名称、编码…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
      </label>
      <p>已选择 {selected.length} 所学校 · 支持跨页选择</p>
      <div className="wave-selected-schools">
        {selected.map((id) => (
          <button
            type="button"
            key={id}
            onClick={() => onChange(selected.filter((v) => v !== id))}
          >
            {names[id] || id}
            <Icon name="X" size={12} />
          </button>
        ))}
      </div>
      <RemoteState remote={remote}>
        <div className="wave-school-options">
          {remote.data?.items.map((s) => (
            <label key={s.id}>
              <input
                type="checkbox"
                checked={selected.includes(s.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...selected, s.id]
                      : selected.filter((v) => v !== s.id),
                  )
                }
              />
              {s.name}
            </label>
          ))}
          {!remote.data?.items.length && <p>暂无匹配学校</p>}
        </div>
        {remote.data && (
          <Pager page={page} total={remote.data.total} onChange={setPage} />
        )}
      </RemoteState>
    </div>
  );
}
