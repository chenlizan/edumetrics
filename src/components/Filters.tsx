import { useState } from "react";
import { Button, Select } from "./ui";
import { themes } from "../data/mock";
import type { PageId } from "../data/mock";
import { schoolNames } from "../services/api";
import type { Filters as FilterValues } from "../services/api";
type Field = { key: string; label: string; options?: string[] };
const fields: Record<string, Field> = {
  stage: {
    key: "stage",
    label: "学段",
    options: ["全部", "小学", "初中", "高中"],
  },
  grade: {
    key: "grade",
    label: "年级",
    options: [
      "全部",
      "一年级",
      "二年级",
      "三年级",
      "四年级",
      "五年级",
      "六年级",
      "七年级",
      "八年级",
      "九年级",
      "高一",
      "高二",
      "高三",
    ],
  },
  school: {
    key: "school",
    label: "学校",
    options: ["全部学校", ...schoolNames()],
  },
  wave: {
    key: "wave",
    label: "波次",
    options: [
      "2024年秋季监测（第2次）",
      "2024年秋季监测（第1次）",
      "2024年春季监测",
    ],
  },
  theme: { key: "theme", label: "指标主题", options: ["全部主题", ...themes] },
  year: {
    key: "year",
    label: "学年",
    options: ["2024-2025学年", "2023-2024学年"],
  },
  status: {
    key: "status",
    label: "状态",
    options: ["全部", "进行中", "已完成"],
  },
  risk: {
    key: "risk",
    label: "风险等级",
    options: ["全部", "高风险", "中风险", "低风险"],
  },
  type: {
    key: "type",
    label: "类型",
    options: ["全部", "常规监测", "学业监测", "专项监测"],
  },
  department: {
    key: "department",
    label: "责任部门",
    options: ["全部", "基础教育科", "教育研究院", "教育技术中心"],
  },
  search: { key: "search", label: "学生姓名/学号" },
  class: {
    key: "class",
    label: "班级",
    options: ["全部", "（1）班", "（2）班", "（3）班"],
  },
  analysisType: {
    key: "analysisType",
    label: "分析类型",
    options: ["综合分析", "学业分析", "素养分析"],
  },
  domain: {
    key: "domain",
    label: "数据域",
    options: ["全部数据域", "学籍数据", "学业质量", "体质健康"],
  },
};
const layouts: Record<PageId, string[]> = {
  dashboard: ["stage", "grade", "school", "wave", "theme"],
  collection: ["year", "stage", "school", "status", "type"],
  waves: ["year", "type", "status", "stage"],
  indicators: ["theme", "stage", "status", "department"],
  students: ["school", "stage", "grade", "class", "search", "wave", "risk"],
  analysis: ["wave", "stage", "theme", "school", "analysisType"],
  intervention: ["risk", "school", "grade", "class", "theme", "status"],
  governance: ["domain", "wave", "type", "status"],
  settings: [],
};
export default function Filters({
  page,
  initialValues = {},
  onApply,
}: {
  page: PageId;
  initialValues?: FilterValues;
  onApply: (v: FilterValues) => void;
}) {
  const [values, setValues] = useState<FilterValues>(initialValues);
  const relevant = layouts[page].map((k) => {
    let field = { ...fields[k] };
    if (page === "collection" && k === "type")
      field = {
        ...field,
        label: "采集类型",
        options: ["全部", "问卷调查", "数据上报", "测试数据"],
      };
    if (page === "collection" && k === "status") field.label = "任务状态";
    if (page === "waves" && k === "type") field.label = "波次类型";
    if (page === "waves" && k === "year")
      field.options = ["2024学年", "2023学年"];
    if (page === "indicators" && k === "status")
      field.options = ["全部", "启用", "试运行"];
    if (page === "intervention" && k === "status")
      field.options = ["全部", "未制定", "方案已制定", "跟踪中", "待复核", "待结案", "已结案"];
    if (page === "governance" && k === "type")
      field = {
        ...field,
        label: "问题类型",
        options: ["全部", "缺失值", "重复ID", "异常值", "逻辑冲突"],
      };
    return field;
  });
  return (
    <form
      className={`filters filters-${page}`}
      onSubmit={(e) => {
        e.preventDefault();
        onApply(values);
      }}
    >
      {relevant.map((f) => (
        <label className={`filter-field field-${f.key}`} key={f.key}>
          <b>{f.label}</b>
          {f.options ? (
            <Select
              label={f.label}
              options={f.options}
              value={values[f.key] || f.options[0]}
              onChange={(v) => setValues((p) => ({ ...p, [f.key]: v }))}
            />
          ) : (
            <input
              aria-label={f.label}
              placeholder="请输入姓名或学号"
              value={values[f.key] || ""}
              onChange={(e) =>
                setValues((p) => ({ ...p, [f.key]: e.target.value }))
              }
            />
          )}
        </label>
      ))}
      <div className="filter-buttons">
        <Button primary type="submit">
          查询
        </Button>
        <Button
          onClick={() => {
            setValues({});
            onApply({});
          }}
        >
          重置
        </Button>
      </div>
    </form>
  );
}
