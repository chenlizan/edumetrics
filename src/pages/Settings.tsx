import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Badge, Button, Icon, Metrics, Panel, Tabs } from "../components/ui";
import { auth, ROLE_LABELS } from "../services/auth";
import type { RoleId, UserIdentity } from "../services/auth";
import { live } from "../services/live";
import type { ImportPreview, LiveRow, StudentRow } from "../services/live";
import type { Page } from "../services/http";
import { settings, SCHOOL_TYPES, SCHOOL_IMPORT_HELP, SCHOOL_IMPORT_LABELS } from "../services/settings";
import type { AccountInput, AccountRow, AuditRow } from "../services/settings";
import "../settings.css";

const roles: RoleId[] = ["bureau", "school", "teacher", "student"];
const descriptions: Record<RoleId, string> = {
  bureau: "管理本区域学校、账号、采集任务和监测数据。",
  school: "管理本校教师与学生账号，审核填报、复核干预。",
  teacher: "访问负责班级的学生档案，发布任务、跟踪干预并与学生交流。",
  student: "访问自己的成长档案、任务及师生交流。",
};
const actionLabels: Record<string, string> = {
  "class_management.profile": "维护班级资料",
  "class_management.groups": "调整学习分组",
  "class_management.seats": "调整座位编排",
  "student_record.create": "新增学生评语／跟进",
  "student_record.edit": "编辑学生评语／跟进",
  "student_record.complete": "完成学生成长跟进",
  "student_record.withdraw": "撤回学生评语／跟进",
  "user.create": "创建账号",
  "user.update": "编辑账号",
  "user.enable": "启用账号",
  "user.disable": "停用账号",
  "user.reset_password": "重置密码",
  "student.update": "编辑学生",
  "wave.create": "创建波次",
  "wave.edit": "编辑波次草稿",
  "wave.publish": "发布波次",
  "wave.copy": "复制波次草稿",
  "wave.configure": "补齐波次配置",
  "wave.close": "关闭波次",
  "task.create": "创建任务",
  "case.create": "创建干预",
  "thread.reassign": "调整会话教师",
  "message.send": "发送消息",
  "students.export": "导出学生",
  "import.schools": "导入学校",
  "import.classes": "导入班级",
  "import.students": "导入学生",
  "import.assessments": "导入测评",
  "import.indicators": "导入指标配置",
  "import.dynamic-assessments": "导入指标测评",
  "indicator.publish": "发布指标版本",
  "indicator.export": "导出指标",
};
for (const [entity, label] of [
  ["indicator", "指标"],
  ["theme", "主题"],
  ["dimension", "维度"],
  ["tool", "工具"],
]) {
  for (const [action, text] of [
    ["create", "创建"],
    ["edit", "编辑"],
    ["status", "调整状态"],
    ["import", "导入"],
  ])
    actionLabels[`indicator.${entity}.${action}`] = `${text}${label}`;
}
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "请求失败，请重试";

export function useRemote<T>(fetcher: () => Promise<T>, key: string) {
  const [state, setState] = useState<{
    data: T | null;
    loading: boolean;
    error: string;
    key: string;
  }>({ data: null, loading: true, error: "", key });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ data: null, loading: true, error: "", key });
    fetcher()
      .then((data) => {
        if (active) setState({ data, loading: false, error: "", key });
      })
      .catch((err) => {
        if (active)
          setState({ data: null, loading: false, error: errorText(err), key });
      });
    return () => {
      active = false;
    };
  }, [key, retry]);
  // Never render the previous query under newly selected filters or page numbers.
  const current =
    state.key === key ? state : { data: null, loading: true, error: "" };
  return { ...current, retry: () => setRetry((v) => v + 1) };
}
export function Pager({
  page,
  total,
  size = 20,
  onChange,
}: {
  page: number;
  total: number;
  size?: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="settings-pager">
      <span>
        共 {total} 条 · 第 {page} / {pages} 页
      </span>
      <Button small disabled={page <= 1} onClick={() => onChange(page - 1)}>
        上一页
      </Button>
      <Button small disabled={page >= pages} onClick={() => onChange(page + 1)}>
        下一页
      </Button>
    </div>
  );
}
export function RemoteState({
  remote,
  children,
}: {
  remote: { loading: boolean; error: string; retry: () => void };
  children: ReactNode;
}) {
  if (remote.loading)
    return (
      <p className="settings-empty" role="status">
        正在加载…
      </p>
    );
  if (remote.error)
    return (
      <div className="settings-error" role="alert">
        {remote.error}
        <Button small onClick={remote.retry}>
          重试
        </Button>
      </div>
    );
  return <>{children}</>;
}
export function GridTable({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div className="table-scroll">
      <table className="settings-table">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Dialog({
  title,
  busy = false,
  onClose,
  children,
}: {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onClose();
      }
      if (e.key === "Tab") {
        const els = Array.from(
          ref.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
          ) || [],
        );
        const visible = els.filter((el) => el.getClientRects().length);
        const first = visible[0],
          last = visible.at(-1);
        if (!first) {
          e.preventDefault();
          return;
        }
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          last?.focus();
        } else if (
          !e.shiftKey &&
          (document.activeElement === last ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [busy, onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={ref}
        tabIndex={-1}
        className="modal settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
      >
        <div className="modal-heading">
          <h2 id="settings-dialog-title">{title}</h2>
          <button
            className="icon-button"
            aria-label="关闭弹窗"
            disabled={busy}
            onClick={onClose}
          >
            <Icon name="X" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

type Choice = { id: string; name: string };
function Picker({
  resource,
  label,
  query = {},
  selected,
  onChange,
  multiple = false,
  disabled = false,
}: {
  resource: "schools" | "classes" | "students";
  label: string;
  query?: Record<string, string>;
  selected: Choice[];
  onChange: (rows: Choice[]) => void;
  multiple?: boolean;
  disabled?: boolean;
}) {
  const [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1);
  const params = { ...query, q: search, page, size: 10 };
  const remote = useRemote(
    () => live.list<LiveRow>(resource, params),
    resource + JSON.stringify(params),
  );
  return (
    <fieldset className="settings-picker" disabled={disabled}>
      <legend>{label}</legend>
      <div className="settings-picker-selected">
        {selected.length ? (
          selected.map((r) => (
            <span key={r.id}>
              {r.name}
              <button
                type="button"
                aria-label={`移除${r.name}`}
                onClick={() => onChange(selected.filter((s) => s.id !== r.id))}
              >
                ×
              </button>
            </span>
          ))
        ) : (
          <span className="muted">尚未选择</span>
        )}
      </div>
      <div className="settings-picker-search">
        <input
          aria-label={`搜索${label}`}
          placeholder={`搜索${label}…`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              setSearch(q);
              setPage(1);
            }
          }}
        />
        <Button
          small
          disabled={disabled}
          onClick={() => {
            setSearch(q);
            setPage(1);
          }}
        >
          搜索
        </Button>
      </div>
      <RemoteState remote={remote}>
        <div className="settings-picker-options">
          {remote.data?.items.map((row) => {
            const checked = selected.some((r) => r.id === row.id);
            const name =
              resource === "students"
                ? `${row.name} · ${(row as unknown as StudentRow).sid} · ${String(row.class || "")}`
                : resource === "classes"
                  ? `${row.name} · ${String(row.grade || "")}`
                  : row.name;
            return (
              <label key={row.id}>
                <input
                  type={multiple ? "checkbox" : "radio"}
                  name={`picker-${resource}`}
                  checked={checked}
                  onChange={() =>
                    onChange(
                      multiple
                        ? checked
                          ? selected.filter((r) => r.id !== row.id)
                          : [...selected, { id: row.id, name }]
                        : [{ id: row.id, name }],
                    )
                  }
                />
                {name}
              </label>
            );
          })}
          {remote.data?.total === 0 && <p>暂无匹配记录</p>}
        </div>
        {remote.data && (
          <Pager
            page={page}
            total={remote.data.total}
            size={10}
            onChange={setPage}
          />
        )}
      </RemoteState>
    </fieldset>
  );
}

function AccountForm({
  user,
  row,
  onClose,
  onSuccess,
}: {
  user: UserIdentity;
  row?: AccountRow;
  onClose: () => void;
  onSuccess: (text: string, selfLogout?: boolean) => void;
}) {
  const [account, setAccount] = useState(""),
    [name, setName] = useState(row?.name || ""),
    [password, setPassword] = useState(""),
    [role, setRole] = useState<RoleId>(
      row?.role || (user.role === "bureau" ? "school" : "teacher"),
    );
  const [school, setSchool] = useState<Choice[]>(
    row?.schoolId
      ? [{ id: row.schoolId, name: row.organization }]
      : user.schoolId
        ? [{ id: user.schoolId, name: user.organization }]
        : [],
  );
  const [classes, setClasses] = useState<Choice[]>(row?.classes || []),
    [student, setStudent] = useState<Choice[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (row)
        await settings.edit(
          row,
          name.trim(),
          role === "teacher" ? classes.map((c) => c.id) : undefined,
        );
      else {
        const input: AccountInput = {
          account: account.trim(),
          name: name.trim(),
          password,
          role,
          schoolId: role === "bureau" ? null : school[0]?.id || null,
          classIds: role === "teacher" ? classes.map((c) => c.id) : [],
          studentId: role === "student" ? student[0]?.id || null : null,
        };
        await settings.create(input);
      }
      setPassword("");
      onSuccess(row ? "账号已更新" : "账号已创建");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  const valid =
    name.trim() &&
    (row ||
      (account.trim().length >= 3 &&
        password.length >= 10 &&
        (role === "bureau" || school.length) &&
        (role !== "teacher" || classes.length) &&
        (role !== "student" || student.length))) &&
    (!row || role !== "teacher" || classes.length);
  return (
    <Dialog title={row ? "编辑账号" : "新增账号"} busy={busy} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body">
          <fieldset disabled={busy} className="settings-form">
            <div className="settings-form-grid">
              <label>
                账号
                <input
                  required
                  minLength={3}
                  maxLength={80}
                  value={row?.account || account}
                  disabled={!!row}
                  onChange={(e) => setAccount(e.target.value)}
                  autoComplete="off"
                />
              </label>
              <label>
                姓名
                <input
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                角色
                <select
                  aria-label="角色"
                  value={role}
                  disabled={!!row}
                  onChange={(e) => {
                    setRole(e.target.value as RoleId);
                    setClasses([]);
                    setStudent([]);
                  }}
                >
                  {(user.role === "bureau"
                    ? roles
                    : (["teacher", "student"] as RoleId[])
                  ).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </label>
              {!row && (
                <label>
                  初始密码
                  <input
                    required
                    type="password"
                    minLength={10}
                    placeholder="至少 10 位"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
              )}
            </div>
            {row && (
              <p className="settings-note">
                账号、角色、学校归属和关联学生创建后固定。
              </p>
            )}
            {role !== "bureau" &&
              (row || user.role === "school" ? (
                <label>
                  所属学校
                  <input
                    disabled
                    value={school[0]?.name || user.organization}
                  />
                </label>
              ) : (
                <Picker
                  resource="schools"
                  label="学校"
                  selected={school}
                  onChange={(v) => {
                    setSchool(v);
                    setClasses([]);
                    setStudent([]);
                  }}
                  disabled={busy}
                />
              ))}
            {role === "teacher" && school[0] && (
              <Picker
                key={school[0].id}
                resource="classes"
                label="负责班级"
                query={{ schoolId: school[0].id }}
                multiple
                selected={classes}
                onChange={setClasses}
                disabled={busy}
              />
            )}
            {role === "student" &&
              (row ? (
                <label>
                  关联学生
                  <input
                    disabled
                    value={`${row.studentName} · ${row.studentNo}`}
                  />
                </label>
              ) : (
                school[0] && (
                  <Picker
                    key={school[0].id}
                    resource="students"
                    label="学生档案"
                    query={{ schoolId: school[0].id }}
                    selected={student}
                    onChange={setStudent}
                    disabled={busy}
                  />
                )
              ))}
          </fieldset>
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
          <Button primary type="submit" disabled={busy || !valid}>
            {busy ? "提交中…" : row ? "保存修改" : "创建账号"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function AccountAction({
  row,
  kind,
  user,
  onClose,
  onSuccess,
}: {
  row: AccountRow;
  kind: "status" | "reset";
  user: UserIdentity;
  onClose: () => void;
  onSuccess: (text: string, selfLogout?: boolean) => void;
}) {
  const [password, setPassword] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const title =
    kind === "reset" ? "重置密码" : row.active ? "停用账号" : "启用账号";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (kind === "reset") await settings.reset(row.id, password);
      else await settings.status(row);
      setPassword("");
      onSuccess(`${title}成功`, kind === "reset" && row.id === user.id);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} busy={busy} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body">
          <p>
            {row.name} · {row.account} · {ROLE_LABELS[row.role]}
          </p>
          <p className="settings-note">
            {kind === "reset"
              ? "重置后旧密码失效，已有登录将退出。"
              : row.active
                ? "停用后将立即撤销该账号的登录，无法继续访问平台。"
                : "启用后该账号需要重新登录。"}
          </p>
          {kind === "reset" && (
            <label className="settings-password">
              新密码
              <input
                autoComplete="new-password"
                required
                type="password"
                minLength={10}
                value={password}
                disabled={busy}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 10 位"
              />
            </label>
          )}
          <label className="settings-confirm">
            <input
              type="checkbox"
              required
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            确认{title}
          </label>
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
            disabled={
              busy || !confirmed || (kind === "reset" && password.length < 10)
            }
          >
            {busy ? "提交中…" : "确认提交"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Accounts({
  user,
  revision,
  onEdit,
  onAction,
}: {
  user: UserIdentity;
  revision: number;
  onEdit: (row: AccountRow) => void;
  onAction: (row: AccountRow, kind: "status" | "reset") => void;
}) {
  const [draft, setDraft] = useState(""),
    [q, setQ] = useState(""),
    [role, setRole] = useState(""),
    [status, setStatus] = useState(""),
    [school, setSchool] = useState<Choice[]>([]),
    [schoolPicker, setSchoolPicker] = useState(false),
    [page, setPage] = useState(1);
  const query = {
    page,
    size: 20,
    q,
    role: role || undefined,
    active: status || undefined,
    schoolId: school[0]?.id,
  };
  const remote = useRemote(
    () => live.list<AccountRow>("users", query),
    JSON.stringify(query) + revision,
  );
  return (
    <Panel title="账号列表">
      <form
        className="settings-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(draft);
          setPage(1);
        }}
      >
        <input
          aria-label="搜索姓名或账号"
          placeholder="搜索姓名或账号…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <select
          aria-label="筛选角色"
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(1);
          }}
        >
          <option value="">全部角色</option>
          {(user.role === "bureau"
            ? roles
            : (["teacher", "student"] as RoleId[])
          ).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <select
          aria-label="筛选账号状态"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">全部状态</option>
          <option value="true">启用</option>
          <option value="false">停用</option>
        </select>
        {user.role === "bureau" && (
          <Button onClick={() => setSchoolPicker((v) => !v)}>
            {school[0]?.name || "全部学校"}
          </Button>
        )}
        <Button primary type="submit">
          查询
        </Button>
        <Button
          onClick={() => {
            setDraft("");
            setQ("");
            setRole("");
            setStatus("");
            setSchool([]);
            setPage(1);
            setSchoolPicker(false);
          }}
        >
          重置
        </Button>
      </form>
      {schoolPicker && (
        <Picker
          resource="schools"
          label="筛选学校"
          selected={school}
          onChange={(s) => {
            setSchool(s);
            setPage(1);
          }}
        />
      )}
      <RemoteState remote={remote}>
        {remote.data?.items.length ? (
          <GridTable
            headers={[
              "账号",
              "姓名",
              "角色",
              "所属学校",
              "负责班级 / 关联学生",
              "状态",
              "操作",
            ]}
          >
            {remote.data.items.map((row) => (
              <tr key={row.id}>
                <td>{row.account}</td>
                <td>{row.name}</td>
                <td>{ROLE_LABELS[row.role]}</td>
                <td>{row.schoolId ? row.organization : "—"}</td>
                <td>
                  {row.role === "teacher"
                    ? row.classes.map((c) => c.name).join("、") || "未绑定班级"
                    : row.role === "student"
                      ? `${row.studentName} · ${row.studentNo}`
                      : "—"}
                </td>
                <td>
                  <Badge>{row.active ? "启用" : "停用"}</Badge>
                </td>
                <td>
                  <div className="settings-row-actions">
                    <button onClick={() => onEdit(row)}>编辑</button>
                    <button
                      disabled={row.id === user.id && row.active}
                      onClick={() => onAction(row, "status")}
                    >
                      {row.active ? "停用" : "启用"}
                    </button>
                    <button onClick={() => onAction(row, "reset")}>
                      重置密码
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </GridTable>
        ) : (
          <p className="settings-empty">暂无匹配账号</p>
        )}
        {remote.data && (
          <Pager page={page} total={remote.data.total} onChange={setPage} />
        )}
      </RemoteState>
    </Panel>
  );
}
const schoolSections = [
  { key: "schools", label: "学校列表" },
  { key: "regions", label: "行政区划" },
  { key: "types", label: "学校类型" },
  { key: "stages", label: "学段管理" },
] as const;
type SchoolSection = (typeof schoolSections)[number]["key"];
function currentSchoolSection(): SchoolSection {
  const key = new URLSearchParams(location.hash.split("?")[1] || "").get("section");
  return schoolSections.find((item) => item.key === key)?.key || "schools";
}

function SchoolCatalogView({
  section,
  revision,
  onSchools,
}: {
  section: Exclude<SchoolSection, "schools">;
  revision: number;
  onSchools: (filters: { regionId?: string; stage?: string; schoolType?: string }) => void;
}) {
  const remote = useRemote(settings.schoolCatalog, String(revision));
  return (
    <RemoteState remote={remote}>
      {remote.data && (section === "types" ? (
        <>
          <p className="settings-note">
            按当前授权范围统计学校办学性质，共 {remote.data.totalSchools} 所学校，其中 {remote.data.schoolTypes.unclassified} 所未录入类型。教育局可通过导入学校补充或更新类型。
          </p>
          {remote.data.schoolTypes.items.length ? (
            <GridTable headers={["学校类型", "学校数", "在校学生数", "操作"]}>
              {remote.data.schoolTypes.items.map((row) => (
                <tr key={row.name}>
                  <td>{row.name || "未录入"}</td><td>{row.schools} 所</td><td>{row.students} 人</td>
                  <td><Button small onClick={() => onSchools({ schoolType: row.name || "未录入" })}>查看学校</Button></td>
                </tr>
              ))}
            </GridTable>
          ) : <p className="settings-empty">暂无学校类型记录</p>}
          <div className="settings-pager"><Button small onClick={() => onSchools({})}>查看全部学校</Button></div>
        </>
      ) : section === "regions" ? (
        <>
          <p className="settings-note">展示当前授权范围所属行政区及学校、学生数量。</p>
          <GridTable headers={["行政区名称", "学校数", "在校学生数", "操作"]}>
            {remote.data.regions.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td><td>{row.schools} 所</td><td>{row.students} 人</td>
                <td><Button small onClick={() => onSchools({ regionId: row.id })}>查看学校</Button></td>
              </tr>
            ))}
          </GridTable>
          {!remote.data.regions.length && <p className="settings-empty">暂无行政区划记录</p>}
        </>
      ) : (
        <>
          <p className="settings-note">按学校已录入的学段统计；多学段学校按完整学段组合单列，学生数为这些学校的当前在校人数。</p>
          {remote.data.stages.length ? (
            <GridTable headers={["学校学段", "学校数", "在校学生数", "操作"]}>
              {remote.data.stages.map((row) => (
                <tr key={row.name}>
                  <td>{row.name || "未录入学段"}</td><td>{row.schools} 所</td><td>{row.students} 人</td>
                  <td>{row.name ? <Button small onClick={() => onSchools({ stage: row.name })}>查看学校</Button> : "—"}</td>
                </tr>
              ))}
            </GridTable>
          ) : <p className="settings-empty">暂无学段记录</p>}
        </>
      ))}
    </RemoteState>
  );
}

function Schools({
  revision,
  onView,
  onImport,
  user,
}: {
  revision: number;
  onView: (row: LiveRow) => void;
  onImport: () => void;
  user: UserIdentity;
}) {
  const [section, setSection] = useState(currentSchoolSection);
  const changeSection = (value: SchoolSection) => {
    setSection(value);
    setMenuId(null);
    const params = new URLSearchParams(location.hash.split("?")[1] || "");
    params.set("tab", "schools");
    if (value === "schools") params.delete("section");
    else params.set("section", value);
    location.hash = `${user.role}/settings?${params}`;
  };
  useEffect(() => {
    const update = () => {
      setSection(currentSchoolSection());
      setMenuId(null);
    };
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  const [draft, setDraft] = useState(""),
    [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [regionId, setRegionId] = useState(""),
    [stage, setStage] = useState(""),
    [schoolType, setSchoolType] = useState(""),
    [stageExact, setStageExact] = useState(false),
    [menuId, setMenuId] = useState<string | null>(null),
    [districtName, setDistrictName] = useState(
      user.role === "bureau" ? user.organization : "所属行政区",
    );
  const query = { page, size: 20, q, regionId, stage, schoolType, stageMatch: stageExact ? "exact" : "contains" };
  const remote = useRemote(
    () => live.list<LiveRow>("schools", query),
    JSON.stringify({ ...query, revision }),
  );
  useEffect(() => {
    const district = remote.data?.items[0]?.district;
    if (district) setDistrictName(String(district));
  }, [remote.data]);
  useEffect(() => {
    if (!menuId) return;
    const close = (event: MouseEvent) => {
      if (!(event.target as Element).closest(".school-more")) setMenuId(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuId(null);
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", escape);
    };
  }, [menuId]);
  return (
    <section
      className="panel school-management-panel"
      aria-labelledby="school-management-title"
    >
      <div className="school-management-heading">
        <h2 id="school-management-title">
          {user.role === "bureau" ? "学校/行政区划管理" : "学校信息管理"}
        </h2>
        <div className="school-management-tools">
          <div
            className="school-section-tabs"
            role="tablist"
            aria-label="学校管理分类"
          >
            {schoolSections.map((item, index) => (
              <button
                key={item.key}
                id={`school-section-${item.key}`}
                type="button"
                role="tab"
                aria-selected={section === item.key}
                aria-controls="school-section-panel"
                tabIndex={section === item.key ? 0 : -1}
                className={section === item.key ? "active" : ""}
                onClick={() => changeSection(item.key)}
                onKeyDown={(event) => {
                  const next = event.key === "ArrowRight" ? (index + 1) % schoolSections.length
                    : event.key === "ArrowLeft" ? (index + schoolSections.length - 1) % schoolSections.length
                    : event.key === "Home" ? 0 : event.key === "End" ? schoolSections.length - 1 : -1;
                  if (next < 0) return;
                  event.preventDefault();
                  changeSection(schoolSections[next].key);
                  document.getElementById(`school-section-${schoolSections[next].key}`)?.focus();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          {section === "types" && user.role === "bureau" && (
            <Button primary small icon="Plus" onClick={onImport}>导入学校</Button>
          )}
          {section === "schools" && <form
            className="school-management-filters"
            onSubmit={(event) => {
              event.preventDefault();
              setQ(draft.trim());
              setPage(1);
              setMenuId(null);
            }}
          >
            <label className="school-search">
              <Icon name="Search" size={15} />
              <input
                aria-label="搜索学校名称"
                placeholder="搜索学校名称、学校编码…"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              {draft && (
                <button
                  type="button"
                  aria-label="清空学校搜索"
                  onClick={() => {
                    setDraft("");
                    setQ("");
                    setPage(1);
                  }}
                >
                  <Icon name="X" size={13} />
                </button>
              )}
            </label>
            <select
              aria-label="筛选行政区"
              value={regionId}
              onChange={(event) => {
                setRegionId(event.target.value);
                setPage(1);
              }}
            >
              <option value="">全部行政区</option>
              <option value={user.regionId}>{districtName}</option>
            </select>
            <select
              aria-label="筛选学校类型"
              value={schoolType}
              onChange={(event) => {
                setSchoolType(event.target.value);
                setPage(1);
                setMenuId(null);
              }}
            >
              <option value="">全部学校类型</option>
              {[...SCHOOL_TYPES, "未录入"].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <select
              aria-label="筛选学段"
              value={stage}
              onChange={(event) => {
                setStage(event.target.value);
                setStageExact(false);
                setPage(1);
              }}
            >
              <option value="">全部学段</option>
              {["小学", "初中", "高中"].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
              {stage && !["小学", "初中", "高中"].includes(stage) && <option value={stage}>{stage}</option>}
            </select>
            <Button small type="submit">
              查询
            </Button>
            {user.role === "bureau" && (
              <Button primary small icon="Plus" onClick={onImport}>
                导入学校
              </Button>
            )}
          </form>}
        </div>
      </div>
      <div id="school-section-panel" role="tabpanel" aria-labelledby={`school-section-${section}`} tabIndex={0}>
      {section === "schools" ? <RemoteState remote={remote}>
        {remote.data?.items.length ? (
          <div className="table-scroll school-table-scroll">
            <table className="settings-table school-management-table">
              <colgroup>
                <col className="school-col-index" />
                <col className="school-col-name" />
                <col />
                <col />
                <col />
                <col />
                <col />
                <col className="school-col-actions" />
              </colgroup>
              <thead>
                <tr>
                  {[
                    "序号",
                    "学校名称",
                    "所属行政区",
                    "学校类型",
                    "学段",
                    "在校学生数",
                    "状态",
                    "操作",
                  ].map((header) => (
                    <th key={header}>{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {remote.data.items.map((row, index) => (
                  <tr key={row.id}>
                    <td>{(page - 1) * 20 + index + 1}</td>
                    <td>{row.name}</td>
                    <td>{String(row.district || "—")}</td>
                    <td>{String(row.type || "未录入")}</td>
                    <td>{String(row.stage || "—")}</td>
                    <td>{String(row.students ?? "—")}</td>
                    <td>
                      <Badge>{String(row.status || "—")}</Badge>
                    </td>
                    <td>
                      <div className="school-row-actions">
                        <button disabled title="暂不支持在线编辑学校">
                          编辑
                        </button>
                        <i />
                        <button onClick={() => onView(row)}>查看</button>
                        <i />
                        <div className="school-more">
                          <button
                            aria-label={`更多 ${row.name}`}
                            aria-expanded={menuId === row.id}
                            onClick={() =>
                              setMenuId(menuId === row.id ? null : row.id)
                            }
                          >
                            更多
                            <Icon name="ChevronDown" size={12} />
                          </button>
                          {menuId === row.id && (
                            <div className="school-more-menu">
                              <button
                                onClick={() => {
                                  setMenuId(null);
                                  onView(row);
                                }}
                              >
                                学校详情
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="settings-empty">暂无学校记录</p>
        )}
        {remote.data && (
          <Pager
            page={page}
            total={remote.data.total}
            onChange={(value) => {
              setPage(value);
              setMenuId(null);
            }}
          />
        )}
      </RemoteState> : <SchoolCatalogView
        section={section}
        revision={revision}
        onSchools={(filters) => {
          setDraft("");
          setQ("");
          setPage(1);
          setRegionId(filters.regionId || "");
          setStage(filters.stage || "");
          setSchoolType(filters.schoolType || "");
          setStageExact(!!filters.stage);
          changeSection("schools");
        }}
      />}
      </div>
    </section>
  );
}
function SchoolDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const remote = useRemote(() => live.detail<LiveRow>("schools", id), id);
  return (
    <Dialog title="学校详情" onClose={onClose}>
      <div className="modal-body">
        <RemoteState remote={remote}>
          {remote.data && (
            <dl className="settings-detail">
              <dt>学校名称</dt>
              <dd>{remote.data.name}</dd>
              <dt>学校编码</dt>
              <dd>{String(remote.data.code)}</dd>
              <dt>所属行政区</dt>
              <dd>{String(remote.data.district || "—")}</dd>
              <dt>学校类型</dt>
              <dd>{String(remote.data.type || "未录入")}</dd>
              <dt>在校学生数</dt>
              <dd>{String(remote.data.students ?? "—")}</dd>
              <dt>学段</dt>
              <dd>{String(remote.data.stage || "—")}</dd>
            </dl>
          )}
        </RemoteState>
      </div>
      <div className="modal-footer">
        <Button onClick={onClose}>关闭</Button>
      </div>
    </Dialog>
  );
}
function Audit({ revision, user }: { revision: number; user: UserIdentity }) {
  const [draft, setDraft] = useState(""),
    [q, setQ] = useState(""),
    [page, setPage] = useState(1);
  const remote = useRemote(
    () => live.list<AuditRow>("audit-logs", { page, size: 20, q }),
    JSON.stringify({ page, q, revision }),
  );
  return (
    <Panel title="已完成操作">
      <p className="settings-note">
        {user.role === "bureau" ? "本区域" : "本校"}
        操作人产生的已提交记录，按实际操作时间倒序显示。
      </p>
      <form
        className="settings-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(draft);
          setPage(1);
        }}
      >
        <input
          aria-label="搜索操作人或动作"
          placeholder="操作人、账号或动作代码…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button primary type="submit">
          查询
        </Button>
        <Button
          onClick={() => {
            setDraft("");
            setQ("");
            setPage(1);
          }}
        >
          重置
        </Button>
      </form>
      <RemoteState remote={remote}>
        {remote.data?.items.length ? (
          <GridTable headers={["操作人", "动作", "对象标识", "操作时间"]}>
            {remote.data.items.map((row) => (
              <tr key={row.id}>
                <td>{row.actorName}</td>
                <td>
                  {actionLabels[row.action] || row.action}
                  <small className="settings-action-code">{row.action}</small>
                </td>
                <td className="settings-id">{row.targetId || "—"}</td>
                <td>
                  {new Date(row.createdAt).toLocaleString("zh-CN", {
                    hour12: false,
                  })}
                </td>
              </tr>
            ))}
          </GridTable>
        ) : (
          <p className="settings-empty">暂无已完成操作</p>
        )}
        {remote.data && (
          <Pager page={page} total={remote.data.total} onChange={setPage} />
        )}
      </RemoteState>
    </Panel>
  );
}
function SchoolImport({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (text: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<ImportPreview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const run = async (commit = false) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (commit && preview) {
        await live.commitImport(preview.batchId);
        onSuccess(`已导入 ${preview.count} 所学校`);
      } else if (file) setPreview(await live.previewImport("schools", file));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title="导入学校" busy={busy} onClose={onClose}>
      <div className="modal-body">
        <p className="settings-note">{SCHOOL_IMPORT_HELP}</p>
        <label className="settings-password">
          CSV / XLSX 文件
          <input
            type="file"
            accept=".csv,.xlsx"
            disabled={busy}
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              setPreview(null);
              setError("");
            }}
          />
        </label>
        <div className="settings-import-actions">
          <Button
            disabled={busy}
            onClick={() => {
              void live
                .template("schools")
                .catch((err) => setError(errorText(err)));
            }}
          >
            下载模板
          </Button>
          <Button primary disabled={busy || !file} onClick={() => void run()}>
            预览校验
          </Button>
        </div>
        {preview && (
          <>
            <p>
              共 {preview.count} 行，
              {preview.errors.length
                ? `${preview.errors.length} 项错误`
                : "校验通过"}
            </p>
            {preview.errors.length ? (
              <GridTable headers={["行", "列", "问题"]}>
                {preview.errors.map((r, i) => (
                  <tr key={i}>
                    <td>{r.row}</td>
                    <td>{SCHOOL_IMPORT_LABELS[r.column] || r.column}</td>
                    <td>{r.message}</td>
                  </tr>
                ))}
              </GridTable>
            ) : (
              <GridTable headers={Object.keys(preview.preview[0] || {}).map((key) => SCHOOL_IMPORT_LABELS[key] || key)}>
                {preview.preview.map((row, i) => (
                  <tr key={i}>
                    {Object.values(row).map((v, j) => (
                      <td key={j}>{v}</td>
                    ))}
                  </tr>
                ))}
              </GridTable>
            )}
          </>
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
        {preview && !preview.errors.length && (
          <Button primary disabled={busy} onClick={() => void run(true)}>
            {busy ? "提交中…" : "确认导入"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}

type Modal =
  | { kind: "create" }
  | { kind: "edit" | "reset" | "status"; row: AccountRow }
  | { kind: "school"; id: string }
  | { kind: "import" };
const tabNames = ["账号管理", "角色说明", "学校管理", "操作审计"];
const tabKeys = ["accounts", "roles", "schools", "audit"];
function currentTab() {
  const key =
    new URLSearchParams(location.hash.split("?")[1] || "").get("tab") ||
    "accounts";
  return tabNames[tabKeys.indexOf(key)] || tabNames[0];
}
export default function Settings({
  user,
  onLogout,
  onUserChange,
}: {
  user: UserIdentity;
  onLogout: () => void;
  onUserChange: (user: UserIdentity) => void;
}) {
  const [tab, setTab] = useState(currentTab),
    [modal, setModal] = useState<Modal | null>(null),
    [revision, setRevision] = useState(0),
    [toast, setToast] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const update = () => {
      setTab(currentTab());
      setModal(null);
    };
    addEventListener("hashchange", update);
    return () => {
      removeEventListener("hashchange", update);
      clearTimeout(timer.current);
    };
  }, []);
  const summary = useRemote(settings.summary, String(revision));
  const success = (text: string, selfLogout = false) => {
    setModal(null);
    setRevision((v) => v + 1);
    setToast(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 4000);
    if (selfLogout) onLogout();
    else if (modal?.kind === "edit" && modal.row.id === user.id) {
      void auth.me().then((identity) => {
        if (identity) onUserChange(identity);
      });
    }
  };
  return (
    <div className="settings-content">
      <div className="page-title">
        <div className="title-main">
          <Icon name="Settings" size={38} />
          <div>
            <h1>系统设置</h1>
            <p>
              管理{user.role === "bureau" ? "本区域" : "本校"}
              账号、学校信息与操作记录
            </p>
          </div>
        </div>
        <div className="title-actions">
          <Button icon="RefreshCw" onClick={() => setRevision((v) => v + 1)}>
            刷新数据
          </Button>
          <Button
            primary
            icon="Plus"
            onClick={() => setModal({ kind: "create" })}
          >
            新增账号
          </Button>
        </div>
      </div>
      <Tabs
        items={tabNames}
        value={tab}
        onChange={(name) => {
          location.hash = `${user.role}/settings?tab=${tabKeys[tabNames.indexOf(name)]}`;
        }}
      />
      <RemoteState remote={summary}>
        {summary.data && (
          <Metrics
            items={[
              {
                label: "账号总数",
                value: String(summary.data.total),
                unit: "个",
                icon: "Users",
                color: "blue",
              },
              {
                label: "已启用账号",
                value: String(summary.data.active),
                unit: "个",
                icon: "CircleCheck",
                color: "green",
              },
              {
                label: "已停用账号",
                value: String(summary.data.inactive),
                unit: "个",
                icon: "Lock",
                color: "orange",
              },
              {
                label: user.role === "bureau" ? "所属区域学校" : "所属学校",
                value: String(summary.data.schools),
                unit: "所",
                icon: "School",
                color: "purple",
              },
            ].map((r) => ({ ...r, foot: "当前授权管理范围" }))}
          />
        )}
      </RemoteState>
      {tab === "账号管理" && (
        <Accounts
          user={user}
          revision={revision}
          onEdit={(row) => setModal({ kind: "edit", row })}
          onAction={(row, kind) => setModal({ kind, row })}
        />
      )}
      {tab === "角色说明" && (
        <Panel title="四类固定角色">
          <p className="settings-note">
            权限由服务端按角色及区域、学校、班级、学生归属校验。
            {user.role === "school"
              ? "本页仅可管理本校教师和学生账号。"
              : "本页可管理本区域四类账号。"}
          </p>
          <div className="settings-roles">
            {roles.map((role) => (
              <article key={role}>
                <span className="role-icon blue">
                  <Icon
                    name={
                      role === "student"
                        ? "GraduationCap"
                        : role === "school"
                          ? "School"
                          : role === "teacher"
                            ? "Users"
                            : "ShieldCheck"
                    }
                    size={26}
                  />
                </span>
                <h3>{ROLE_LABELS[role]}</h3>
                <p>{descriptions[role]}</p>
                <b>
                  {user.role === "school" &&
                  !["teacher", "student"].includes(role)
                    ? "不在账号管理范围"
                    : summary.data
                      ? `${summary.data.roles[role].total} 个账号 · ${summary.data.roles[role].active} 个启用`
                      : "正在加载账号数量…"}
                </b>
              </article>
            ))}
          </div>
        </Panel>
      )}
      {tab === "学校管理" && (
        <Schools
          user={user}
          revision={revision}
          onView={(row) => setModal({ kind: "school", id: row.id })}
          onImport={() => setModal({ kind: "import" })}
        />
      )}
      {tab === "操作审计" && <Audit user={user} revision={revision} />}
      {modal?.kind === "create" && (
        <AccountForm
          user={user}
          onClose={() => setModal(null)}
          onSuccess={success}
        />
      )}
      {modal?.kind === "edit" && (
        <AccountForm
          user={user}
          row={modal.row}
          onClose={() => setModal(null)}
          onSuccess={success}
        />
      )}
      {(modal?.kind === "reset" || modal?.kind === "status") && (
        <AccountAction
          user={user}
          row={modal.row}
          kind={modal.kind}
          onClose={() => setModal(null)}
          onSuccess={success}
        />
      )}
      {modal?.kind === "school" && (
        <SchoolDetail id={modal.id} onClose={() => setModal(null)} />
      )}
      {modal?.kind === "import" && (
        <SchoolImport onClose={() => setModal(null)} onSuccess={success} />
      )}
      {toast && (
        <div className="toast" role="status">
          <Icon name="CircleCheck" />
          {toast}
        </div>
      )}
    </div>
  );
}
