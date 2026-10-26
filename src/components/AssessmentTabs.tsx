import type { RoleId } from "../services/auth";
import { indicatorResultsHref, resultsParentFor } from "../roles/config";
import "./assessment-tabs.css";

export default function AssessmentTabs({ role, parent = resultsParentFor(role), results = false }: {
  role: RoleId;
  parent?: string;
  results?: boolean;
}) {
  const label = parent === "waves" ? "波次列表" : parent === "academic" ? "学业表现" : "学生成长档案";
  const filters = results ? Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] || "")) : {};
  return (
    <nav className="assessment-tabs" aria-label={`${label}页面标签`}>
      <a href={`#${role}/${parent}`} className={!results ? "active" : ""} aria-current={!results ? "page" : undefined}>{label}</a>
      <a href={indicatorResultsHref(role, filters, parent)} className={results ? "active" : ""} aria-current={results ? "page" : undefined}>指标测评结果</a>
    </nav>
  );
}
