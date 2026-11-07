import { IndicatorHelpLabel } from "./IndicatorHelp";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Button, Icon } from "../components/ui";
import { download, request } from "../services/http";
import type { Page } from "../services/http";
import { Dialog, GridTable, Pager, RemoteState, useRemote } from "./Settings";
import type { Result } from "../services/indicators";
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "请求失败，请重试";
export const numberText = (v: number | null | undefined) =>
  v == null ? "—" : String(v);
export function Picker({
  label,
  value,
  name = "",
  fetcher,
  onChange,
  queryKey,
  nullable = false,
}: {
  label: string;
  value: string | null;
  name?: string;
  fetcher: (
    q: string,
    page: number,
  ) => Promise<Page<{ id: string; name: string; code?: string }>>;
  onChange: (id: string | null, name: string) => void;
  queryKey: string;
  nullable?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [chosen, setChosen] = useState({ id: "", name: "" }),
    [position, setPosition] = useState({ top: 0, left: 0, width: 320, maxHeight: 350 });
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const displayName = chosen.id === value ? chosen.name : name;
  const remote = useRemote(
    () =>
      open
        ? fetcher(search, page)
        : Promise.resolve({ items: [], total: 0, page, size: 20 }),
    `${queryKey}:${search}:${page}:${open}`,
  );

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const dialog = trigger.current.closest('[role="dialog"]');
    const bounds = dialog?.getBoundingClientRect();
    const heading = dialog?.querySelector('.modal-heading')?.getBoundingClientRect();
    const footer = dialog?.querySelector('.modal-footer')?.getBoundingClientRect();
    const topEdge = heading?.bottom ?? 12;
    const bottomEdge = footer?.top ?? window.innerHeight - 12;
    const below = Math.max(0, bottomEdge - rect.bottom - 8);
    const above = Math.max(0, rect.top - topEdge - 8);
    const down = below >= Math.min(350, above);
    const maxHeight = Math.min(350, down ? below : above);
    const leftEdge = bounds ? bounds.left + 12 : 12;
    const rightEdge = bounds ? bounds.right - 12 : window.innerWidth - 12;
    const width = Math.min(Math.max(rect.width, 320), rightEdge - leftEdge);
    setPosition({
      top: down ? rect.bottom + 6 : rect.top - maxHeight - 6,
      left: Math.max(leftEdge, Math.min(rect.left, rightEdge - width)),
      width,
      maxHeight,
    });
    input.current?.focus({ preventScroll: true });
  }, [open]);

  // Only the open picker subscribes to global events; native fieldset disabling still applies.
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) setOpen(false);
    };
    const resize = () => setOpen(false);
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (event.isComposing) {
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("scroll", scroll, true);
    document.addEventListener("keydown", escape, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("scroll", scroll, true);
      document.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  useEffect(() => {
    options.current?.scrollTo({ top: 0 });
  }, [search, page]);

  const searchOptions = () => {
    setSearch(q.trim());
    setPage(1);
  };
  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if ((event.key === "Home" || event.key === "End") && event.target === input.current) return;
    const items = Array.from(options.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') || []);
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : index < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1)
      : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    event.preventDefault();
    items[next].focus({ preventScroll: true });
    items[next].scrollIntoView({ block: "nearest" });
  };
  const pages = Math.max(1, Math.ceil((remote.data?.total || 0) / (remote.data?.size || 20)));
  return (
    <div className="indicator-picker" ref={root}>
      <span id={`${id}-label`}>{label}</span>
      <div className="indicator-picker-value">
        <button
          ref={trigger}
          type="button"
          className={`indicator-picker-trigger${value ? " has-value" : ""}`}
          role="combobox"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={`${id}-options`}
          title={value ? displayName || name || "已选择" : `选择${label}`}
          onClick={() => setOpen(!open)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
            }
          }}
        >
          <span id={`${id}-value`}>{value ? displayName || "已选择" : `选择${label}`}</span>
          <Icon name="ChevronDown" size={16} />
        </button>
        {nullable && value && (
          <button
            type="button"
            className="indicator-picker-clear"
            aria-label={`清空${label}`}
            title={`清空${label}`}
            onClick={() => {
              onChange(null, "");
              setChosen({ id: "", name: "" });
              setOpen(false);
              trigger.current?.focus({ preventScroll: true });
            }}
          >
            <Icon name="X" size={14} />
          </button>
        )}
      </div>
      {open && (
        <div className="indicator-picker-list" ref={panel} style={position} onKeyDown={moveFocus}>
          <div className="indicator-picker-search">
            <Icon name="Search" size={16} />
            <input
              ref={input}
              aria-label={`搜索${label}`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  searchOptions();
                }
              }}
              placeholder="名称或编码"
            />
            <Button small onClick={searchOptions}>
              搜索
            </Button>
          </div>
          <div className="indicator-picker-options" ref={options} id={`${id}-options`} role="listbox" aria-label={label} aria-busy={remote.loading}>
            <RemoteState remote={remote}>
              {remote.data?.items.map((item) => (
                <button
                  type="button"
                  role="option"
                  aria-label={item.name}
                  aria-selected={value === item.id}
                  tabIndex={-1}
                  key={item.id}
                  className={`indicator-picker-option${value === item.id ? " selected" : ""}`}
                  title={item.name}
                  onClick={() => {
                    onChange(item.id, item.name);
                    setChosen({ id: item.id, name: item.name });
                    setOpen(false);
                    trigger.current?.focus({ preventScroll: true });
                  }}
                >
                  <span className="indicator-picker-option-text"><span>{item.name}</span>{item.code && item.code !== item.name && <small>{item.code}</small>}</span>
                  <span className="indicator-picker-check">{value === item.id && <Icon name="Check" size={16} />}</span>
                </button>
              ))}
              {!remote.data?.items.length && <p className="settings-empty">{search ? "暂无匹配结果" : "暂无可选项"}</p>}
            </RemoteState>
          </div>
          <div className="indicator-picker-pagination">
            <span>{remote.loading ? "正在加载…" : remote.error ? "加载失败" : `共 ${remote.data?.total || 0} 条`}</span>
            <div>
              <button type="button" aria-label="上一页" disabled={remote.loading || !!remote.error || page <= 1} onClick={() => setPage(page - 1)}><Icon name="ChevronLeft" size={15} /></button>
              <span>{page} / {pages}</span>
              <button type="button" aria-label="下一页" disabled={remote.loading || !!remote.error || page >= pages} onClick={() => setPage(page + 1)}><Icon name="ChevronRight" size={15} /></button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export function StageField({
  value,
  onChange,
}: {
  value: string[];
  onChange: (value: string[]) => void;
}) {
  return (
    <div className="indicator-stages">
      <span>适用学段</span>
      {["小学", "初中", "高中"].map((s) => (
        <label key={s}>
          <input
            type="checkbox"
            checked={value.includes(s)}
            onChange={(e) =>
              onChange(
                e.target.checked ? [...value, s] : value.filter((v) => v !== s),
              )
            }
          />
          {s}
        </label>
      ))}
    </div>
  );
}
export function ResultDetails({ result }: { result: Result }) {
  return (
    <>
      <div className="indicator-result-summary">
        <b>综合分：{numberText(result.score)}</b>
        <span>
          核心成绩 {result.filledCore} / {result.requiredCore}
        </span>
        <span>
          {result.complete ? "完整计分" : "成绩待补齐"} ·{" "}
          {result.valid ? "已有有效测评" : "暂无有效测评"}
        </span>
      </div>
      <GridTable headers={["主题", "主题分", "权重"]}>
        {result.themes.map((t) => (
          <tr key={t.id}>
            <td>{t.name}</td>
            <td>{numberText(t.score)}</td>
            <td>{t.weight}</td>
          </tr>
        ))}
      </GridTable>
      <GridTable headers={["指标编码", "指标名称", "分类", "原值", "标准分"]}>
        {result.items.map((i) => (
          <tr key={i.code}>
            <td>{i.code}</td>
            <td>{i.name}</td>
            <td>{i.category}</td>
            <td>{i.raw ?? "—"}</td>
            <td>{numberText(i.standardScore)}</td>
          </tr>
        ))}
      </GridTable>
    </>
  );
}
export function ImportDialog({
  kind,
  waveId,
  onClose,
  onSuccess,
}: {
  kind: "indicators" | "dynamic-assessments" | "assessments";
  waveId?: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState<{
      batchId: string;
      count: number;
      errors: { row: number; column: string; message: string }[];
      errorCount?: number;
      errorsTruncated?: boolean;
      calculations: (Result & { name: string })[];
    } | null>(null),
    [message, setMessage] = useState("");
  const qs = new URLSearchParams({
    kind,
    ...(waveId ? { waveId } : {}),
  }).toString();
  async function run(confirm: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (confirm) {
        await request("/imports/commit", {
          method: "POST",
          body: JSON.stringify({ batchId: preview!.batchId }),
        });
        setMessage(`已导入 ${preview!.count} 条`);
        setPreview(null);
        setFile(null);
        onSuccess();
      } else {
        if (!file) throw new Error("请选择文件");
        const form = new FormData();
        form.append("file", file);
        setPreview(
          await request(`/imports/preview?${qs}`, {
            method: "POST",
            body: form,
          }),
        );
        setMessage("");
      }
    } catch (e) {
      setError(errorText(e));
      if (confirm) setPreview(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={
        kind === "indicators"
          ? "批量导入指标"
          : kind === "assessments"
            ? "导入固定测评成绩"
            : "导入指标测评"
      }
      busy={busy}
      onClose={onClose}
    >
      <div className={`modal-body${kind === "indicators" ? " indicator-import-body" : ""}`}>
        {kind === "indicators" && <div className="indicator-help-guide"><IndicatorHelpLabel label="指标配置导入说明" topic="import" /></div>}
        <p className="settings-note">
          CSV / XLSX，最多10
          MB、10000行；先下载当前模板。空单元格会清空该项，确认前请核对。
        </p>
        <fieldset disabled={busy} className="indicator-fields">
          <Button
            onClick={async () => {
              try {
                await download(
                  `/imports/template/${kind}${waveId ? `?waveId=${encodeURIComponent(waveId)}` : ""}`,
                  `${kind}-template.csv`,
                );
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            下载模板
          </Button>
          <label>
            CSV / XLSX 文件
            <input
              aria-label="CSV / XLSX 文件"
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setPreview(null);
                setMessage("");
              }}
              key={message}
            />
          </label>
          {kind === "indicators" && (
            <p className="settings-note">
              stages与options用 |
              分隔；主题、维度、工具填写已有编码，负责人填写账号。已有指标编码将更新配置。
            </p>
          )}
        </fieldset>
        {preview && (
          <>
            <p>
              {preview.errors.length ? "校验未通过" : "校验通过"} ·{" "}
              {preview.count} 条
              {preview.errorCount ? ` · ${preview.errorCount} 项校验问题` : ""}
            </p>
            {preview.errorsTruncated && (
              <p className="settings-note">
                此处展示前100项；完整成绩校验问题可在采集页的波次校验记录中分页查看。
              </p>
            )}
            {preview.errors.length ? (
              <GridTable headers={["行", "字段", "错误"]}>
                {preview.errors.map((e, i) => (
                  <tr key={i}>
                    <td>{e.row}</td>
                    <td>{e.column}</td>
                    <td>{e.message}</td>
                  </tr>
                ))}
              </GridTable>
            ) : (
              preview.calculations?.map((r, i) => (
                <details key={i} open={i === 0}>
                  <summary>{r.name} · 预览计算结果</summary>
                  <ResultDetails result={r} />
                </details>
              ))
            )}
          </>
        )}
        {message && <p role="status">{message}</p>}
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="modal-footer">
        <Button disabled={busy} onClick={onClose}>
          关闭
        </Button>
        {preview && !preview.errors.length ? (
          <Button primary disabled={busy} onClick={() => void run(true)}>
            {busy ? "提交中…" : "确认导入"}
          </Button>
        ) : (
          <Button
            primary
            disabled={busy || !file}
            onClick={() => void run(false)}
          >
            {busy ? "校验中…" : "预览校验"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label>
      {label}
      {children}
    </label>
  );
}
