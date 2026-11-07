import { useEffect, useRef, useState } from "react";
import { Badge, Button, Icon, Metrics, Panel, Tabs } from "../components/ui";
import { indicators } from "../services/indicators";
import type {
  Config,
  ConfigInput,
  Entity,
  IndicatorVersion,
  Publication,
  Snapshot,
} from "../services/indicators";
import type { UserIdentity } from "../services/auth";
import { Dialog, GridTable, Pager, RemoteState, useRemote } from "./Settings";
import {
  errorText,
  Field,
  ImportDialog,
  Picker,
  StageField,
} from "./IndicatorWidgets";
import { IndicatorHelp, IndicatorHelpLabel } from "./IndicatorHelp";
import "../indicators.css";
const entities: Record<Entity, string> = {
  indicators: "指标",
  "indicator-themes": "主题",
  "indicator-dimensions": "维度",
  "indicator-tools": "工具",
};
const themeAppearance: Record<string, [string, string]> = {
  学业能力: ["GraduationCap", "blue"],
  社会情感: ["Heart", "red"],
  身心健康: ["ShieldCheck", "green"],
  社会责任: ["Users", "green"],
  学习动力: ["ChartNoAxesColumn", "blue"],
  发展背景: ["Grid2X2", "purple"],
};
const blank: ConfigInput = {
  code: "",
  name: "",
  status: "试运行",
  category: "核心指标",
  themeId: null,
  dimensionId: null,
  toolId: null,
  stages: ["小学", "初中", "高中"],
  ownerId: null,
  department: "",
  measurement: "",
  frequency: "每学期",
  definition: "",
  source: "",
  scoringNote: "",
  usage: "",
  dataType: "number",
  lower: "0",
  upper: "100",
  direction: "positive",
  weight: "1",
  options: [],
  toolType: "标准化量表",
  questionCount: 0,
  note: "",
};
function inputFrom(row?: Config): ConfigInput {
  if (!row) return { ...blank, stages: [...blank.stages], options: [] };
  const {
    id,
    version,
    updatedAt,
    themeName,
    dimensionName,
    toolName,
    ownerName,
    ...cfg
  } = row;
  void id;
  void version;
  void updatedAt;
  void themeName;
  void dimensionName;
  void toolName;
  void ownerName;
  return Object.fromEntries(
    Object.keys(blank).map((k) => [k, cfg[k as keyof ConfigInput]]),
  ) as ConfigInput;
}
type Modal =
  | { kind: "form"; entity: Entity; row?: Config }
  | { kind: "detail"; entity: Entity; row: Config }
  | { kind: "catalog"; entity: Entity }
  | { kind: "publish" }
  | { kind: "versions" }
  | { kind: "import" };
const emptyQuery = {
  q: "",
  themeId: "",
  dimensionId: "",
  stage: "",
  status: "",
  department: "",
  category: "",
};
export default function IndicatorManagement({ user }: { user: UserIdentity }) {
  const [draft, setDraft] = useState(emptyQuery),
    [query, setQuery] = useState(emptyQuery),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState(""),
    [modal, setModal] = useState<Modal | null>(null),
    [notice, setNotice] = useState(""),
    [extraFiltersOpen, setExtraFiltersOpen] = useState(false);
  const extraFilterCount = Number(Boolean(draft.q.trim())) + Number(Boolean(draft.dimensionId));
  const remote = useRemote(
    () => indicators.list("indicators", { ...query, page, size: 20 }),
    JSON.stringify({ query, page, revision }),
  );
  const summary = useRemote(
    () => indicators.summary(query),
    JSON.stringify({ query, revision }),
  );
  const tools = useRemote(
    () => indicators.list("indicator-tools", { page: 1, size: 4 }),
    `tools:${revision}`,
  );
  const themes = useRemote(
    () => indicators.list("indicator-themes", { page: 1, size: 6 }),
    `themes:${revision}`,
  );
  const current =
    remote.data?.items.find((r) => r.id === selected) || remote.data?.items[0];
  const refresh = (text = "已保存") => {
    setRevision((v) => v + 1);
    setNotice(text);
  };
  const change = (key: keyof typeof draft, value: string) =>
    setDraft((v) => ({ ...v, [key]: value }));
  return (
    <div className="settings-content indicator-content">
      <div className="page-title">
        <div className="title-main">
          <Icon name="Box" size={36} />
          <div>
            <h1><IndicatorHelpLabel label="指标体系管理" topic="workflow" /></h1>
            <p>统一维护区域学生发展监测指标、量表工具与主题维度配置</p>
          </div>
        </div>
      </div>
      <form
        className="indicator-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(draft);
          setPage(1);
          setSelected("");
        }}
      >
        <Picker
          label="指标主题"
          value={draft.themeId || null}
          queryKey="filter-theme"
          fetcher={(q, p) =>
            indicators.list("indicator-themes", { q, page: p, size: 20 })
          }
          onChange={(id) =>
            setDraft((v) => ({ ...v, themeId: id || "", dimensionId: "" }))
          }
          nullable
        />
        <Field label="学段">
          <select
            aria-label="学段筛选"
            value={draft.stage}
            onChange={(e) => change("stage", e.target.value)}
          >
            <option value="">全部</option>
            {["小学", "初中", "高中"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="状态">
          <select
            aria-label="状态筛选"
            value={draft.status}
            onChange={(e) => change("status", e.target.value)}
          >
            <option value="">全部</option>
            {["试运行", "启用", "停用"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="责任部门">
          <input
            aria-label="责任部门筛选"
            value={draft.department}
            onChange={(e) => change("department", e.target.value)}
            placeholder="部门名称"
          />
        </Field>
        <div className="indicator-filter-actions">
        <IndicatorHelp topic="filters" />
        <Button primary type="submit">
          查询
        </Button>
        <Button
          onClick={() => {
            setDraft(emptyQuery);
            setQuery(emptyQuery);
            setPage(1);
            setSelected("");
            setExtraFiltersOpen(false);
          }}
        >
          重置
        </Button>
        <button type="button" className="indicator-filter-toggle"
          aria-expanded={extraFiltersOpen} aria-controls="indicator-extra-filters"
          onClick={() => setExtraFiltersOpen(v => !v)}>
          {extraFiltersOpen ? "收起筛选" : "更多筛选"}
          {extraFilterCount > 0 && <span>{extraFilterCount}</span>}
          <Icon name={extraFiltersOpen ? "ChevronUp" : "ChevronDown"} size={14} />
        </button>
        </div>
        <div id="indicator-extra-filters" className="indicator-filter-extra" hidden={!extraFiltersOpen}>
          <Field label="指标搜索">
            <input
              aria-label="指标搜索"
              placeholder="名称或编码"
              value={draft.q}
              onChange={(e) => change("q", e.target.value)}
            />
          </Field>
          <Picker
            key={draft.themeId}
            label="指标维度"
            value={draft.dimensionId || null}
            queryKey={`filter-dimension:${draft.themeId}`}
            fetcher={(q, p) =>
              indicators.list("indicator-dimensions", {
                q,
                page: p,
                size: 20,
                themeId: draft.themeId,
              })
            }
            onChange={(id) => change("dimensionId", id || "")}
            nullable
          />
        </div>
      </form>
      <div className="indicator-help-summary"><IndicatorHelpLabel label="配置概览" topic="summary" /></div>
      <RemoteState remote={summary}>
        {summary.data && (
          <Metrics
            items={[
              {
                label: "筛选指标总数",
                value: String(summary.data.total),
                icon: "Box",
                color: "blue",
                unit: "个",
                foot: "完整筛选结果",
              },
              {
                label: "筛选核心指标数",
                value: String(summary.data.core),
                icon: "Star",
                color: "green",
                unit: "个",
                foot: "完整筛选结果",
              },
              {
                label: "区域工具总数",
                value: String(summary.data.tools),
                icon: "FileText",
                color: "purple",
                unit: "个",
                foot: "工具目录登记数",
              },
              {
                label: "本月更新指标",
                value: String(summary.data.monthlyUpdated),
                icon: "RefreshCw",
                color: "orange",
                unit: "项",
                foot: "上海时区 · 筛选范围去重",
              },
              {
                label: "区域启用主题数",
                value: String(summary.data.themes),
                icon: "Layers",
                color: "blue",
                unit: "个",
                foot: "本区域主题配置",
              },
            ]}
          />
        )}
      </RemoteState>
      {notice && (
        <div className="indicator-notice" role="status">
          {notice}
          <button aria-label="关闭提示" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      )}
      <div className="indicator-real-layout">
        <div className="stack">
          <Panel
            title={<IndicatorHelpLabel label="指标库" topic="library" />}
            className="indicator-real-library"
            actions={
              <div className="indicator-toolbar">
                <IndicatorHelp topic="create"><Button
                  primary
                  small
                  icon="Plus"
                  onClick={() =>
                    setModal({ kind: "form", entity: "indicators" })
                  }
                >
                  新增指标
                </Button></IndicatorHelp>
                <IndicatorHelp topic="import"><Button
                  small
                  icon="Upload"
                  onClick={() => setModal({ kind: "import" })}
                >
                  批量导入
                </Button></IndicatorHelp>
                <IndicatorHelp topic="publish"><Button
                  small
                  icon="Send"
                  onClick={() => setModal({ kind: "publish" })}
                >
                  版本发布
                </Button></IndicatorHelp>
                <IndicatorHelp topic="export"><Button
                  small
                  icon="Download"
                  onClick={async () => {
                    try {
                      await indicators.export(query);
                      refresh("已导出完整筛选指标");
                    } catch (e) {
                      setNotice(errorText(e));
                    }
                  }}
                >
                  导出指标
                </Button></IndicatorHelp>
                <IndicatorHelp topic="history"><Button
                  small
                  icon="FileClock"
                  onClick={() => setModal({ kind: "versions" })}
                >
                  版本历史
                </Button></IndicatorHelp>
              </div>
            }
          >
            <div className="indicator-category-row"><Tabs
              items={["全部指标", "核心指标", "诊断指标", "背景变量"]}
              value={query.category || "全部指标"}
              onChange={(v) => {
                setQuery((q) => ({
                  ...q,
                  category: v === "全部指标" ? "" : v,
                }));
                setDraft((q) => ({
                  ...q,
                  category: v === "全部指标" ? "" : v,
                }));
                setPage(1);
                setSelected("");
              }}
            /><IndicatorHelp topic="categories" /></div>
            <RemoteState remote={remote}>
              <GridTable
                headers={[
                  "指标编码",
                  "指标名称",
                  "所属维度",
                  "采集方式",
                  "适用学段",
                  "采集频率",
                  "责任人",
                  "状态",
                  "操作",
                ]}
              >
                {remote.data?.items.map((r) => (
                  <tr
                    key={r.id}
                    className={current?.id === r.id ? "selected" : ""}
                    onClick={() => setSelected(r.id)}
                  >
                    <td><span className="indicator-cell-text" title={r.code}>{r.code}</span></td>
                    <td>
                      <button
                        type="button"
                        className="indicator-link indicator-cell-text indicator-name-button"
                        title={r.name}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelected(r.id);
                        }}
                      >
                        {r.name}
                      </button>
                    </td>
                    <td><span className="indicator-cell-text" title={r.dimensionName}>{r.dimensionName || "—"}</span></td>
                    <td><span className="indicator-cell-text" title={r.measurement}>{r.measurement || "—"}</span></td>
                    <td><span className="indicator-cell-text" title={r.stages.join("、")}>{r.stages.join("、")}</span></td>
                    <td><span className="indicator-cell-text" title={r.frequency}>{r.frequency || "—"}</span></td>
                    <td><span className="indicator-cell-text" title={r.ownerName}>{r.ownerName || "—"}</span></td>
                    <td>
                      <Badge>{r.status}</Badge>
                    </td>
                    <td>
                      <div className="indicator-row-actions">
                        <button
                          onClick={() =>
                            setModal({
                              kind: "form",
                              entity: "indicators",
                              row: r,
                            })
                          }
                        >
                          编辑
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </GridTable>
              {!remote.data?.items.length && (
                <p className="settings-empty">暂无匹配指标</p>
              )}
              <Pager
                page={page}
                total={remote.data?.total || 0}
                onChange={setPage}
              />
            </RemoteState>
          </Panel>
          <div className="indicator-real-bottom">
            <Panel
              title={<IndicatorHelpLabel label="量表 / 工具管理" topic="tools" />}
              className="indicator-tools-preview"
              actions={
                <button className="indicator-more" aria-label="管理工具" title="更多工具"
                  onClick={() => setModal({ kind: "catalog", entity: "indicator-tools" })}>
                  更多 <Icon name="ChevronRight" size={14} />
                </button>
              }
            >
              <RemoteState remote={tools}>
                <GridTable headers={["工具名称", "工具类型", "适用年级", "题目数量", "状态", "操作"]}>
                  {tools.data?.items.map((r) => (
                    <tr key={r.id}>
                      <td><span className="indicator-cell-text" title={r.name}>{r.name}</span></td>
                      <td><span className="indicator-cell-text" title={r.toolType}>{r.toolType}</span></td>
                      <td><span className="indicator-cell-text" title={r.stages.join("、")}>{r.stages.join("、")}</span></td>
                      <td title="工具目录声明题数">{r.questionCount}</td>
                      <td><Badge>{r.status}</Badge></td>
                      <td>
                        <div className="indicator-row-actions">
                          <button onClick={() => setModal({ kind: "detail", entity: "indicator-tools", row: r })}>查看</button>
                          <button onClick={() => setModal({ kind: "form", entity: "indicator-tools", row: r })}>编辑</button>
                          <button aria-label={`更多工具操作：${r.name}`} title="更多工具操作"
                            onClick={() => setModal({ kind: "catalog", entity: "indicator-tools" })}>···</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </GridTable>
                {!tools.data?.items.length && <p className="settings-empty">暂无工具登记</p>}
              </RemoteState>
            </Panel>
            <Panel
              title={<IndicatorHelpLabel label="主题维度配置" topic="themes" />}
              className="indicator-themes-preview"
              actions={
                <button className="indicator-more" aria-label="管理主题／维度" title="更多主题与维度"
                  onClick={() => setModal({ kind: "catalog", entity: "indicator-themes" })}>
                  更多 <Icon name="ChevronRight" size={14} />
                </button>
              }
            >
              <RemoteState remote={themes}>
                <GridTable headers={["主题名称", "包含维度", "指标数量", "状态", "操作"]}>
                  {themes.data?.items.map((r) => {
                    const [icon, color] = themeAppearance[r.name] || ["Layers", "blue"];
                    return (
                      <tr key={r.id}>
                        <td><span className="indicator-theme-name"><Icon name={icon} size={18} className={color} /><span className="indicator-cell-text" title={r.name}>{r.name}</span></span></td>
                        <td>{r.dimensionCount ?? "—"}{r.dimensionCount != null ? "个维度" : ""}</td>
                        <td>{r.indicatorCount ?? "—"}</td>
                        <td><Badge>{r.status}</Badge></td>
                        <td>
                          <div className="indicator-row-actions">
                            <button onClick={() => setModal({ kind: "detail", entity: "indicator-themes", row: r })}>查看</button>
                            <button onClick={() => setModal({ kind: "form", entity: "indicator-themes", row: r })}>编辑</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </GridTable>
                {!themes.data?.items.length && <p className="settings-empty">暂无主题配置</p>}
              </RemoteState>
            </Panel>
          </div>
        </div>
        <Panel
          title={<IndicatorHelpLabel label="指标详情" topic="detail" />}
          className="indicator-real-detail"
          actions={
            current && (
              <Button
                primary
                small
                icon="Pencil"
                onClick={() =>
                  setModal({ kind: "form", entity: "indicators", row: current })
                }
              >
                编辑
              </Button>
            )
          }
        >
          {current ? (
            <>
              <div className="indicator-detail-name">
                <h2>{current.name}</h2>
                <Badge>{current.status === "启用" ? "已启用" : current.status}</Badge>
              </div>
              <p className="muted">
                指标编码：{current.code} · 配置版本 {current.version}
              </p>
              {[
                ["指标定义", current.definition, "FileText"],
                ["数据来源", current.source, "Database"],
                [
                  "计分规则",
                  (current.category === "背景变量"
                    ? `背景变量 · ${{ number: "数值", text: "短文本", enum: "单选枚举" }[current.dataType] || current.dataType} · 不参与计分`
                    : `原值 ${current.lower}–${current.upper}，${current.direction === "negative" ? "反向" : "正向"}标准化；${current.category === "核心指标" ? `权重 ${current.weight}` : "仅诊断，不计综合分"}`) +
                    (current.scoringNote ? `\n${current.scoringNote}` : ""),
                  "ChartLine",
                ],
                [
                  "适用范围",
                  `${current.stages.join("、")}\n${current.themeName} / ${current.dimensionName}\n工具：${current.toolName || "未关联"}\n责任部门：${current.department || "未登记"}`,
                  "GraduationCap",
                ],
                ["使用场景", current.usage, "Grid2X2"],
              ].map(([label, text, icon]) => (
                <div className="indicator-definition" key={label}>
                  <Icon name={icon} size={23} />
                  <div>
                    <h3>{label}</h3>
                    <p>{text || "—"}</p>
                  </div>
                </div>
              ))}
              <p className="settings-note">
                修改配置仅影响下次版本发布，已绑定波次保持原口径。最后更新：
                {new Date(current.updatedAt + "Z").toLocaleString("zh-CN")}
              </p>
            </>
          ) : (
            <p className="settings-empty">请选择一个指标</p>
          )}
        </Panel>
      </div>
      {modal?.kind === "detail" && (
        <ConfigDetails entity={modal.entity} row={modal.row} onClose={() => setModal(null)}
          onEdit={() => setModal({ kind: "form", entity: modal.entity, row: modal.row })} />
      )}
      {modal?.kind === "form" && (
        <ConfigForm
          key={`${modal.entity}:${modal.row?.id || "new"}`}
          entity={modal.entity}
          row={modal.row}
          onClose={() => setModal(null)}
          onSuccess={() => {
            setModal(null);
            refresh();
          }}
        />
      )}
      {modal?.kind === "catalog" && (
        <CatalogueDialog
          entity={modal.entity}
          onClose={() => setModal(null)}
          onSuccess={() => refresh()}
        />
      )}
      {modal?.kind === "publish" && (
        <PublicationDialog
          revision={summary.data?.revision}
          onClose={() => setModal(null)}
          onSuccess={() => {
            setModal(null);
            refresh("指标版本已发布");
          }}
        />
      )}
      {modal?.kind === "versions" && (
        <VersionDialog onClose={() => setModal(null)} />
      )}
      {modal?.kind === "import" && (
        <ImportDialog
          kind="indicators"
          onClose={() => setModal(null)}
          onSuccess={() => refresh("指标配置已导入")}
        />
      )}
      <span className="indicator-scope-note">
        管理范围：{user.organization}
      </span>
    </div>
  );
}

function ConfigDetails({ entity, row, onClose, onEdit }: {
  entity: Entity;
  row: Config;
  onClose: () => void;
  onEdit: () => void;
}) {
  const fields = entity === "indicator-tools"
    ? [["工具类型", row.toolType], ["适用年级", row.stages.join("、")], ["题目数量", `${row.questionCount}（目录声明题数）`]]
    : [["包含维度", `${row.dimensionCount ?? "—"}个维度`], ["指标数量", String(row.indicatorCount ?? "—")], ["综合权重", row.weight]];
  return (
    <Dialog title={`${entities[entity]}详情`} onClose={onClose}>
      <div className="modal-body indicator-catalogue-detail">
        <div className="indicator-help-guide"><IndicatorHelpLabel label="使用说明" topic={entity === "indicator-tools" ? "tools" : "themes"} /></div>
        <div className="indicator-detail-name"><h2>{row.name}</h2><Badge>{row.status}</Badge></div>
        <dl>
          {[["编码", row.code], ...fields, ["配置版本", String(row.version)], ["说明", row.note || "—"]].map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        <p className="settings-note">当前配置仅影响后续发布，已发布版本保持原口径。</p>
      </div>
      <div className="modal-footer"><Button onClick={onClose}>关闭</Button><Button primary icon="Pencil" onClick={onEdit}>编辑</Button></div>
    </Dialog>
  );
}

function ConfigForm({
  entity,
  row,
  onClose,
  onSuccess,
}: {
  entity: Entity;
  row?: Config;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [cfg, setCfg] = useState(() => inputFrom(row)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [options, setOptions] = useState(row?.options.join("\n") || "");
  const change = <K extends keyof ConfigInput>(key: K, value: ConfigInput[K]) =>
    setCfg((v) => ({ ...v, [key]: value }));
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = {
        ...cfg,
        options:
          cfg.dataType === "enum"
            ? options.split("\n").filter((v) => v.trim())
            : [],
      };
      await (row
        ? indicators.edit(entity, row, body)
        : indicators.create(entity, body));
      onSuccess();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={`${row ? "查看／编辑" : "新增"}${entities[entity]}`}
      busy={busy}
      onClose={onClose}
    >
      <form
        className={`indicator-config-form${entity === "indicators" ? " indicator-config-form-wide" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="modal-body">
        <div className="indicator-help-guide"><IndicatorHelpLabel label="填写说明" topic={entity === "indicators" ? "indicatorForm" : entity === "indicator-themes" ? "themeForm" : entity === "indicator-dimensions" ? "dimensions" : "tools"} /></div>
          <fieldset className="indicator-fields" disabled={busy}>
            <div className="indicator-form-grid">
              <h3 className="indicator-form-section-title">基本信息</h3>
              <Field label="编码">
                <input
                  aria-label="配置编码"
                  required
                  maxLength={50}
                  disabled={!!row}
                  value={cfg.code}
                  onChange={(e) => change("code", e.target.value)}
                />
              </Field>
              <Field label="名称">
                <input
                  aria-label="配置名称"
                  required
                  maxLength={120}
                  value={cfg.name}
                  onChange={(e) => change("name", e.target.value)}
                />
              </Field>
              <Field label="状态">
                <select
                  aria-label="配置状态"
                  value={cfg.status}
                  onChange={(e) => change("status", e.target.value)}
                >
                  {["试运行", "启用", "停用"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
              {entity === "indicators" && (
                <>
                  <Field label="分类">
                    <select
                      aria-label="指标分类"
                      value={cfg.category}
                      onChange={(e) =>
                        setCfg((v) => ({
                          ...v,
                          category: e.target.value,
                          dataType: "number",
                        }))
                      }
                    >
                      {["核心指标", "诊断指标", "背景变量"].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </Field>
                  <Picker
                    label="所属主题"
                    value={cfg.themeId}
                    name={row?.themeName}
                    queryKey="form-theme"
                    fetcher={(q, p) =>
                      indicators.list("indicator-themes", {
                        q,
                        page: p,
                        size: 20,
                      })
                    }
                    onChange={(id) =>
                      setCfg((v) => ({ ...v, themeId: id, dimensionId: null }))
                    }
                  />
                  <Picker
                    key={cfg.themeId}
                    label="所属维度"
                    value={cfg.dimensionId}
                    name={row?.dimensionName}
                    queryKey={`form-dimension:${cfg.themeId}`}
                    fetcher={(q, p) =>
                      indicators.list("indicator-dimensions", {
                        q,
                        page: p,
                        size: 20,
                        themeId: cfg.themeId || "",
                      })
                    }
                    onChange={(id) => change("dimensionId", id)}
                  />
                  <div className="indicator-form-full-row">
                    <StageField value={cfg.stages} onChange={(v) => change("stages", v)} />
                  </div>
                  <h3 className="indicator-form-section-title">采集配置</h3>
                  <Picker
                    label="负责人"
                    value={cfg.ownerId}
                    name={row?.ownerName}
                    queryKey="form-owner"
                    fetcher={(q, p) =>
                      indicators.owners({ q, page: p, size: 20 })
                    }
                    onChange={(id) => change("ownerId", id)}
                  />
                  <Field label="责任部门">
                    <input
                      aria-label="责任部门"
                      maxLength={120}
                      value={cfg.department}
                      onChange={(e) => change("department", e.target.value)}
                    />
                  </Field>
                  <Field label="采集方式">
                    <input
                      aria-label="采集方式"
                      value={cfg.measurement}
                      onChange={(e) => change("measurement", e.target.value)}
                    />
                  </Field>
                  <Field label="采集频率">
                    <input
                      aria-label="采集频率"
                      value={cfg.frequency}
                      onChange={(e) => change("frequency", e.target.value)}
                    />
                  </Field>
                  <Picker
                    label="关联工具"
                    value={cfg.toolId}
                    name={row?.toolName}
                    queryKey="form-tool"
                    nullable
                    fetcher={(q, p) =>
                      indicators.list("indicator-tools", {
                        q,
                        page: p,
                        size: 20,
                      })
                    }
                    onChange={(id) => change("toolId", id)}
                  />
                  <h3 className="indicator-form-section-title">计分规则</h3>
                  {cfg.category === "背景变量" && (
                    <Field label="数据类型">
                      <select
                        aria-label="数据类型"
                        value={cfg.dataType}
                        onChange={(e) => change("dataType", e.target.value)}
                      >
                        <option value="number">数值</option>
                        <option value="text">短文本</option>
                        <option value="enum">单选枚举</option>
                      </select>
                    </Field>
                  )}
                  {cfg.dataType === "number" && (
                    <>
                      <Field label="原值下界">
                        <input
                          aria-label="原值下界"
                          required
                          type="number"
                          step="any"
                          value={cfg.lower}
                          onChange={(e) => change("lower", e.target.value)}
                        />
                      </Field>
                      <Field label="原值上界">
                        <input
                          aria-label="原值上界"
                          required
                          type="number"
                          step="any"
                          value={cfg.upper}
                          onChange={(e) => change("upper", e.target.value)}
                        />
                      </Field>
                      {cfg.category !== "背景变量" && (
                        <Field label="改善方向">
                          <select
                            aria-label="改善方向"
                            value={cfg.direction}
                            onChange={(e) =>
                              change("direction", e.target.value)
                            }
                          >
                            <option value="positive">正向（越高越好）</option>
                            <option value="negative">反向（越低越好）</option>
                          </select>
                        </Field>
                      )}
                    </>
                  )}
                  {cfg.category === "核心指标" && (
                    <Field label="核心权重">
                      <input
                        aria-label="核心权重"
                        type="number"
                        required
                        min="0.000001"
                        step="any"
                        value={cfg.weight}
                        onChange={(e) => change("weight", e.target.value)}
                      />
                    </Field>
                  )}
                </>
              )}
              {entity === "indicator-dimensions" && (
                <Picker
                  label="所属主题"
                  value={cfg.themeId}
                  name={row?.themeName}
                  queryKey="dimension-theme"
                  fetcher={(q, p) =>
                    indicators.list("indicator-themes", {
                      q,
                      page: p,
                      size: 20,
                    })
                  }
                  onChange={(id) => change("themeId", id)}
                />
              )}
              {entity === "indicator-themes" && (
                <Field label="综合权重">
                  <input
                    aria-label="综合权重"
                    type="number"
                    required
                    step="any"
                    min="0.000001"
                    value={cfg.weight}
                    onChange={(e) => change("weight", e.target.value)}
                  />
                </Field>
              )}
              {entity === "indicator-tools" && (
                <>
                  <Field label="工具类型">
                    <input
                      aria-label="工具类型"
                      value={cfg.toolType}
                      onChange={(e) => change("toolType", e.target.value)}
                    />
                  </Field>
                  <Field label="声明题目数量">
                    <input
                      aria-label="声明题目数量"
                      type="number"
                      required
                      min="0"
                      max="100000"
                      value={cfg.questionCount}
                      onChange={(e) =>
                        change("questionCount", Number(e.target.value))
                      }
                    />
                  </Field>
                </>
              )}
            </div>
            {entity === "indicator-tools" && (
              <StageField
                value={cfg.stages}
                onChange={(v) => change("stages", v)}
              />
            )}
            <div className="indicator-form-text">
              <h3 className="indicator-form-section-title">{entity === "indicators" ? "定义与说明" : "补充说明"}</h3>
              {entity === "indicators" ? (
                <>
                  {cfg.dataType === "enum" && (
                    <Field label="枚举选项（每行一个）">
                      <textarea
                        aria-label="枚举选项"
                        required
                        value={options}
                        onChange={(e) => setOptions(e.target.value)}
                      />
                    </Field>
                  )}
                  {(
                    ["definition", "source", "scoringNote", "usage"] as const
                  ).map((key, i) => (
                    <Field
                      key={key}
                      label={
                        ["指标定义", "数据来源", "计分说明", "使用场景"][i]
                      }
                    >
                      <textarea
                        aria-label={
                          ["指标定义", "数据来源", "计分说明", "使用场景"][i]
                        }
                        maxLength={
                          key === "source" || key === "usage" ? 2000 : 4000
                        }
                        value={cfg[key]}
                        onChange={(e) => change(key, e.target.value)}
                      />
                    </Field>
                  ))}
                </>
              ) : (
                <Field label="说明">
                  <textarea
                    aria-label="配置说明"
                    maxLength={4000}
                    value={cfg.note}
                    onChange={(e) => change("note", e.target.value)}
                  />
                </Field>
              )}
            </div>
          </fieldset>
          {entity === "indicators" && <div className="indicator-help-guide"><IndicatorHelpLabel label="权重与缺失值" topic="scores" /></div>}
          <p className="settings-note">
            {row
              ? "修改当前配置，不影响已发布版本。编码固定。"
              : "新建默认试运行；只有启用配置进入发布版本。"}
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
          <Button primary type="submit" disabled={busy}>
            {busy ? "保存中…" : "保存配置"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function CatalogueDialog({
  entity,
  onClose,
  onSuccess,
}: {
  entity: Entity;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [tab, setTab] = useState(entity),
    [page, setPage] = useState(1),
    [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [revision, setRevision] = useState(0),
    [form, setForm] = useState<{ row?: Config } | null>(null);
  const remote = useRemote(
    () => indicators.list(tab, { q: search, page, size: 20 }),
    `${tab}:${search}:${page}:${revision}`,
  );
  if (form)
    return (
      <ConfigForm
        entity={tab}
        row={form.row}
        onClose={() => setForm(null)}
        onSuccess={() => {
          setForm(null);
          setRevision((v) => v + 1);
          onSuccess();
        }}
      />
    );
  return (
    <Dialog
      title={entity === "indicator-tools" ? "量表／工具管理" : "主题／维度管理"}
      onClose={onClose}
    >
      <div className="modal-body indicator-catalogue-body">
        <div className="indicator-help-guide"><IndicatorHelpLabel label="目录使用说明" topic={tab === "indicator-tools" ? "tools" : tab === "indicator-dimensions" ? "dimensions" : "themes"} /></div>
        {entity !== "indicator-tools" && (
          <Tabs
            items={["主题", "维度"]}
            value={tab === "indicator-themes" ? "主题" : "维度"}
            onChange={(v) => {
              setTab(
                v === "主题" ? "indicator-themes" : "indicator-dimensions",
              );
              setPage(1);
            }}
          />
        )}
        <div className="settings-filters">
          <input
            aria-label="配置搜索"
            placeholder="名称或编码"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Button
            onClick={() => {
              setSearch(q);
              setPage(1);
            }}
          >
            搜索
          </Button>
          <Button primary onClick={() => setForm({})}>
            新增{entities[tab]}
          </Button>
        </div>
        <RemoteState remote={remote}>
          <GridTable
            headers={[
              "编码",
              "名称",
              tab === "indicator-tools"
                ? "声明题数"
                : tab === "indicator-themes"
                  ? "综合权重"
                  : "所属主题",
              "状态",
              "版本",
              "操作",
            ]}
          >
            {remote.data?.items.map((r) => (
              <tr key={r.id}>
                <td>{r.code}</td>
                <td>{r.name}</td>
                <td>
                  {tab === "indicator-tools"
                    ? r.questionCount
                    : tab === "indicator-themes"
                      ? r.weight
                      : r.themeName}
                </td>
                <td>
                  <Badge>{r.status}</Badge>
                </td>
                <td>{r.version}</td>
                <td>
                  <button
                    className="indicator-link"
                    onClick={() => setForm({ row: r })}
                  >
                    查看／编辑
                  </button>
                </td>
              </tr>
            ))}
          </GridTable>
          {!remote.data?.items.length && (
            <p className="settings-empty">暂无配置</p>
          )}
          <Pager
            page={page}
            total={remote.data?.total || 0}
            onChange={setPage}
          />
        </RemoteState>
      </div>
      <div className="modal-footer">
        <Button onClick={onClose}>关闭</Button>
      </div>
    </Dialog>
  );
}
function PublicationDialog({
  revision,
  onClose,
  onSuccess,
}: {
  revision?: number;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState<Publication>({
      code: "",
      name: "",
      note: "",
      expectedVersion: revision || 1,
    }),
    [preview, setPreview] = useState<{
      token: string;
      snapshot: Snapshot;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (preview) {
        await indicators.publish(body, preview.token);
        onSuccess();
      } else setPreview(await indicators.preview(body));
    } catch (e) {
      setError(errorText(e));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="发布指标版本" busy={busy} onClose={onClose}>
      <form
        className="indicator-publication-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="modal-body indicator-publication-body">
          <p className="indicator-publication-intro">先预览指标与计分规则，核对无误后再确认发布。</p>
          <fieldset disabled={busy} className="indicator-fields">
            <div className="indicator-form-grid">
              {(["code", "name"] as const).map((key, i) => (
                <Field
                  key={key}
                  label={["版本编码（必填）", "版本名称（必填）"][i]}
                >
                  <input
                    aria-label={["版本编码", "版本名称"][i]}
                    required
                    placeholder={["例如：EDU_2026_V1", "例如：2026学年第一版测评指标"][i]}
                    maxLength={key === "code" ? 50 : 120}
                    value={body[key]}
                    onChange={(e) => {
                      setBody((v) => ({ ...v, [key]: e.target.value }));
                      setPreview(null);
                    }}
                  />
                </Field>
              ))}
            </div>
            <Field label="发布说明（选填）">
              <textarea
                aria-label="发布说明"
                rows={3}
                maxLength={4000}
                placeholder="说明本次采用的指标、计分规则或主要调整，方便后续查阅。"
                value={body.note}
                onChange={(e) => {
                  setBody((v) => ({ ...v, note: e.target.value }));
                  setPreview(null);
                }}
              />
            </Field>
          </fieldset>
          <section className="indicator-publication-scope" aria-label="发布范围与条件">
            <IndicatorHelpLabel label="发布范围与下一步" topic="publish" />
            <ul>
              <li>纳入本区域全部已启用指标，不受当前列表筛选影响。</li>
              <li>至少启用一个核心指标，且关联的主题、维度和工具均已启用。</li>
              <li>发布后版本固定；后续调整需发布新版本，再供波次选择。</li>
            </ul>
          </section>
          <div className="indicator-publication-refresh">
            <div>
              <span>当前指标库修订号：{body.expectedVersion}</span>
              <p>指标配置有变化时刷新，再重新预览；刷新不会启用指标。</p>
            </div>
            <Button
              small
              disabled={busy}
              onClick={async () => {
                if (busy) return;
                setBusy(true);
                try {
                  const s = await indicators.summary({});
                  setBody((v) => ({ ...v, expectedVersion: s.revision }));
                  setPreview(null);
                  setError("");
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              刷新指标库修订号
            </Button>
          </div>
          {preview && <section className="indicator-publication-preview" aria-label="发布预览"><SnapshotView snapshot={preview.snapshot} /></section>}
          {error && (
            <div ref={errorRef} className="settings-error indicator-publication-error" role="alert">
              {error === "至少启用一个核心指标后才能发布" ? (
                <>
                  <strong>暂无可发布的核心指标</strong>
                  <p>当前没有“启用”状态的核心指标，“试运行”和“停用”的指标不会纳入发布。</p>
                  <ol>
                    <li>返回指标库 → 核心指标 → 编辑，将本次需要的指标设为“启用”。</li>
                    <li>确认关联的主题、维度和工具也已启用，再重新预览发布。</li>
                  </ol>
                </>
              ) : error.startsWith("关联配置尚未启用：") || error.endsWith("引用的主题、维度或工具未启用") ? (
                <>
                  <strong>关联配置尚未启用</strong>
                  <p className="indicator-publication-error-details">{error.replace(/^关联配置尚未启用：\n?/, "")}</p>
                  <p>主题、维度请到“主题维度配置”中启用；工具请到“量表 / 工具管理”中启用。保存后重新预览发布。</p>
                </>
              ) : (
                <><strong>本次操作未完成</strong><p>{error}</p></>
              )}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <Button disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button primary disabled={busy} type="submit">
            {busy ? "处理中…" : preview ? "确认发布" : "预览发布"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function SnapshotView({ snapshot }: { snapshot: Snapshot }) {
  return (
    <>
      <p>
        发布范围：{snapshot.indicators.length} 个指标 · {snapshot.themes.length}{" "}
        个主题 · {snapshot.tools.length} 个工具
      </p>
      <GridTable headers={["编码", "指标", "分类", "学段", "计分口径"]}>
        {snapshot.indicators.map((r) => (
          <tr key={r.id}>
            <td>{r.code}</td>
            <td>{r.name}</td>
            <td>{r.category}</td>
            <td>{r.stages.join("、")}</td>
            <td>
              {r.category === "背景变量"
                ? "不计分"
                : `${r.lower}–${r.upper} / ${r.direction === "negative" ? "反向" : "正向"} / 权重${r.weight}`}
            </td>
          </tr>
        ))}
      </GridTable>
    </>
  );
}
function VersionDialog({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState(1),
    [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState<IndicatorVersion | null>(null),
    [error, setError] = useState("");
  const remote = useRemote(
    () => indicators.versions({ page, size: 20, q: search }),
    `versions:${page}:${search}`,
  );
  return (
    <Dialog title="指标版本历史" onClose={onClose}>
      <div className="modal-body indicator-history-body">
        <div className="indicator-help-guide"><IndicatorHelpLabel label="如何查看历史口径" topic="history" /></div>
        <div className="settings-filters">
          <input
            aria-label="版本搜索"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="名称或编码"
          />
          <Button
            onClick={() => {
              setSearch(q);
              setPage(1);
            }}
          >
            搜索
          </Button>
        </div>
        <RemoteState remote={remote}>
          <GridTable
            headers={["版本编码", "名称", "指标数", "发布人", "时间", "操作"]}
          >
            {remote.data?.items.map((r) => (
              <tr key={r.id}>
                <td>{r.code}</td>
                <td>{r.name}</td>
                <td>{r.indicatorCount}</td>
                <td>{r.actor}</td>
                <td>{new Date(r.createdAt + "Z").toLocaleString("zh-CN")}</td>
                <td>
                  <button
                    className="indicator-link"
                    onClick={async () => {
                      try {
                        setSelected(await indicators.version(r.id));
                        setError("");
                      } catch (e) {
                        setError(errorText(e));
                      }
                    }}
                  >
                    查看口径
                  </button>
                </td>
              </tr>
            ))}
          </GridTable>
          {!remote.data?.items.length && (
            <p className="settings-empty">暂无发布版本</p>
          )}
          <Pager
            page={page}
            total={remote.data?.total || 0}
            onChange={setPage}
          />
        </RemoteState>
        {selected?.snapshot && (
          <section>
            <h3>
              {selected.name} · {selected.code}
            </h3>
            <p>{selected.note || "无发布说明"}</p>
            <SnapshotView snapshot={selected.snapshot} />
          </section>
        )}
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="modal-footer">
        <Button onClick={onClose}>关闭</Button>
      </div>
    </Dialog>
  );
}
