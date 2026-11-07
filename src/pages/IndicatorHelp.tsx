import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { createPortal } from "react-dom";

const help = {
  workflow: ["使用顺序", "先建主题和维度，按需登记工具，再配置指标。核对并启用后发布版本，到波次管理绑定版本、发布波次，再导入学生结果。"],
  filters: ["筛选与查询", "选择主题、学段、状态或部门后点击查询。更多筛选可按名称、编码和维度查找；重置恢复全部。筛选不会改变版本发布范围。"],
  summary: ["配置概览", "指标总数、核心数和本月更新数按完整筛选结果统计。工具总数和启用主题数按全区域统计，与当前筛选无关；这些不是学生成绩。"],
  library: ["指标库", "定义具体测什么、从哪里取数据以及如何计分。先建好主题和维度，再新增指标；点击指标名称或所在行，可在右侧阅读完整口径。"],
  categories: ["三类指标怎么选", "核心指标参与主题分和综合分；诊断指标单独展示，用于辅助了解状况；背景变量记录环境等信息，不计分。这里的诊断不代表医学诊断。"],
  detail: ["指标详情", "检查当前指标的定义、数据来源、计分规则、适用范围和用途。这里是当前库配置，历史测评应查看所绑定版本的口径。"],
  tools: ["量表 / 工具管理", "登记量表、测验等工具，再由指标关联。更多可新增和搜索；说明中可记录作者、版本及文献依据。当前只管理目录，题数不代表已有在线题库或答题功能。"],
  themes: ["主题与维度", "主题是发展大类，维度是其下的细分类，如学业能力 → 数学。点击更多，先新增主题，再切换维度新增分类；维度只分类，主题权重用于综合分。"],
  dimensions: ["维度管理", "先创建主题，再新增维度并选择所属主题。指标需归入一个维度；维度本身不单独计分。被启用指标引用的维度和主题也须启用，才能发布。"],
  create: ["新增指标", "填写稳定编码、名称、所属主题与维度、负责人、适用学段及计分口径。新建默认试运行，确认后改为启用，才会进入新发布版本。"],
  import: ["批量导入指标", "导入的是指标定义，不是学生成绩。先下载模板，建好引用的主题、维度、工具和负责人账号，再上传、预览校验并确认。相同编码会更新已有指标。"],
  export: ["导出指标", "导出当前已执行查询的全部匹配指标，不限当前页。用于核对或留存配置；学生测评结果请到波次管理中的结果标签查看。"],
  publish: ["版本发布", "发布包含本区域全部启用指标，不受当前筛选影响。至少有一个启用核心指标，引用的主题、维度和工具也须启用。先预览完整范围，再确认发布；之后到波次管理选择此版本。"],
  history: ["版本历史", "搜索过去的发布版本，点击查看口径核对当时的指标与计分规则。旧版本只读；修改当前库不改变旧波次，新规则需要发布新版本。"],
  indicatorForm: ["指标配置要点", "编码创建后固定。核心和诊断指标使用数值；背景可选数值、短文本或枚举。上下界须符合实际工具，正向为越高越好、反向相反；关联工具需覆盖指标学段。计分说明文字不会自动生成公式。"],
  themeForm: ["主题权重与状态", "主题用于组织维度，其综合权重决定主题分在总分中的相对贡献。权重须为正，系统按适用主题归一，无需合计100。正式采用前请确认依据；发布时所引用主题必须启用。"],
  scores: ["权重与计分", "核心权重在主题内加权，主题综合权重在主题之间加权。诊断和背景不参与综合分；缺适用核心时相关分数可能为空，空值不会补0。"],
} as const;
export type IndicatorHelpTopic = keyof typeof help;

/** Read-only contextual help. A portal prevents clipping in tables and modal bodies. */
export function IndicatorHelp({ topic, children }: {
  topic: IndicatorHelpTopic;
  children?: ReactElement<{ "aria-describedby"?: string }>;
}) {
  const [title, body] = help[topic];
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const cancelClose = () => clearTimeout(timer.current);
  const show = () => {
    cancelClose();
    document.dispatchEvent(new CustomEvent("indicator-help-open", { detail: id }));
    setOpen(true);
  };
  const closeSoon = () => {
    cancelClose();
    timer.current = setTimeout(() => {
      if (!anchor.current?.contains(document.activeElement)) setOpen(false);
    }, 160);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return;
    const rect = anchor.current.getBoundingClientRect();
    const card = tip.current.getBoundingClientRect();
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - card.width - 12));
    const top = rect.bottom + card.height + 10 <= window.innerHeight - 12
      ? rect.bottom + 8 : Math.max(12, rect.top - card.height - 8);
    setPosition({ left, top });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const otherHelp = (e: Event) => { if ((e as CustomEvent<string>).detail !== id) close(); };
    const outside = (e: PointerEvent) => {
      if (!anchor.current?.contains(e.target as Node) && !tip.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
      }
    };
    document.addEventListener("keydown", escape, true);
    document.addEventListener("indicator-help-open", otherHelp);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("indicator-help-open", otherHelp);
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, id]);
  return <span ref={anchor} className="indicator-help-anchor" onMouseEnter={show}
    onMouseLeave={closeSoon} onFocus={show} onBlur={closeSoon}
    onClick={children ? () => setOpen(false) : undefined}>
    {children ? cloneElement(children, { "aria-describedby": open ? id : undefined }) :
      <button type="button" className="indicator-help-button" aria-label={`${title}帮助`}
        aria-describedby={open ? id : undefined} onClick={show}>?</button>}
    {open && createPortal(<div ref={tip} id={id} role="tooltip" className="indicator-help-card"
      style={position} onMouseEnter={cancelClose} onMouseLeave={closeSoon}>
      <strong>{title}</strong><p>{body}</p>
    </div>, anchor.current?.closest('[role="dialog"]') || document.body)}
  </span>;
}

export function IndicatorHelpLabel({ label, topic }: { label: string; topic: IndicatorHelpTopic }) {
  return <span className="indicator-help-label">{label}<IndicatorHelp topic={topic} /></span>;
}
