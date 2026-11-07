import { useCallback, useEffect, useRef, useState } from "react";
import {
  navigation,
  pageMeta,
  metrics,
  notices,
  schools,
} from "./data/mock";
import type { PageId, RecordRow } from "./data/mock";
import { api, downloadCsv, dashboardMetrics, cohortSummary, schoolNames } from "./services/api";
import type { Resource, Filters as FilterValues } from "./services/api";
import {
  Icon,
  Button,
  Select,
  SearchBox,
  Metrics,
  Tabs,
  Badge,
  Table,
} from "./components/ui";
import Filters from "./components/Filters";
import Dashboard from "./pages/Dashboard";
import Collection from "./pages/Collection";
import Waves from "./pages/Waves";
import Indicators from "./pages/Indicators";
import Students from "./pages/Students";
import Analysis from "./pages/Analysis";
import Intervention from "./pages/Intervention";
import Governance from "./pages/Governance";
const pageResource: Partial<Record<PageId, Resource>> = {
  dashboard: "risks",
  analysis: "schools",
  collection: "tasks",
  waves: "waves",
  indicators: "indicators",
  students: "students",
  intervention: "risks",
  governance: "metadata",
};
const pages = {
  dashboard: Dashboard,
  collection: Collection,
  waves: Waves,
  indicators: Indicators,
  students: Students,
  analysis: Analysis,
  intervention: Intervention,
  governance: Governance,
};
const validPage = (hash: string): PageId =>
  navigation.some((n) => n.id === hash) ? (hash as PageId) : "dashboard";
type ModalState = { action: string; row?: RecordRow };
export default function BureauApp({ onLogout }: {onLogout: () => void}) {
  const [page, setPage] = useState<PageId>(() =>
      validPage(location.hash.replace(/^#(?:bureau\/)?/, "").split('?')[0]),
    ),
    [rows, setRows] = useState<RecordRow[]>([]),
    [pupils, setPupils] = useState<RecordRow[]>([]),
    [summary, setSummary] = useState(metrics.dashboard),
    [filters, setFilters] = useState<FilterValues>({}),
    [revision, setRevision] = useState(0),
    [loading, setLoading] = useState(false),
    [loadError, setLoadError] = useState(""),
    [modal, setModal] = useState<ModalState | null>(null),
    [toast, setToast] = useState(""),
    [search, setSearch] = useState(""),
    [mobileMenu, setMobileMenu] = useState(false),
    [notifications, setNotifications] = useState(false),
    [account, setAccount] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const showToast = useCallback((text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  }, []);
  useEffect(() => {
    const handler = () => {
      setPage(validPage(location.hash.replace(/^#(?:bureau\/)?/, "").split('?')[0]));
      setFilters(Object.fromEntries(new URLSearchParams(location.search)));
      history.replaceState(null, "", location.pathname + location.hash);
      setMobileMenu(false);
      setSearch("");
      setModal(null);
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", handler);
    return () => removeEventListener("hashchange", handler);
  }, []);
  const lastQuery = useRef("");
  useEffect(() => {
    let cancelled = false;
    const resource = pageResource[page];
    const query = page + JSON.stringify(filters);
    if (lastQuery.current !== query) setRows([]);
    lastQuery.current = query;
    if (!resource) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    Promise.all([api.overview(resource, filters), api.list("students", Object.fromEntries(Object.entries(filters).filter(([key])=>["school","stage","grade","class","wave","year","search"].includes(key))))]).then(([data,cohort]) => {
      if (!cancelled) {
        setRows(data.rows);
        setPupils(cohort);
        setSummary(page === "dashboard" ? dashboardMetrics(data.rows,cohort) : data.metrics);
        setLoading(false);
      }
    }).catch((error: unknown) => {if(!cancelled){setLoading(false);setLoadError(error instanceof Error ? error.message : "数据加载失败");}});
    return () => {
      cancelled = true;
    };
  }, [page, filters, revision]);
  const navigate = (id: string, nextFilters?: FilterValues, recordId?:string) => {
    if (nextFilters) history.replaceState(null, "", `?${new URLSearchParams(nextFilters)}${location.hash}`);
    location.hash = `bureau/${id}${recordId?`?record=${encodeURIComponent(recordId)}`:''}`;
    setNotifications(false);
    setAccount(false);
  };
  const exportRows = () => rows;
  const onAction = (action: string, row?: RecordRow) => {
    if (/导出/.test(action)) {
      downloadCsv(pageMeta[page].title, page==='analysis'&&row?.stage?cohortSummary(pupils.filter(p=>p.stage===row.stage)):exportRows());
      showToast("已导出当前数据（CSV，可使用 Excel 打开）");
      return;
    }
    if (action === "下载图表") {
      const chart = document.querySelector("main svg.chart-svg");
      if (chart) {
        const svg = chart.cloneNode(true) as SVGElement;
        svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        const style = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "style",
        );
        style.textContent =
          'text{font-family:Arial,"Microsoft YaHei",sans-serif;font-size:12px;fill:#384f82}.grid-line{stroke:#e0e9f5;stroke-width:1}.axis-line{stroke:#a6b9d9;fill:none}';
        svg.prepend(style);
        const url = URL.createObjectURL(
          new Blob([new XMLSerializer().serializeToString(svg)], {
            type: "image/svg+xml",
          }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "发展指数图表.svg";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast("图表已导出为 SVG");
      }
      return;
    }
    setModal({ action, row });
  };
  const currentMeta = pageMeta[page],
    Page = pages[page === "settings" ? "dashboard" : page];
  return (
    <div className={`app page-${page}`}>
      <header className="app-header">
        <button
          className="mobile-toggle icon-button"
          aria-label="展开菜单"
          onClick={() => setMobileMenu(!mobileMenu)}
        >
          <Icon name="Menu" size={24} />
        </button>
        <a href="#bureau/dashboard" className="brand">
          <img src="/assets/brand/product-logo.png" alt="平台标志" />
          <span>学生核心素养发展监测平台</span>
        </a>
        <div className="header-role">
          <span>当前角色：</span>
          <b>教育局管理员</b>
          <Icon name="ChevronDown" size={14} />
        </div>
        <button
          className="region-switch"
          onClick={() => setModal({ action: "管理区域" })}
        >
          <Icon name="MapPin" size={20} />
          <b>杭州市 西湖区</b>
          <Icon name="ChevronDown" size={14} />
        </button>
        <div className="header-spacer" />
        <div className="global-search">
          <SearchBox
            placeholder="搜索学校、学生或功能..."
            value={search}
            onChange={setSearch}
          />
          {search && (
            <div className="search-results">
              {navigation
                .filter((n) =>
                  (n.label + pageMeta[n.id].title).includes(search),
                )
                .map((n) => (
                  <button key={n.id} onClick={() => navigate(n.id)}>
                    <Icon name={n.icon} />
                    {n.label}
                    <Icon name="ChevronRight" size={14} />
                  </button>
                ))}
              <button
                onClick={() => {
                  history.replaceState(
                    null,
                    "",
                    `?search=${encodeURIComponent(search)}${location.hash}`,
                  );
                  navigate("students");
                  setFilters({ search });
                }}
              >
                搜索学生「{search}」<Icon name="ArrowRight" size={14} />
              </button>
            </div>
          )}
        </div>
        <div className="header-notification">
          <button
            className="icon-button"
            aria-label="消息通知 12 条"
            onClick={() => setNotifications(!notifications)}
          >
            <Icon name="Bell" size={25} />
            <span>12</span>
          </button>
          {notifications && (
            <div className="header-popover">
              <h3>
                消息通知 <Badge>12 条未读</Badge>
              </h3>
              {notices.map((n, i) => (
                <button
                  key={n}
                  onClick={() => {
                    onAction("查看", {
                      id: `n${i}`,
                      name: n,
                      status: "已发布",
                    });
                    setNotifications(false);
                  }}
                >
                  <Icon name="Bell" size={15} />
                  {n}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="account">
          <button onClick={() => setAccount(!account)}>
            <img src="/assets/avatar.png" alt="张建国头像" />
            <span>
              <b>张建国</b>
              <small>西湖区教育局</small>
            </span>
            <Icon name="ChevronDown" size={14} />
          </button>
          {account && (
            <div className="header-popover">
              <h3>张建国</h3>
              <p>教育局管理员 · 西湖区教育局</p>
              <button onClick={() => navigate("settings")}>
                <Icon name="Settings" />
                个人与系统设置
              </button>
              <button onClick={onLogout}><Icon name="LogOut" />退出登录</button>
            </div>
          )}
        </div>
      </header>
      <aside
        className={`sidebar ${mobileMenu ? "open" : ""}`}
        aria-label="主导航"
      >
        <nav>
          {navigation.map((n) => (
            <a
              key={n.id}
              href={`#bureau/${n.id}`}
              className={page === n.id ? "active" : ""}
              aria-current={page === n.id ? "page" : undefined}
            >
              <Icon name={n.icon} size={24} />
              <span>{n.label}</span>
            </a>
          ))}
        </nav>
      </aside>
      {mobileMenu && (
        <button
          className="sidebar-backdrop"
          aria-label="关闭菜单"
          onClick={() => setMobileMenu(false)}
        />
      )}
      <main aria-busy={loading}>
        <div className="page-title">
          <div className="title-main">
            {currentMeta.icon && <Icon name={currentMeta.icon} size={38} />}
            <div>
              <h1>{currentMeta.title}</h1>
              <p>{currentMeta.subtitle}</p>
            </div>
          </div>
          <div className="title-actions">
            {
              !["collection", "waves"].includes(page) && (
                <>
                  <span>数据更新时间：2024-11-20 10:30</span>
                  {page !== "indicators" && (
                    <Button
                      icon="Download"
                      onClick={() => onAction("导出报告")}
                    >
                      {page === "governance" ? "导出页面" : "导出报告"}
                    </Button>
                  )}
                </>
              )
            }
          </div>
        </div>
        {
          <Filters
            key={`filters-${page}-${JSON.stringify(filters)}`}
            initialValues={filters}
            page={page}
            onApply={(v) => {
              setFilters(v);
              showToast(
                Object.values(v).some(Boolean)
                  ? "筛选条件已应用"
                  : "已显示全部数据",
              );
            }}
          />
        }
        {!loading && !["analysis","indicators"].includes(page) && <Metrics items={pageResource[page] ? summary : metrics[page]} />}
        {loadError ? <div className="role-error" role="alert">{loadError}<Button onClick={()=>setRevision(v=>v+1)}>重试</Button></div> : loading && !rows.length ? (
          <div className="loading">
            <span />
            正在加载数据...
          </div>
        ) : (
          <Page
            key={`page-${page}`}
            rows={rows}
            pupils={pupils}
            filters={filters}
            onAction={onAction}
            targetId={new URLSearchParams(location.hash.split('?')[1]||'').get('record')||undefined}
            onNavigate={navigate}
            onRefresh={() => setRevision(r => r + 1)}
          />
        )}
      </main>
      {toast && (
        <div className="toast" role="status">
          <Icon name="CircleCheck" size={20} />
          {toast}
        </div>
      )}
      {modal && (
        <ActionDialog
          state={modal}
          page={page}
          rows={rows}
          pupils={pupils}
          onClose={() => setModal(null)}
          onSave={async (row) => {
            const resource =
              modal.action === "处理质量问题"
                ? "issues"
                : modal.action.includes("学校")
                  ? "schools"
                  : pageResource[page];
            if (resource) {
              await api.save(resource, row);
              setRevision((v) => v + 1);
            }
            setModal(null);
            showToast("已保存");
          }}
        />
      )}
    </div>
  );
}
function ActionDialog({
  pupils,
  state,
  page,
  rows,
  onClose,
  onSave,
}: {
  pupils: RecordRow[];
  state: ModalState;
  page: PageId;
  rows: RecordRow[];
  onClose: () => void;
  onSave: (r: RecordRow) => Promise<void>;
}) {
  const { action, row } = state;
  const reportPupils=pupils.filter(p=>(!row?.schoolId||p.schoolId===row.schoolId)&&(!row?.stage||String(row.stage).includes(String(p.stage))));
  const editing = /新建|新增|编辑|复制|处理|记录/.test(action);
  const publishing = /发布|分配|批量修复/.test(action);
  const importing = /导入/.test(action);
  const report = /报告|分析/.test(action);
  const logs = /日志/.test(action);
  const [name, setName] = useState(row?.name || ""),
    [status, setStatus] = useState(row?.status || "进行中"),
    [type, setType] = useState(row?.type || "常规监测"),
    [owner, setOwner] = useState(row?.owner || "张建国"),
    [note, setNote] = useState(""),
    [selected, setSelected] = useState(row?.id || rows[0]?.id || ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [importRows, setImportRows] = useState<RecordRow[]>([]),
    [fileName, setFileName] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const old = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const els = dialogRef.current?.querySelectorAll<HTMLElement>(
          'button,input,select,textarea,[tabindex="0"]',
        );
        if (!els?.length) return;
        const first = els[0],
          last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      old?.focus();
    };
  }, [onClose]);
  const submit = async () => {
    setBusy(true);
    try {
      if (importing) {
        for (const item of importRows)
          await api.save(
            action.includes("学校")
              ? "schools"
              : pageResource[page] || "metadata",
            item,
          );
        await onSave(importRows[importRows.length - 1]);
        return;
      }
      if (publishing) {
        const r = rows.find((r) => r.id === selected);
        await onSave({
          ...r,
          id: r?.id || `mock-${Date.now()}`,
          name: r?.name || action,
          status: "进行中",
        });
        return;
      }
      await onSave({
        ...row,
        id: action.startsWith("复制") || !row ? `mock-${Date.now()}` : row.id,
        name,
        status: action === "处理质量问题" ? "已解决" : status,
        type,
        owner,
        note,
        progress: row?.progress || 0,
        date: row?.date || "2024-11-20 ~ 2024-12-20",
        stage: row?.stage || "小学 · 初中 · 高中",
        version: row?.version || "v1.0",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请重试");
      setBusy(false);
    }
  };
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <div className="modal-heading">
          <h2 id="dialog-title">{action}</h2>
          <button
            className="icon-button"
            aria-label="关闭弹窗"
            onClick={onClose}
          >
            <Icon name="X" size={23} />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="modal-body">
            {editing ? (
              <>
                <p className="modal-note">
                  当前为 mock 演示环境，修改仅影响本次演示数据。
                </p>
                <label className="form-field">
                  <b>
                    名称 <em>*</em>
                  </b>
                  <input
                    autoFocus
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="请输入名称"
                  />
                </label>
                <div className="form-grid">
                  <label className="form-field">
                    <b>类型</b>
                    <Select
                      options={[
                        ...new Set([
                          type,
                          "常规监测",
                          "学业监测",
                          "专项监测",
                          "问卷调查",
                          "数据上报",
                          "测试数据",
                        ]),
                      ]}
                      value={type}
                      onChange={setType}
                    />
                  </label>
                  <label className="form-field">
                    <b>状态</b>
                    <Select
                      options={[
                        "进行中",
                        "已完成",
                        "启用",
                        "试运行",
                        "跟踪中",
                        "方案已制定",
                        "已解决",
                      ]}
                      value={status}
                      onChange={setStatus}
                    />
                  </label>
                </div>
                <label className="form-field">
                  <b>负责人</b>
                  <input
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  <b>说明</b>
                  <textarea
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="填写相关说明、处理方法或支持措施"
                  />
                </label>
              </>
            ) : importing ? (
              <>
                <p>
                  上传 Excel 或 CSV 文件，首行使用
                  name（名称）、type（类型）、owner（负责人）、status（状态）列名。
                </p>
                <label className="upload-zone">
                  <Icon name="Upload" size={36} />
                  <b>{fileName || "点击选择 Excel / CSV 文件"}</b>
                  <input
                    aria-label="选择导入文件"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setFileName(file.name);
                      setError("");
                      try {
                        const XLSX = await import("xlsx");
                        const workbook = XLSX.read(await file.arrayBuffer(), {
                          type: "array",
                        });
                        const parsed = XLSX.utils.sheet_to_json<
                          Record<string, string>
                        >(workbook.Sheets[workbook.SheetNames[0]]);
                        const items = parsed.map((r, i) => ({
                          ...r,
                          id: r.id || `import-${Date.now()}-${i}`,
                          name: r.name || r["名称"] || "",
                          status: r.status || "进行中",
                        }));
                        if (items.some((r) => !r.name) || !items.length)
                          throw new Error();
                        setImportRows(items);
                      } catch {
                        setError(
                          "无法读取有效数据，请确认文件包含 name 或“名称”列。",
                        );
                        setImportRows([]);
                      }
                    }}
                  />
                </label>
                {importRows.length > 0 && (
                  <p className="positive">
                    已读取 {importRows.length} 条记录，确认后导入。
                  </p>
                )}
                <Button
                  onClick={() =>
                    downloadCsv("导入模板", [
                      {
                        id: "示例编号",
                        name: "示例任务",
                        type: "问卷调查",
                        owner: "张建国",
                        status: "进行中",
                      },
                    ])
                  }
                  icon="Download"
                >
                  下载 CSV 模板
                </Button>
              </>
            ) : publishing ? (
              <>
                <p>选择需要{action}的记录，确认后更新本地模拟数据。</p>
                <label className="form-field">
                  <b>选择记录</b>
                  <select
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    {rows.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!rows.length && <p>当前模块暂无待操作记录。</p>}
              </>
            ) : logs ? (
              <Table
                columns={[
                  { key: "date", title: "时间" },
                  { key: "name", title: "操作内容" },
                  { key: "owner", title: "操作人" },
                  {
                    key: "status",
                    title: "结果",
                    render: (r) => <Badge>{r.status}</Badge>,
                  },
                ]}
                rows={[
                  "更新监测数据配置",
                  "完成数据质量校验",
                  "发布学生监测波次",
                  "导出区域分析报告",
                ].map((name, i) => ({
                  id: `l${i}`,
                  name,
                  date: `2024-11-${20 - i} 10:28`,
                  owner: "张建国",
                  status: "成功",
                }))}
              />
            ) : report ? (
              <>
                <div className="report-modal">
                  <Badge>已生成 · Mock</Badge>
                  <h2>{row?.name || "2024年秋季区域学生发展监测分析报告"}</h2>
                  <p>监测波次：2024年秋季（第2次）　统计范围：杭州市西湖区</p>
                  <div className="report-numbers">
                    <div>
                      <b>{reportPupils.length}</b>覆盖学生
                    </div>
                    <div>
                      <b>{cohortSummary(reportPupils).length}</b>学校数量
                    </div>
                    <div>
                      <b>{reportPupils.length?(reportPupils.reduce((n,p)=>n+Number(p.score),0)/reportPupils.length).toFixed(1):'—'}</b>平均发展指数
                    </div>
                  </div>
                  <h3>综合评价</h3>
                  <p>
                    当前样本平均发展指数较上次变化 {reportPupils.length?(reportPupils.reduce((n,p)=>n+Number(p.score)-Number(p.previous),0)/reportPupils.length).toFixed(1):'—'} 分，重点关注学生 {reportPupils.filter(p=>p.risk==='重点关注').length} 人。
                  </p>
                  <h3>改进建议</h3>
                  <p>
                    加强重点关注学校的分层支持，跟踪风险学生的心理健康与学习动力，并结合校情建立持续反馈机制。
                  </p>
                  <p className="muted">
                    本报告使用固定模拟数据，不代表真实监测结果。
                  </p>
                </div>
              </>
            ) : action === "管理区域" ? (
              <>
                <h3>杭州市 · 西湖区</h3>
                <p>
                  当前管理员管理范围为西湖区，共 102
                  所学校。其他区域将在接入真实账户权限后提供。
                </p>
              </>
            ) : (
              <>
                <h2 className="modal-record-title">{row?.name || action}</h2>
                <dl className="record-details">
                  {Object.entries(
                    row || {
                      scope: "杭州市西湖区",
                      wave: "2024年秋季监测（第2次）",
                      status: "已完成",
                      updated: "2024-11-20 10:30",
                    },
                  )
                    .filter(([k]) => k !== "name")
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt>
                          {{
                            id: "编号",
                            school: "学校",
                            stage: "学段",
                            grade: "年级",
                            status: "状态",
                            risk: "风险等级",
                            type: "类型",
                            owner: "负责人",
                            date: "时间范围",
                            progress: "完成率",
                            score: "发展指数",
                            scope: "统计范围",
                            wave: "监测波次",
                            updated: "更新时间",
                            note: "说明",
                            version: "版本",
                            count: "数量",
                            dimension: "所属维度",
                            frequency: "采集频率",
                            scale: "测量等级",
                            label: "中文名称",
                            source: "数据来源",
                            missing: "缺失代码",
                          }[k] || k}
                        </dt>
                        <dd>{String(v ?? "—")}</dd>
                      </div>
                    ))}
                </dl>
                <div className="detail-info">
                  <Icon name="Info" size={18} />
                  <p>
                    当前为教育局管理员演示数据。该记录可用于查看页面交互，实际结果以服务端接入后的数据为准。
                  </p>
                </div>
              </>
            )}
            {error && (
              <p role="alert" className="negative">
                {error}
              </p>
            )}
          </div>
          <div className="modal-footer">
            <Button onClick={onClose}>
              {editing || publishing || importing ? "取消" : "关闭"}
            </Button>
            {report && (
              <Button
                primary
                icon="Download"
                onClick={() =>
                  downloadCsv(
                    "区域分析报告",
                    cohortSummary(reportPupils),
                  )
                }
              >
                导出报告数据
              </Button>
            )}
            {(editing || publishing || importing) && (
              <Button
                primary
                type="submit"
                disabled={
                  busy ||
                  (importing && !importRows.length) ||
                  (publishing && !rows.length)
                }
              >
                {busy
                  ? "保存中..."
                  : importing
                    ? "确认导入"
                    : publishing
                      ? "确认"
                      : "保存"}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
