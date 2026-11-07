import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Badge,
  Button,
  Icon,
  Metrics,
  Panel,
  SearchBox,
} from "./components/ui";
import type { Metric } from "./data/mock";
import type { UserIdentity } from "./services/auth";
import { ROLE_LABELS } from "./services/auth";
import { live } from "./services/live";
import { SCHOOL_IMPORT_HELP, SCHOOL_IMPORT_LABELS } from "./services/settings";
import type {
  AssessmentPoint,
  CaseRow,
  ImportPreview,
  LiveRow,
  MessageRow,
  StudentRow,
  SubmissionRow,
  Summary,
  TaskRow,
  ThreadRow,
} from "./services/live";
import type { Page } from "./services/http";
import { liveRolePages, indicatorResultsHref } from "./roles/config";
import AssessmentTabs from "./components/AssessmentTabs";
import "./live.css";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "操作失败，请重试";
const value = (item: unknown) =>
  item === null || item === undefined || item === "" ? "—" : String(item);
const startDate = () =>
  new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

function usePage<T>(
  resource: string,
  query: Record<string, string | number | undefined>,
) {
  const key = JSON.stringify(query);
  const [state, setState] = useState<{
    data: Page<T> | null;
    error: string;
    loading: boolean;
  }>({ data: null, error: "", loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ data: null, error: "", loading: true });
    live
      .list<T>(resource, query)
      .then((data) => {
        if (active) setState({ data, error: "", loading: false });
      })
      .catch((error) => {
        if (active)
          setState({ data: null, error: errorText(error), loading: false });
      });
    return () => {
      active = false;
    };
  }, [resource, key, revision]);
  return { ...state, refresh: () => setRevision((v) => v + 1) };
}

function Notice({ text }: { text: string }) {
  return text ? (
    <div className="live-notice" role="alert">
      <Icon name="Info" />
      {text}
    </div>
  ) : null;
}
function Empty({ children = "暂无数据" }: { children?: ReactNode }) {
  return <p className="live-empty">{children}</p>;
}
function Pager({
  page,
  total,
  size,
  onChange,
}: {
  page: number;
  total: number;
  size: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="live-pager">
      <span>
        共 {total} 条 · 第 {page} / {pages} 页
      </span>
      <button
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        aria-label="上一页"
      >
        <Icon name="ChevronLeft" />
      </button>
      <button
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
        aria-label="下一页"
      >
        <Icon name="ChevronRight" />
      </button>
    </div>
  );
}
function DataTable({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div className="table-scroll">
      <table className="compact">
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Overview({ user }: { user: UserIdentity }) {
  const [summary, setSummary] = useState<Summary | null>(null),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  const recent = usePage<TaskRow>("tasks", { page: 1, size: 5 });
  useEffect(() => {
    let active = true;
    live
      .summary()
      .then((data) => {
        if (active) {
          setSummary(data);
          setError("");
        }
      })
      .catch((err) => {
        if (active) setError(errorText(err));
      });
    return () => {
      active = false;
    };
  }, [revision]);
  const metric = (
    label: string,
    result: unknown,
    icon: string,
    color: string,
    unit = "",
  ): Metric => ({
    label,
    value: value(result),
    icon,
    color,
    unit,
    foot: "当前授权范围",
  });
  const items: Metric[] = summary
    ? user.role === "student"
      ? [
          metric(
            "综合发展指数",
            summary.averageScore,
            "ChartNoAxesColumn",
            "blue",
          ),
          metric("未读老师反馈", summary.unreadMessages, "Heart", "red", "条"),
          metric(
            "成长任务审核通过率",
            `${summary.approvalRate}%`,
            "ClipboardList",
            "green",
          ),
        ]
      : [
          metric("在校学生数", summary.students, "GraduationCap", "blue", "人"),
          metric("班级数", summary.classes, "Building2", "green", "个"),
          metric(
            "重点关注学生",
            summary.riskStudents,
            "TriangleAlert",
            "red",
            "人",
          ),
          metric(
            "平均发展指数",
            summary.averageScore,
            "ChartNoAxesColumn",
            "purple",
          ),
          metric(
            "填报审核完成率",
            `${summary.approvalRate}%`,
            "PieChart",
            "green",
          ),
        ]
    : [];
  return (
    <>
      <Notice text={error} />
      {summary && <Metrics items={items} />}
      {summary && (summary.scoreGroups?.length || 0) > 1 && (
        <Panel title="按测评口径分组的平均分">
          <p className="live-empty">
            当前学生最近结果包含不同口径，平均发展指数不合并计算。
          </p>
          <DataTable headers={["口径／版本", "有效学生数", "平均分"]}>
            {summary.scoreGroups.map((group) => (
              <tr key={group.indicatorVersionId || "fixed"}>
                <td>{group.name}</td>
                <td>{group.count}</td>
                <td>{group.averageScore}</td>
              </tr>
            ))}
          </DataTable>
        </Panel>
      )}
      <div className="live-columns">
        <Panel
          title="近期任务"
          actions={
            <Button
              icon="RefreshCw"
              small
              onClick={() => {
                recent.refresh();
                setRevision((v) => v + 1);
              }}
            >
              刷新
            </Button>
          }
        >
          {recent.error ? (
            <Notice text={recent.error} />
          ) : recent.loading ? (
            <Empty>正在加载任务…</Empty>
          ) : recent.data?.items.length ? (
            <DataTable headers={["任务", "类型", "截止日期", "状态"]}>
              {recent.data.items.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td>
                    {row.kind === "report"
                      ? "数据填报"
                      : row.kind === "growth"
                        ? "成长任务"
                        : "班级事务"}
                  </td>
                  <td>{row.dueDate}</td>
                  <td>
                    <Badge>{row.status}</Badge>
                  </td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <Empty />
          )}
        </Panel>
        <Panel title="当前数据范围">
          <div className="live-summary-lines">
            <div>
              <span>身份</span>
              <b>{ROLE_LABELS[user.role]}</b>
            </div>
            <div>
              <span>学校</span>
              <b>{user.organization || "所辖区域"}</b>
            </div>
            <div>
              <span>班级</span>
              <b>
                {user.classIds.length
                  ? `${user.classIds.length} 个班级`
                  : "按角色权限"}
              </b>
            </div>
            <div>
              <span>数据日期</span>
              <b>{summary?.today || "—"}</b>
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}

function Students({
  user,
  onToast,
}: {
  user: UserIdentity;
  onToast: (text: string) => void;
}) {
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<StudentRow | null>(null),
    [points, setPoints] = useState<AssessmentPoint[]>([]),
    [error, setError] = useState("");
  const list = usePage<StudentRow>("students", { page, size: 15, q: query });
  useEffect(() => {
    if (user.role === "student" && !selected && list.data?.items[0])
      setSelected(list.data.items[0]);
  }, [user.role, selected, list.data]);
  useEffect(() => {
    if (!selected) return;
    live
      .assessments(selected.id)
      .then(setPoints)
      .catch((err) => setError(errorText(err)));
  }, [selected?.id]);
  const createCase = async () => {
    if (!selected) return;
    try {
      await live.createCase({ studentId: selected.id, note: "由档案发起关注" });
      onToast("干预档案已创建");
    } catch (err) {
      setError(errorText(err));
    }
  };
  const exportRows = async () => {
    try {
      await live.exportStudents({ q: query });
      onToast("已导出当前筛选范围");
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <>
      <Notice text={error || list.error} />
      <Panel
        title={user.role === "student" ? "我的成长档案" : "学生成长档案"}
        actions={
          user.role !== "student" ? (
            <Button
              icon="Download"
              small
              onClick={() => {
                void exportRows();
              }}
            >
              导出 CSV
            </Button>
          ) : undefined
        }
      >
        {user.role !== "student" && (
          <div className="live-toolbar">
            <SearchBox
              placeholder="搜索姓名或学号"
              value={search}
              onChange={setSearch}
            />
            <Button
              primary
              onClick={() => {
                setPage(1);
                setQuery(search);
              }}
            >
              查询
            </Button>
            <Button
              onClick={() => {
                setPage(1);
                setSearch("");
                setQuery("");
              }}
            >
              重置
            </Button>
          </div>
        )}
        {list.loading ? (
          <Empty>正在加载学生…</Empty>
        ) : list.data?.items.length ? (
          <DataTable
            headers={[
              "姓名",
              "学号",
              "学校",
              "班级",
              "发展指数",
              "风险",
              "操作",
            ]}
          >
            {list.data.items.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.sid}</td>
                <td>{row.school}</td>
                <td>{row.class}</td>
                <td>{value(row.score)}</td>
                <td>
                  <Badge>{row.risk}</Badge>
                </td>
                <td>
                  <button
                    className="text-link"
                    onClick={() => setSelected(row)}
                  >
                    查看档案
                  </button>
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty />
        )}
        {list.data && user.role !== "student" && (
          <Pager
            page={page}
            total={list.data.total}
            size={15}
            onChange={setPage}
          />
        )}
      </Panel>
      {selected && (
        <Panel
          title={`${selected.name} · 成长档案`}
          actions={
            user.role !== "student" ? (
              <Button small icon="X" onClick={() => setSelected(null)}>
                关闭
              </Button>
            ) : undefined
          }
        >
          <div className="live-summary-lines">
            <div>
              <span>学校 / 班级</span>
              <b>
                {selected.school} · {selected.class}
              </b>
            </div>
            <div>
              <span>最近发展指数</span>
              <b>{value(selected.score)}</b>
            </div>
            <div>
              <span>关注状态</span>
              <b>{selected.risk}</b>
            </div>
          </div>
          <h3 className="live-subtitle">监测历史</h3>
          {points.length ? (
            <DataTable headers={["波次", "综合指数", "六维结果", "学科结果"]}>
              {points.map((point) => (
                <tr key={point.waveId}>
                  <td>{point.label}</td>
                  <td>{value(point.score)}</td>
                  <td>
                    {point.assessmentMode === "indicators" ? (
                      <a
                        href={indicatorResultsHref(user.role, { waveId: point.waveId, studentNo: selected.sid }, user.role === "student" ? "academic" : "students")}
                      >
                        指标结果 · {point.indicatorVersionName}
                      </a>
                    ) : (
                      point.scores.map(value).join(" / ")
                    )}
                  </td>
                  <td>
                    {point.assessmentMode === "indicators"
                      ? "独立指标口径"
                      : point.subjects.map(value).join(" / ")}
                  </td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <Empty>暂无监测数据</Empty>
          )}
          {user.role !== "student" && (
            <div className="live-actions">
              <Button
                icon="Heart"
                onClick={() => {
                  void createCase();
                }}
              >
                建立干预档案
              </Button>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}

function Classes() {
  const [page, setPage] = useState(1);
  const list = usePage<LiveRow>("classes", { page, size: 15 });
  return (
    <Panel title="班级列表">
      <Notice text={list.error} />
      {list.loading ? (
        <Empty>正在加载班级…</Empty>
      ) : list.data?.items.length ? (
        <DataTable headers={["班级", "编码", "学校", "学段", "年级"]}>
          {list.data.items.map((row) => (
            <tr key={row.id}>
              <td>{row.name}</td>
              <td>{value(row.code)}</td>
              <td>{value(row.school)}</td>
              <td>{value(row.stage)}</td>
              <td>{value(row.grade)}</td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <Empty />
      )}
      {list.data && (
        <Pager
          page={page}
          size={15}
          total={list.data.total}
          onChange={setPage}
        />
      )}
    </Panel>
  );
}

const taskActions = (role: string, task: TaskRow, sub?: SubmissionRow) => {
  if (task.kind === "work")
    return role === "teacher" && task.status !== "已完成" ? ["完成任务"] : [];
  if (task.kind === "report" && role === "school" && !sub)
    return task.status !== "已完成" ? ["汇总提交"] : [];
  if (!sub) return [];
  if (task.kind === "report")
    return role === "teacher" && ["待提交", "已退回"].includes(sub.status)
      ? ["提交学校"]
      : role === "school" && sub.status === "待审核"
        ? ["学校审核通过", "退回填报"]
        : [];
  return role === "student" &&
    ["待开始", "进行中", "已退回"].includes(sub.status)
    ? ["开始任务", "提交记录"]
    : role === "teacher" && sub.status === "待审核"
      ? ["审核通过", "退回修改"]
      : [];
};

function Tasks({
  user,
  onToast,
}: {
  user: UserIdentity;
  onToast: (text: string) => void;
}) {
  const [page, setPage] = useState(1),
    [selected, setSelected] = useState<TaskRow | null>(null),
    [subPage, setSubPage] = useState(1),
    [action, setAction] = useState(""),
    [target, setTarget] = useState<SubmissionRow | null>(null),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [creating, setCreating] = useState(false),
    [name, setName] = useState(""),
    [requirement, setRequirement] = useState(""),
    [dueDate, setDueDate] = useState(startDate()),
    [targetId, setTargetId] = useState(""),
    [taskKind, setTaskKind] = useState<"growth" | "work">("growth");
  const tasks = usePage<TaskRow>("tasks", { page, size: 15 });
  const subs = usePage<SubmissionRow>("submissions", {
    taskId: selected?.id || "",
    page: subPage,
    size: 20,
  });
  const schools = usePage<LiveRow>("schools", { page: 1, size: 200 });
  const classes = usePage<LiveRow>("classes", { page: 1, size: 200 });
  const choose = (row: TaskRow) => {
    if(row.kind === "report"){location.hash = `${user.role}/collection${row.collectionId ? `?record=${encodeURIComponent(String(row.collectionId))}` : ""}`;return;}
    setSelected(row);
    setSubPage(1);
    setAction("");
    setTarget(null);
    setError("");
  };
  const apply = async () => {
    if (!selected || !action) return;
    try {
      const version = target?.version ?? selected.version;
      await live.transitionTask(selected.id, {
        action,
        note,
        targetId: target?.id,
        expectedVersion: version,
      });
      onToast("任务状态已更新");
      setAction("");
      setNote("");
      const latest = await live.detail<TaskRow>("tasks", selected.id);
      setSelected(latest);
      tasks.refresh();
      subs.refresh();
    } catch (err) {
      setError(errorText(err));
      subs.refresh();
    }
  };
  const create = async () => {
    try {
      const body = {
        name,
        kind: user.role === "teacher" ? taskKind : "report",
        note: requirement,
        dueDate,
        ...(user.role === "teacher"
          ? { classId: targetId }
          : { schoolId: user.role === "school" ? user.schoolId : targetId }),
      };
      await live.createTask(body);
      onToast("任务已发布");
      setCreating(false);
      setName("");
      setRequirement("");
      tasks.refresh();
    } catch (err) {
      setError(errorText(err));
    }
  };
  const targetOptions =
    user.role === "teacher" ? classes.data?.items : schools.data?.items;
  return (
    <>
      <Notice text={error || tasks.error} />
      <Panel
        title={user.role === "student" ? "成长任务" : "任务中心"}
        actions={
          user.role !== "student" ? (
            <Button icon="Plus" primary onClick={() => setCreating((v) => !v)}>
              发布任务
            </Button>
          ) : undefined
        }
      >
        {creating && (
          <div className="live-form">
            <label>
              任务名称
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            {user.role === "teacher" && (
              <label>
                类型
                <select
                  value={taskKind}
                  onChange={(e) =>
                    setTaskKind(e.target.value as "growth" | "work")
                  }
                >
                  <option value="growth">成长任务</option>
                  <option value="work">班级事务</option>
                </select>
              </label>
            )}
            <label>
              目标{user.role === "teacher" ? "班级" : "学校"}
              <select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
              >
                <option value="">请选择</option>
                {targetOptions?.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              截止日期
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </label>
            <label className="live-wide">
              任务要求
              <textarea
                value={requirement}
                onChange={(e) => setRequirement(e.target.value)}
              />
            </label>
            <Button
              primary
              disabled={!name.trim() || !requirement.trim() || !targetId}
              onClick={() => {
                void create();
              }}
            >
              发布
            </Button>
          </div>
        )}
        {tasks.loading ? (
          <Empty>正在加载任务…</Empty>
        ) : tasks.data?.items.length ? (
          <DataTable
            headers={["任务", "类型", "目标", "截止日期", "状态", "操作"]}
          >
            {tasks.data.items.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>
                  {row.kind === "report"
                    ? "数据填报"
                    : row.kind === "growth"
                      ? "成长任务"
                      : "班级事务"}
                </td>
                <td>{value(row.class || row.school)}</td>
                <td>{row.dueDate}</td>
                <td>
                  <Badge>{row.status}</Badge>
                </td>
                <td>
                  <button className="text-link" onClick={() => choose(row)}>
                    查看 / 处理
                  </button>
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty />
        )}
        {tasks.data && (
          <Pager
            page={page}
            total={tasks.data.total}
            size={15}
            onChange={setPage}
          />
        )}
      </Panel>
      {selected && (
        <Panel
          title={`${selected.name} · 处理记录`}
          actions={
            <Button icon="X" small onClick={() => setSelected(null)}>
              关闭
            </Button>
          }
        >
          <div className="live-summary-lines">
            <div>
              <span>任务要求</span>
              <b>{selected.note}</b>
            </div>
            <div>
              <span>状态</span>
              <b>{selected.status}</b>
            </div>
            <div>
              <span>截止日期</span>
              <b>{selected.dueDate}</b>
            </div>
          </div>
          {taskActions(user.role, selected).map((a) => (
            <Button
              key={a}
              primary
              onClick={() => {
                setAction(a);
                setTarget(null);
              }}
            >
              {a}
            </Button>
          ))}
          {selected.kind !== "work" &&
            (subs.loading ? (
              <Empty>正在加载提交记录…</Empty>
            ) : subs.data?.items.length ? (
              <>
                <DataTable
                  headers={["提交对象", "状态", "提交说明", "审核意见", "操作"]}
                >
                  {subs.data.items.map((row) => (
                    <tr key={row.id}>
                      <td>{row.name}</td>
                      <td>
                        <Badge>{row.status}</Badge>
                      </td>
                      <td>{value(row.note)}</td>
                      <td>{value(row.reviewNote)}</td>
                      <td>
                        {taskActions(user.role, selected, row).map((a) => (
                          <button
                            className="text-link"
                            key={a}
                            onClick={() => {
                              setAction(a);
                              setTarget(row);
                              setNote("");
                            }}
                          >
                            {a}
                          </button>
                        ))}
                      </td>
                    </tr>
                  ))}
                </DataTable>
                <Pager
                  page={subPage}
                  size={20}
                  total={subs.data.total}
                  onChange={setSubPage}
                />
              </>
            ) : (
              <Empty>暂无提交记录</Empty>
            ))}
          {action && (
            <div className="live-action-form">
              <h3>
                {action}
                {target ? ` · ${target.name}` : ""}
              </h3>
              {action !== "开始任务" && (
                <textarea
                  aria-label="处理说明"
                  placeholder="填写提交记录或审核说明"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
              <div>
                <Button
                  primary
                  disabled={action !== "开始任务" && !note.trim()}
                  onClick={() => {
                    void apply();
                  }}
                >
                  确认{action}
                </Button>
                <Button onClick={() => setAction("")}>取消</Button>
              </div>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}

const nextCaseActions = (role: string, status: string) => {
  const map: Record<string, string[]> = {
    未制定: ["制定方案"],
    方案已制定: ["开始跟踪"],
    跟踪中: ["记录行动", "提交复核"],
    待复核: ["退回跟踪", "复核通过"],
    待结案: ["结案"],
  };
  return (map[status] || []).filter((action) =>
    role === "teacher"
      ? !["退回跟踪", "复核通过", "结案"].includes(action)
      : role === "school"
        ? !["制定方案", "开始跟踪", "提交复核"].includes(action)
        : true,
  );
};
function Cases({
  user,
  onToast,
}: {
  user: UserIdentity;
  onToast: (text: string) => void;
}) {
  const [page, setPage] = useState(1),
    [selected, setSelected] = useState<CaseRow | null>(null),
    [action, setAction] = useState(""),
    [note, setNote] = useState(""),
    [owner, setOwner] = useState(user.name),
    [dueDate, setDueDate] = useState(startDate()),
    [plan, setPlan] = useState(""),
    [error, setError] = useState("");
  const list = usePage<CaseRow>("cases", { page, size: 15 });
  const apply = async () => {
    if (!selected) return;
    try {
      const updated = await live.transitionCase(selected.id, {
        action,
        note,
        expectedVersion: selected.version,
        ...(action === "制定方案" ? { owner, dueDate, plan } : {}),
      });
      setSelected(updated);
      setAction("");
      setNote("");
      list.refresh();
      onToast("干预状态已更新");
    } catch (err) {
      setError(errorText(err));
      list.refresh();
    }
  };
  return (
    <>
      <Notice text={error || list.error} />
      <Panel title="干预反馈">
        {list.loading ? (
          <Empty>正在加载干预记录…</Empty>
        ) : list.data?.items.length ? (
          <DataTable
            headers={[
              "学生",
              "班级",
              "关注类型",
              "负责人",
              "截止日期",
              "状态",
              "操作",
            ]}
          >
            {list.data.items.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{value(row.class)}</td>
                <td>{value(row.type)}</td>
                <td>{value(row.owner)}</td>
                <td>{value(row.dueDate)}</td>
                <td>
                  <Badge>{row.status}</Badge>
                </td>
                <td>
                  <button
                    className="text-link"
                    onClick={() => {
                      setSelected(row);
                      setError("");
                      setAction("");
                    }}
                  >
                    处理
                  </button>
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty>暂无干预记录，可从学生档案建立</Empty>
        )}
        {list.data && (
          <Pager
            page={page}
            size={15}
            total={list.data.total}
            onChange={setPage}
          />
        )}
      </Panel>
      {selected && (
        <Panel
          title={`${selected.name} · 干预详情`}
          actions={
            <Button icon="X" small onClick={() => setSelected(null)}>
              关闭
            </Button>
          }
        >
          <div className="live-summary-lines">
            <div>
              <span>当前状态</span>
              <b>{selected.status}</b>
            </div>
            <div>
              <span>支持方案</span>
              <b>{value(selected.plan)}</b>
            </div>
            <div>
              <span>负责人</span>
              <b>{value(selected.owner)}</b>
            </div>
          </div>
          {selected.history && (
            <pre className="live-history">{selected.history}</pre>
          )}
          <div className="live-actions">
            {nextCaseActions(user.role, selected.status).map((item) => (
              <Button
                key={item}
                onClick={() => {
                  setAction(item);
                  setNote("");
                }}
              >
                {item}
              </Button>
            ))}
          </div>
          {action && (
            <div className="live-action-form">
              <h3>{action}</h3>
              {action === "制定方案" && (
                <>
                  <input
                    aria-label="责任人"
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    placeholder="责任人"
                  />
                  <input
                    aria-label="截止日期"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                  <textarea
                    aria-label="支持方案"
                    value={plan}
                    onChange={(e) => setPlan(e.target.value)}
                    placeholder="支持方案"
                  />
                </>
              )}
              <textarea
                aria-label="处理说明"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="处理说明或复核依据"
              />
              <div>
                <Button
                  primary
                  disabled={
                    !note.trim() ||
                    (action === "制定方案" &&
                      (!owner.trim() || !plan.trim() || !dueDate))
                  }
                  onClick={() => {
                    void apply();
                  }}
                >
                  确认{action}
                </Button>
                <Button onClick={() => setAction("")}>取消</Button>
              </div>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}

function Messages({
  user,
  onToast,
}: {
  user: UserIdentity;
  onToast: (text: string) => void;
}) {
  const [threads, setThreads] = useState<ThreadRow[]>([]),
    [selected, setSelected] = useState(""),
    [messages, setMessages] = useState<MessageRow[]>([]),
    [text, setText] = useState(""),
    [error, setError] = useState(""),
    [studentId, setStudentId] = useState("");
  const students = usePage<StudentRow>("students", { page: 1, size: 200 });
  const reload = async () => {
    try {
      const rows = await live.threads();
      setThreads(rows);
      if (!selected && rows.length) setSelected(rows[0].id);
    } catch (err) {
      setError(errorText(err));
    }
  };
  useEffect(() => {
    void reload();
  }, []);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    live
      .markRead(selected)
      .then(() => live.messages(selected))
      .then((result) => {
        if (active) setMessages(result.items);
      })
      .catch((err) => {
        if (active) setError(errorText(err));
      });
    return () => {
      active = false;
    };
  }, [selected]);
  const send = async () => {
    if (!selected || !text.trim()) return;
    try {
      await live.sendMessage(selected, text);
      setText("");
      const result = await live.messages(selected);
      setMessages(result.items);
      onToast("消息已发送");
    } catch (err) {
      setError(errorText(err));
    }
  };
  const choose = async (id: string) => {
    setSelected(id);
  };
  const create = async () => {
    try {
      const row = await live.createThread(
        user.role === "student" ? user.studentId || "" : studentId,
      );
      await reload();
      setSelected(row.id);
      onToast("会话已建立");
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <>
      <Notice text={error} />
      <div className="live-columns live-message-layout">
        <Panel title="学生互动">
          {user.role === "teacher" && (
            <div className="live-toolbar">
              <select
                aria-label="选择学生"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
              >
                <option value="">选择学生</option>
                {students.data?.items.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name} · {row.class}
                  </option>
                ))}
              </select>
              <Button
                icon="Plus"
                disabled={!studentId}
                onClick={() => {
                  void create();
                }}
              >
                建立会话
              </Button>
            </div>
          )}
          {user.role === "student" && (
            <Button
              icon="Plus"
              onClick={() => {
                void create();
              }}
            >
              联系老师
            </Button>
          )}
          <div className="live-thread-list">
            {threads.map((row) => (
              <button
                key={row.id}
                className={selected === row.id ? "selected" : ""}
                onClick={() => {
                  void choose(row.id);
                }}
              >
                <Icon name="MessageSquare" />{" "}
                {students.data?.items.find((item) => item.id === row.studentId)
                  ?.name || "师生会话"}
              </button>
            ))}
          </div>
          {!threads.length && <Empty>暂无会话</Empty>}
        </Panel>
        <Panel title="沟通记录">
          <div className="live-messages">
            {messages.map((row) => (
              <div
                className={row.senderId === user.id ? "mine" : ""}
                key={row.id}
              >
                <small>
                  {row.name} · {row.date}
                </small>
                <p>{row.note}</p>
              </div>
            ))}
            {!messages.length && <Empty>暂无消息</Empty>}
          </div>
          <form
            className="live-compose"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <input
              aria-label="消息内容"
              value={text}
              onChange={(event) => setText(event.target.value)}
              disabled={!selected}
              placeholder="输入消息"
            />
            <Button
              icon="Send"
              primary
              type="submit"
              disabled={!selected || !text.trim()}
            >
              发送
            </Button>
          </form>
        </Panel>
      </div>
    </>
  );
}

function Imports({ onToast }: { onToast: (text: string) => void }) {
  const [kind, setKind] = useState("schools"),
    [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<ImportPreview | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const previewFile = async () => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      setPreview(await live.previewImport(kind, file));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const commit = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await live.commitImport(preview.batchId);
      onToast(`已导入 ${preview.count} 条`);
      setPreview(null);
      setFile(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Notice text={error} />
      <Panel title="数据导入">
        {kind === "schools" && <p className="live-import-count">{SCHOOL_IMPORT_HELP}</p>}
        <div className="live-form">
          <label>
            数据类型
            <select
              value={kind}
              onChange={(event) => {
                setKind(event.target.value);
                setFile(null);
                setPreview(null);
              }}
            >
              <option value="schools">学校</option>
              <option value="classes">班级</option>
              <option value="students">学生</option>
              <option value="assessments">测评结果</option>
            </select>
          </label>
          <label>
            CSV / XLSX 文件
            <input
              type="file"
              accept=".csv,.xlsx"
              onChange={(event) => {
                setFile(event.target.files?.[0] || null);
                setPreview(null);
              }}
            />
          </label>
          <Button
            icon="Download"
            onClick={() => {
              void live.template(kind);
            }}
          >
            下载模板
          </Button>
          <Button
            primary
            icon="Upload"
            disabled={!file || busy}
            onClick={() => {
              void previewFile();
            }}
          >
            预览校验
          </Button>
        </div>
        {preview && (
          <>
            <p className="live-import-count">
              共 {preview.count} 行，
              {preview.errors.length
                ? `${preview.errors.length} 项错误`
                : "校验通过"}
            </p>
            {preview.errors.length ? (
              <DataTable headers={["行", "列", "问题"]}>
                {preview.errors.map((item, index) => (
                  <tr key={index}>
                    <td>{item.row}</td>
                    <td>{item.column}</td>
                    <td>{item.message}</td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <>
                <DataTable headers={Object.keys(preview.preview[0] || {}).map(key => kind === "schools" ? SCHOOL_IMPORT_LABELS[key] || key : key)}>
                  {preview.preview.map((row, index) => (
                    <tr key={index}>
                      {Object.values(row).map((cell, i) => (
                        <td key={i}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </DataTable>
                <div className="live-actions">
                  <Button
                    primary
                    disabled={busy}
                    onClick={() => {
                      void commit();
                    }}
                  >
                    确认导入
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </Panel>
      <Panel title="监测波次">
        <p>请在波次管理中新建并发布波次，再导入对应测评结果。</p>
        <a className="text-link" href="#bureau/waves">
          前往波次管理 →
        </a>
      </Panel>
    </>
  );
}

export default function LiveApp({
  user,
  page,
  onLogout,
}: {
  user: UserIdentity;
  page: string;
  onLogout: () => void;
}) {
  const [toast, setToast] = useState("");
  const meta =
    liveRolePages[user.role].find((item) => item.id === page) ||
    liveRolePages[user.role][0];
  const notify = (text: string) => {
    setToast(text);
    setTimeout(() => setToast(""), 4000);
  };
  const content = useMemo(() => {
    if (["dashboard", "overview", "workbench"].includes(page))
      return <Overview user={user} />;
    if (["students", "academic"].includes(page))
      return <Students user={user} onToast={notify} />;
    if (page === "classes") return <Classes />;
    if (["collection", "tasks"].includes(page))
      return <Tasks user={user} onToast={notify} />;
    if (page === "intervention") return <Cases user={user} onToast={notify} />;
    if (["communication", "feedback"].includes(page))
      return <Messages user={user} onToast={notify} />;
    if (page === "imports") return <Imports onToast={notify} />;
    return <Empty>此页面尚未开放</Empty>;
  }, [page, user]);
  return (
    <div className={`app role-app role-${user.role} live-app`}>
      <header className="app-header">
        <a
          className="brand"
          href={`#${user.role}/${liveRolePages[user.role][0].id}`}
        >
          <img
            src="/assets/brand/product-logo.png"
            alt="平台标志"
          />
          <span>学生核心素养发展监测平台</span>
        </a>
        <div className="header-role">
          <span>当前角色：</span>
          <b>{ROLE_LABELS[user.role]}</b>
        </div>
        <div className="header-spacer" />
        <div className="account">
          <button onClick={onLogout}>
            <img src={user.avatar} alt="" />
            <span>
              <b>{user.name}</b>
              <small>退出登录</small>
            </span>
            <Icon name="LogOut" size={17} />
          </button>
        </div>
      </header>
      <aside className="sidebar" aria-label="主导航">
        <nav>
          {liveRolePages[user.role].map((item) => (
            <a
              key={item.id}
              href={`#${user.role}/${item.id}`}
              className={page === item.id ? "active" : ""}
              aria-current={page === item.id ? "page" : undefined}
            >
              <Icon name={item.icon} size={23} />
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
      </aside>
      <main>
        {["students", "academic"].includes(page) && <AssessmentTabs role={user.role} parent={page} />}
        <div className="page-title">
          <div className="title-main">
            <div>
              <h1>{meta.title}</h1>
              <p>{meta.subtitle}</p>
            </div>
          </div>
          <div className="title-actions">
            <Button icon="RefreshCw" onClick={() => window.location.reload()}>
              刷新页面
            </Button>
          </div>
        </div>
        <div className="live-content" key={page}>
          {content}
        </div>
      </main>
      {toast && (
        <div className="toast" role="status">
          <Icon name="CircleCheck" />
          {toast}
        </div>
      )}
    </div>
  );
}
