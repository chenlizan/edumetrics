import type { RoleId } from "../services/auth";
export type RolePage = {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  icon: string;
};
type PageMode = "prototype" | "live";
const p = (
  id: string,
  label: string,
  title: string,
  subtitle: string,
  icon: string,
): RolePage => ({ id, label, title, subtitle, icon });
export const rolePages: Record<RoleId, RolePage[]> = {
  bureau: [
    p(
      "dashboard",
      "首页驾驶舱",
      "区域学生发展监测驾驶舱",
      "基于多维数据，动态监测学生发展状况",
      "House",
    ),
    p(
      "collection",
      "数据采集",
      "数据采集管理",
      "统一管理区域各类监测任务",
      "Database",
    ),
    p(
      "waves",
      "波次管理",
      "波次管理",
      "管理监测波次与进度",
      "ChartNoAxesColumn",
    ),
    p(
      "indicators",
      "指标体系",
      "指标体系管理",
      "维护监测指标与量表工具",
      "Box",
    ),
    p(
      "students",
      "学生成长档案",
      "区域学生成长档案",
      "查看学生成长轨迹",
      "FileText",
    ),
    p(
      "analysis",
      "分析评价",
      "分析评价中心",
      "开展学校对比与增值评价",
      "ChartLine",
    ),
    p(
      "intervention",
      "干预反馈",
      "区域干预反馈闭环管理",
      "跟踪预警与支持方案",
      "Heart",
    ),
    p(
      "governance",
      "数据治理",
      "数据治理中心",
      "管理数据质量与口径",
      "Database",
    ),
    p(
      "settings",
      "系统设置",
      "系统设置",
      "管理角色、机构与系统配置",
      "Settings",
    ),
  ],
  school: [
    p(
      "overview",
      "学校总览",
      "学校发展总览",
      "本校学生发展和业务进展",
      "House",
    ),
    p("collection", "数据填报", "数据填报", "班级提交与学校审核", "Database"),
    p("waves", "波次管理", "波次管理", "查看监测波次进度", "ChartNoAxesColumn"),
    p("classes", "班级监测", "班级监测中心", "查看本校班级", "Box"),
    p(
      "students",
      "学生成长档案",
      "学生成长档案",
      "查看本校学生监测历史",
      "FileText",
    ),
    p(
      "analysis",
      "分析评价",
      "分析评价中心",
      "查看学校、年级与班级分析",
      "ChartLine",
    ),
    p(
      "intervention",
      "干预反馈",
      "干预反馈",
      "复核并结案学生支持计划",
      "Heart",
    ),
    p("reports", "报表中心", "报表中心", "查看并导出监测报表", "ClipboardList"),
    p("settings", "系统设置", "系统设置", "管理教师账号与学校信息", "Settings"),
  ],
  teacher: [
    p("workbench", "我的工作台", "我的工作台", "所负责班级的业务进展", "House"),
    p("classes", "班级管理", "班级管理", "查看所负责班级", "Users"),
    p(
      "students",
      "学生成长档案",
      "学生成长档案",
      "查看班级学生监测历史",
      "FileText",
    ),
    p("analysis", "分析评价", "分析评价", "查看班级与学生分析", "ChartLine"),
    p("intervention", "干预反馈", "干预反馈", "制定和跟踪支持方案", "Heart"),
    p(
      "communication",
      "家校沟通",
      "家校沟通",
      "交流学生成长反馈",
      "MessageSquare",
    ),
    p("tasks", "任务中心", "任务中心", "填报审核与成长任务", "ClipboardList"),
    p("collection", "数据填报", "数据填报", "负责班级说明填报", "Database"),
  ],
  student: [
    p("overview", "我的首页", "我的成长总览", "个人监测和任务进展", "House"),
    p(
      "archive",
      "我的成长档案",
      "我的成长档案",
      "查看个人成长记录",
      "FileText",
    ),
    p(
      "academic",
      "学业表现",
      "学业表现",
      "查看学科成绩与变化",
      "GraduationCap",
    ),
    p("literacy", "综合素养", "综合素养", "查看素养维度与活动", "Heart"),
    p("tasks", "成长任务", "成长任务", "完成并提交成长任务", "ClipboardList"),
    p("feedback", "互动反馈", "互动反馈", "与老师交流反馈", "MessageSquare"),
  ],
};
export const liveRolePages: Record<RoleId, RolePage[]> = {
  bureau: [
    p(
      "dashboard",
      "首页驾驶舱",
      "区域发展总览",
      "当前授权范围内的学生、监测和业务进展",
      "House",
    ),
    p(
      "collection",
      "数据采集",
      "数据采集任务",
      "发布任务并跟踪学校填报审核",
      "Database",
    ),
    p(
      "waves",
      "波次管理",
      "波次管理",
      "管理监测波次与真实进度",
      "ChartNoAxesColumn",
    ),
    p(
      "students",
      "学生档案",
      "学生成长档案",
      "查询学生档案与监测历史",
      "FileText",
    ),
    p(
      "intervention",
      "干预反馈",
      "干预反馈",
      "跟踪学生支持与复核状态",
      "Heart",
    ),
    p(
      "imports",
      "数据导入",
      "数据导入",
      "导入学校、班级、学生和测评结果",
      "Upload",
    ),
    p(
      "settings",
      "系统设置",
      "系统设置",
      "管理本区域账号、学校与操作记录",
      "Settings",
    ),
  ],
  school: [
    p(
      "overview",
      "学校总览",
      "学校发展总览",
      "本校学生发展和业务进展",
      "House",
    ),
    p("collection", "数据填报", "数据填报", "班级提交与学校审核", "Database"),
    p(
      "waves",
      "波次管理",
      "波次管理",
      "查看本校波次与真实测评进度",
      "ChartNoAxesColumn",
    ),
    p("classes", "班级监测", "班级监测中心", "查看本校班级发展与风险", "Box"),
    p(
      "students",
      "学生档案",
      "学生成长档案",
      "查看本校学生监测历史",
      "FileText",
    ),
    p(
      "intervention",
      "干预反馈",
      "干预反馈",
      "复核并结案学生支持计划",
      "Heart",
    ),
    p(
      "settings",
      "系统设置",
      "系统设置",
      "管理本校教师、学生账号与操作记录",
      "Settings",
    ),
  ],
  teacher: [
    p("workbench", "我的工作台", "我的工作台", "所负责班级的业务进展", "House"),
    p("classes", "班级列表", "班级列表", "查看所负责班级", "Users"),
    p(
      "students",
      "学生档案",
      "学生成长档案",
      "查看班级学生监测历史",
      "FileText",
    ),
    p("tasks", "任务中心", "任务中心", "填报审核与成长任务", "ClipboardList"),
    p("collection", "数据填报", "数据填报", "负责班级说明填报", "Database"),
    p("intervention", "干预反馈", "干预反馈", "制定和跟踪支持方案", "Heart"),
    p(
      "communication",
      "学生互动",
      "学生互动",
      "与学生交流反馈",
      "MessageSquare",
    ),
  ],
  student: [
    p("overview", "我的首页", "我的成长总览", "个人监测和任务进展", "House"),
    p("academic", "学业表现", "学业表现", "查看个人监测历史", "GraduationCap"),
    p("tasks", "成长任务", "成长任务", "完成并提交成长任务", "ClipboardList"),
    p("feedback", "互动反馈", "互动反馈", "与老师交流反馈", "MessageSquare"),
  ],
};
// Teacher modules now share the same real routes in both modes.
liveRolePages.teacher = rolePages.teacher;
liveRolePages.student = rolePages.student;
export const resultsParentFor = (role: RoleId) =>
  role === "bureau" || role === "school"
    ? "waves"
    : role === "teacher" ? "students" : "academic";

export function resultsParentFromHash(role: RoleId, hash: string) {
  const requested = hash.replace(/^#/, "").split("?")[0].split("/")[1];
  return requested === "students" && role !== "student"
    ? "students"
    : resultsParentFor(role);
}

export function indicatorResultsHref(
  role: RoleId,
  filters: Record<string, string> = {},
  parent = resultsParentFor(role),
) {
  return `#${role}/${parent}?${new URLSearchParams({ ...filters, tab: "results" })}`;
}
liveRolePages.bureau.splice(
  3,
  0,
  p(
    "indicators",
    "指标体系",
    "指标体系管理",
    "管理区域指标、工具与发布版本",
    "Box",
  ),
);
liveRolePages.bureau.splice(5, 0, p("analysis", "分析评价", "分析评价中心", "区域监测分析与学校对比", "ChartLine"));
liveRolePages.bureau.splice(7, 0, p("governance", "数据治理", "数据治理中心", "管理数据质量与口径", "Database"));
liveRolePages.school.splice(6, 0, p("reports", "报表中心", "报表中心", "本校报告生成与快照预览", "ClipboardList"));
liveRolePages.school.splice(5, 0, p("analysis", "分析评价", "分析评价中心", "本校年级和班级描述分析", "ChartLine"));
const pagesFor = (role: RoleId, mode: PageMode) =>
  (mode === "live" ? liveRolePages : rolePages)[role];
export const homeFor = (role: RoleId, mode: PageMode = "prototype") =>
  pagesFor(role, mode)[0].id;
export function resolveRoute(
  hash: string,
  role: RoleId,
  mode: PageMode = "prototype",
) {
  const raw = hash.replace(/^#/, "").split("?")[0];
  if (!raw || raw === "login")
    return { page: homeFor(role, mode), denied: false };
  const pages = pagesFor(role, mode);
  if (
    !raw.includes("/") &&
    role === "bureau" &&
    pages.some((p) => p.id === raw)
  )
    return { page: raw, denied: false };
  const [owner, requested] = raw.split("/");
  const resultTab = new URLSearchParams(hash.split("?")[1] || "").get("tab") === "results";
  const resultParent = requested === resultsParentFor(role) ||
    (requested === "students" && role !== "student");
  if (owner === role && (requested === "indicator-results" ||
    (resultTab && resultParent && pages.some((p) => p.id === requested))))
    return { page: "indicator-results", denied: false };
  const page =
    requested === "accounts" && ["bureau", "school"].includes(role)
      ? "settings"
      : requested;
  const allowed = owner === role && pages.some((p) => p.id === page);
  return { page: allowed ? page : homeFor(role, mode), denied: !allowed };
}
