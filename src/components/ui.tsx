import { useState } from "react";
import type { ReactNode } from "react";
import {
  House,
  Database,
  ChartNoAxesColumn,
  Box,
  FileText,
  ChartLine,
  Heart,
  Settings,
  GraduationCap,
  Building2,
  PieChart,
  TriangleAlert,
  School,
  Hourglass,
  FileClock,
  CirclePlay,
  CircleCheck,
  Star,
  File,
  RefreshCw,
  Layers,
  Scale,
  Archive,
  ClipboardList,
  Clock,
  Link,
  ShieldCheck,
  Users,
  User,
  Grid2X2,
  Plus,
  Upload,
  Download,
  Send,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  BookOpen,
  Bell,
  MapPin,
  Copy,
  Pencil,
  Filter,
  NotebookPen,
  X,
  Check,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Lock,
  Workflow,
  MessageSquare,
  Sparkles,
  Image,
  Menu,
  SlidersHorizontal,
  CalendarDays,
  Save,
  LogOut,
  Info,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Metric, RecordRow } from "../data/mock";
export const icons: Record<string, LucideIcon> = {
  House,
  Database,
  ChartNoAxesColumn,
  Box,
  FileText,
  ChartLine,
  Heart,
  Settings,
  GraduationCap,
  Building2,
  PieChart,
  TriangleAlert,
  School,
  Hourglass,
  FileClock,
  CirclePlay,
  CircleCheck,
  Star,
  File,
  RefreshCw,
  Layers,
  Scale,
  Archive,
  ClipboardList,
  Clock,
  Link,
  ShieldCheck,
  Users,
  User,
  Grid2X2,
  Plus,
  Upload,
  Download,
  Send,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  BookOpen,
  Bell,
  MapPin,
  Copy,
  Pencil,
  Filter,
  NotebookPen,
  X,
  Check,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Lock,
  Workflow,
  MessageSquare,
  Sparkles,
  Image,
  Menu,
  SlidersHorizontal,
  CalendarDays,
  Save,
  LogOut,
  Info,
  Wrench,
};
export function Icon({
  name,
  size = 18,
  ...rest
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const I = icons[name] || FileText;
  return <I size={size} strokeWidth={1.9} {...rest} />;
}
export function Button({
  children,
  icon,
  primary = false,
  onClick,
  small = false,
  disabled = false,
  type = "button",
  "aria-describedby": describedBy,
}: {
  children: ReactNode;
  icon?: string;
  primary?: boolean;
  onClick?: () => void;
  small?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  "aria-describedby"?: string;
}) {
  return (
    <button
      type={type}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={onClick}
      className={`button ${primary ? "primary" : ""} ${small ? "small" : ""}`}
    >
      {icon && <Icon name={icon} size={small ? 14 : 17} />} {children}
    </button>
  );
}
export function Select({
  options = ["全部"],
  value,
  onChange,
  label,
  className = "",
}: {
  options?: string[];
  value?: string;
  onChange?: (value: string) => void;
  label?: string;
  className?: string;
}) {
  return (
    <span className={`select-wrap ${className}`}>
      <select
        aria-label={label || options[0]}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </span>
  );
}
export function SearchBox({
  placeholder = "搜索学校名称...",
  value,
  onChange,
}: {
  placeholder?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="search-box">
      <Icon name="Search" size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
const rasterMetricIcons = new Set(['FileClock','TriangleAlert','Box','Star','CirclePlay','Clock','RefreshCw','ClipboardList','Grid2X2','ChartNoAxesColumn','ShieldCheck','Users','Hourglass','User','Database','File','FileText','Building2','Link','GraduationCap','Archive','CircleCheck','School','Layers','Scale','PieChart']);
export function Metrics({ items }: { items: Metric[] }) {
  return (
    <div className="metrics">
      {items.map((m) => (
        <div className={`metric ${m.color}`} key={m.label}>
          <span className="metric-icon">
            {rasterMetricIcons.has(m.icon) ? <img src={`/assets/icons/${m.icon}.png`} alt="" /> : <Icon name={m.icon} size={36} />}
          </span>
          <div>
            <strong className="metric-label">{m.label}</strong>
            <div
              className={`metric-value ${m.value.length > 10 ? "long-value" : ""}`}
            >
              {m.value}
              <span>{m.unit}</span>
            </div>
            <div className="metric-foot">
              {m.foot}{" "}
              {m.delta && (
                <b className={(/风险|异常|待上报|差异|缺失/.test(m.label) ? m.down : !m.down) ? "positive" : "negative"}>
                  {m.delta}{" "}
                  <Icon name={m.down ? "ArrowDown" : "ArrowUp"} size={14} />
                </b>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
export function Panel({
  title,
  children,
  actions,
  className = "",
  accent = false,
}: {
  title?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  accent?: boolean;
}) {
  return (
    <section className={`panel ${className}`}>
      <div className={`panel-heading ${accent ? "accent" : ""}`}>
        <h2>{title}</h2>
        <div className="panel-actions">{actions}</div>
      </div>
      {children}
    </section>
  );
}
export function Tabs({
  items,
  value,
  onChange,
  small = false,
}: {
  items: string[];
  value: string;
  onChange: (v: string) => void;
  small?: boolean;
}) {
  return (
    <div className={`tabs ${small ? "small-tabs" : ""}`} role="tablist">
      {items.map((item) => (
        <button
          key={item}
          role="tab"
          aria-selected={item === value}
          className={item === value ? "active" : ""}
          onClick={() => onChange(item)}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
export function Badge({ children }: { children: ReactNode }) {
  const s = String(children);
  let color = /低风险|已完成|启用|成功|正常|已解决|已制定|已处理/.test(s)
    ? "green"
    : /高风险|待处理|失败|缺失/.test(s)
      ? "red"
      : /中风险|跟踪中|试运行|异常值/.test(s)
        ? "orange"
        : /未|待开展/.test(s)
          ? "gray"
          : /逻辑/.test(s)
            ? "purple"
            : "blue";
  return (
    <span className={`badge ${color}`}>
      {/完成|启用|进行中/.test(s) && <i />}
      {children}
    </span>
  );
}
export function Progress({
  value,
  green = false,
}: {
  value: number;
  green?: boolean;
}) {
  return (
    <span className="progress-wrap">
      <span className="progress">
        <span
          style={{
            width: `${Math.min(100, value)}%`,
            background:
              green || value === 100
                ? "#13c594"
                : value < 82
                  ? "#ff9354"
                  : undefined,
          }}
        />
      </span>
      <span>{value}%</span>
    </span>
  );
}
export type Column = {
  key: string;
  title: ReactNode;
  render?: (row: RecordRow, index: number) => ReactNode;
  width?: string;
};
export function Table({
  columns,
  rows,
  selected,
  onSelect,
  checkable = false,
  compact = false,
}: {
  columns: Column[];
  rows: RecordRow[];
  selected?: string;
  onSelect?: (row: RecordRow) => void;
  checkable?: boolean;
  compact?: boolean;
}) {
  const [checks, setChecks] = useState<Set<string>>(new Set());
  return (
    <div className="table-scroll">
      <table className={compact ? "compact" : ""}>
        <thead>
          <tr>
            {checkable && (
              <th className="check-cell">
                <input
                  type="checkbox"
                  aria-label="选择全部"
                  checked={
                    rows.length > 0 && rows.every((r) => checks.has(r.id))
                  }
                  onChange={(e) =>
                    setChecks(
                      new Set(e.target.checked ? rows.map((r) => r.id) : []),
                    )
                  }
                />
              </th>
            )}
            {columns.map((c) => (
              <th key={c.key} style={{ width: c.width }}>
                {c.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr
              key={row.id}
              className={selected === row.id ? "selected" : ""}
              tabIndex={onSelect?0:undefined}
              onKeyDown={e=>{if(onSelect&&e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onSelect(row);}}}
              onClick={e => {if(onSelect&&!(e.target as HTMLElement).closest('button,a,input')){e.currentTarget.focus();}onSelect?.(row);}}
            >
              {checkable && (
                <td className="check-cell">
                  <input
                    type="checkbox"
                    aria-label={`选择${row.name}`}
                    checked={checks.has(row.id)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setChecks((prev) => {
                        const n = new Set(prev);
                        if (e.target.checked) n.add(row.id);
                        else n.delete(row.id);
                        return n;
                      })
                    }
                  />
                </td>
              )}
              {columns.map((c) => (
                <td key={c.key}>{c.render ? c.render(row, i) : row[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && (
        <div className="empty-state">
          <Icon name="Search" size={30} />
          <p>暂无符合条件的数据</p>
          <span>请调整筛选条件后重试</span>
        </div>
      )}
    </div>
  );
}
export function Actions({
  row,
  onAction,
  edit = true,
}: {
  row: RecordRow;
  onAction: (action: string, row?: RecordRow) => void;
  edit?: boolean;
}) {
  return (
    <span className="row-actions">
      <button
        onClick={(e) => {
          e.stopPropagation();
          onAction("查看", row);
        }}
      >
        查看
      </button>
      {edit && (
        <>
          <i />
          <button
            onClick={(e) => {
              e.stopPropagation();
              onAction("编辑", row);
            }}
          >
            编辑
          </button>
        </>
      )}
    </span>
  );
}
export function More({
  onClick,
  children = "查看全部",
}: {
  onClick?: () => void;
  children?: ReactNode;
}) {
  return (
    <button className="text-link" onClick={onClick}>
      {children}
      <Icon name="ChevronRight" size={13} />
    </button>
  );
}
export const serial: Column = {
  key: "serial",
  title: "#",
  render: (_, i) => i + 1,
  width: "3%",
};
export const status: Column = {
  key: "status",
  title: "状态",
  render: (r) => <Badge>{r.status}</Badge>,
};
export const risk: Column = {
  key: "risk",
  title: "风险等级",
  render: (r) => <Badge>{r.risk}</Badge>,
};
export function Legend({
  items,
  colors,
}: {
  items: string[];
  colors: string[];
}) {
  return (
    <div className="legend">
      {items.map((label, i) => (
        <span key={label}>
          <i style={{ background: colors[i % colors.length] }} />
          {label}
        </span>
      ))}
    </div>
  );
}
