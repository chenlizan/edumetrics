export type PageId =
  | "dashboard"
  | "collection"
  | "waves"
  | "indicators"
  | "students"
  | "analysis"
  | "intervention"
  | "governance"
  | "settings";
export type RecordRow = {
  id: string;
  name: string;
  school?: string;
  stage?: string;
  grade?: string;
  status?: string;
  risk?: string;
  type?: string;
  progress?: number;
  [key: string]: string | number | undefined;
};
export const navigation: {
  id: PageId;
  label: string;
  icon: string;
}[] = [
  { id: "dashboard", label: "首页驾驶舱", icon: "House" },
  { id: "collection", label: "数据采集", icon: "Database" },
  { id: "waves", label: "波次管理", icon: "ChartNoAxesColumn" },
  { id: "indicators", label: "指标体系", icon: "Box" },
  { id: "students", label: "学生成长档案", icon: "FileText" },
  { id: "analysis", label: "分析评价", icon: "ChartLine" },
  { id: "intervention", label: "干预反馈", icon: "Heart" },
  { id: "governance", label: "数据治理", icon: "Database" },
  { id: "settings", label: "系统设置", icon: "Settings" },
];
export const pageMeta: Record<
  PageId,
  { title: string; subtitle: string; icon?: string }
> = {
  dashboard: {
    title: "区域学生发展监测驾驶舱",
    subtitle: "基于多维数据，动态监测学生发展状况，支持精准评价与科学决策",
  },
  collection: {
    title: "数据采集管理",
    subtitle: "统一管理区域各类监测任务，支持学校上报、进度跟踪与数据导入导出",
  },
  waves: {
    title: "波次管理",
    subtitle:
      "管理区域监测波次的创建、发布、进度与版本日志，保障追踪数据的连续性",
    icon: "ChartNoAxesColumn",
  },
  indicators: {
    title: "指标体系管理",
    subtitle: "统一维护区域学生发展监测指标、量表工具与主题维度配置",
    icon: "Box",
  },
  students: {
    title: "区域学生成长档案",
    subtitle: "面向区域视角检索学生成长轨迹、群体变化与风险学生档案",
  },
  analysis: {
    title: "分析评价中心",
    subtitle: "围绕区域监测结果开展学校对比、公平差异分析与增值评价",
  },
  intervention: {
    title: "区域干预反馈闭环管理",
    subtitle: "识别预警学校、班级与学生，制定方案、跟踪过程并评估区域改进效果",
    icon: "Heart",
  },
  governance: {
    title: "数据治理中心",
    subtitle: "围绕元数据、数据质量、ID映射与口径管理，提升区域监测数据可信度",
    icon: "Database",
  },
  settings: {
    title: "系统设置",
    subtitle: "统一配置角色权限、行政区划/学校信息与系统操作审计",
    icon: "Settings",
  },
};
export const schools = [
  "西湖区实验中学",
  "文一中学",
  "学军中学",
  "之江一中",
  "西溪中学",
  "求是中学",
  "十五中学",
  "留下中学",
  "转塘中学",
  "三墩中学",
];
export const themes = [
  "身心健康",
  "学业能力",
  "社会责任",
  "实践创新",
  "人文素养",
];
export const colors = ["#0765ff", "#08bd89", "#ff8a00", "#8b40ff", "#13bbed"];
export const trendData = [
  [78, 86, 91, 95],
  [74, 81, 85, 89],
  [64, 70, 75, 79],
  [61, 67, 71, 74],
  [54, 60, 64, 67],
];
export type Metric = {
  label: string;
  value: string;
  unit?: string;
  color: string;
  icon: string;
  foot?: string;
  delta?: string;
  down?: boolean;
};
const m = (
  label: string,
  value: string,
  unit: string,
  color: string,
  icon: string,
  foot = "较上次",
  delta?: string,
  down = false,
): Metric => ({ label, value, unit, color, icon, foot, delta, down });
export const metrics: Record<PageId, Metric[]> = {
  dashboard: [
    m("学生覆盖数", "86,521", "人", "blue", "GraduationCap", "较上次", "+2.3%"),
    m("学校数", "102", "所", "blue", "Building2", "较上次 0%"),
    m("监测完成率", "96.8%", "", "green", "PieChart", "较上次", "+1.5%"),
    m("风险预警学生", "3,892", "人", "red", "TriangleAlert", "占比 4.5%"),
    m(
      "平均发展指数",
      "78.6",
      "",
      "purple",
      "ChartNoAxesColumn",
      "较上次",
      "+2.1",
    ),
  ],
  collection: [
    m("本期采集任务", "12", "项", "blue", "FileText", "较上期", "+33.3%"),
    m("已完成学校", "86", "所", "green", "School", "占比", "84.3%"),
    m("待上报学校", "16", "所", "orange", "Hourglass", "占比", "15.7%", true),
    m("平均完成率", "86.8%", "", "purple", "PieChart", "较上期", "+6.2%"),
    m(
      "异常数据条数",
      "892",
      "条",
      "red",
      "TriangleAlert",
      "较上期",
      "-28.1%",
      true,
    ),
  ],
  waves: [
    m("本年度波次数", "8", "个", "blue", "FileClock", "较上年", "+2"),
    m("进行中波次", "2", "个", "green", "CirclePlay", "占比 25.0%"),
    m("已完成波次", "6", "个", "purple", "CircleCheck", "占比 75.0%"),
    m("平均完成率", "92.6%", "", "red", "PieChart", "较上年", "+6.8%"),
    m("当前版本数", "12", "个", "blue", "Box", "较上年", "+3"),
  ],
  indicators: [
    m("指标总数", "286", "个", "blue", "Box", "较上月", "+6.7%"),
    m("核心指标数", "68", "个", "green", "Star", "较上月", "+3.0%"),
    m("量表工具数", "42", "个", "purple", "File", "较上月", "+10.5%"),
    m("本月更新项", "18", "项", "orange", "RefreshCw", "较上月", "+125%"),
    m("启用主题数", "6", "个", "blue", "Layers", "较上月 0%"),
  ],
  students: [
    m("建档学生数", "86,521", "人", "blue", "GraduationCap", "较上次", "+2.3%"),
    m("重点关注学生", "3,892", "人", "red", "TriangleAlert", "占比 4.5%"),
    m(
      "平均发展指数",
      "78.6",
      "",
      "purple",
      "ChartNoAxesColumn",
      "较上次",
      "+2.1",
    ),
    m("档案完整率", "96.8%", "", "green", "PieChart", "较上次", "+1.5%"),
    m(
      "最近更新波次",
      "2024年秋季（第2次）",
      "",
      "blue",
      "Database",
      "更新于 2024-11-20",
    ),
  ],
  analysis: [
    m("已生成报告数", "124", "份", "blue", "FileText", "较上次", "+24.0%"),
    m(
      "重点关注学校数",
      "8",
      "所",
      "red",
      "TriangleAlert",
      "较上次",
      "-27.3%",
      true,
    ),
    m(
      "平均增值指数",
      "78.6",
      "",
      "purple",
      "ChartNoAxesColumn",
      "较上次",
      "+2.1",
    ),
    m("公平差异指标", "0.18", "", "green", "Scale", "较上次", "-12.2%", true),
    m("本月分析任务", "15", "项", "orange", "Archive", "完成率 93.3%"),
  ],
  intervention: [
    m("预警学生数", "3,892", "人", "red", "TriangleAlert", "较上次", "+12.6%"),
    m("预警班级数", "286", "个", "blue", "Building2", "较上次", "+8.3%"),
    m("已制定方案", "3,124", "人", "green", "ClipboardList", "覆盖率 80.2%"),
    m("跟踪中任务", "1,892", "项", "orange", "Clock", "较上次", "+15.4%"),
    m(
      "干预有效率",
      "76.8%",
      "",
      "purple",
      "ChartNoAxesColumn",
      "较上次",
      "+6.1%",
    ),
  ],
  governance: [
    m("元数据条目", "1,382", "个", "blue", "Database", "较上次", "+2.3%"),
    m("质量规则数", "286", "条", "blue", "ShieldCheck", "较上次", "+12.6%"),
    m(
      "异常问题数",
      "1,560",
      "条",
      "red",
      "TriangleAlert",
      "较上次",
      "-18.3%",
      true,
    ),
    m("ID映射完成率", "96.8%", "", "green", "Link", "较上次", "+1.5%"),
    m(
      "最新治理版本",
      "v2024.10.2",
      "",
      "purple",
      "Layers",
      "发布于 2024-11-18",
    ),
  ],
  settings: [
    m("角色数", "8", "个", "blue", "Users", "较上月 0%"),
    m("用户数", "236", "人", "green", "User", "较上月", "6.3%"),
    m("学校数", "102", "所", "blue", "Building2", "较上月 0%"),
    m("菜单配置项", "48", "项", "purple", "Grid2X2", "较上月", "4.3%"),
    m("本月审计日志", "1,328", "条", "orange", "FileText", "较上月", "12.5%"),
  ],
};
export const waves: RecordRow[] = [
  "2024年秋季综合素质监测",
  "2024年秋季学业质量监测",
  "2024年学生体质健康监测",
  "2024年秋季心理健康监测",
  "2024年春季综合素质监测",
  "2024年春季学业质量监测",
].map((name, i) => ({
  id: `W${i + 1}`,
  name,
  type: [
    "常规监测",
    "学业监测",
    "专项监测",
    "专项监测",
    "常规监测",
    "学业监测",
  ][i],
  date: [
    "2024-09-01 ~ 2024-09-30",
    "2024-10-08 ~ 2024-10-25",
    "2024-10-08 ~ 2024-11-15",
    "2024-10-15 ~ 2024-11-30",
    "2024-03-01 ~ 2024-03-31",
    "2024-04-08 ~ 2024-04-30",
  ][i],
  stage: "小学 · 初中 · 高中",
  progress: [100, 98, 96, 85, 100, 97][i],
  status: i === 2 || i === 3 ? "进行中" : "已完成",
  version: ["v2.1", "v1.3", "v1.2", "v1.0", "v2.0", "v1.5"][i],
  owner: ["王丽", "李强", "陈敏", "刘洋", "王丽", "李强"][i],
}));
export const tasks: RecordRow[] = [
  "2024年秋季学生综合素质监测",
  "学生心理健康状况调查",
  "教师教学行为调查",
  "家长教育满意度调查",
  "学生体质健康数据采集",
  "学生学业质量监测（数学）",
  "学生学业质量监测（语文）",
  "学生学习习惯与行为调查",
].map((name, i) => ({
  id: `T${i + 1}`,
  name,
  type: i === 4 ? "数据上报" : i === 5 || i === 6 ? "测试数据" : "问卷调查",
  start: [
    "2024-11-01",
    "2024-10-20",
    "2024-10-15",
    "2024-10-10",
    "2024-09-01",
    "2024-09-10",
    "2024-09-10",
    "2024-09-01",
  ][i],
  end: [
    "2024-12-15",
    "2024-11-30",
    "2024-11-20",
    "2024-11-15",
    "2024-10-31",
    "2024-10-20",
    "2024-10-20",
    "2024-09-30",
  ][i],
  sample: [
    "86,000",
    "82,000",
    "12,000",
    "78,000",
    "85,000",
    "86,000",
    "86,000",
    "82,000",
  ][i],
  progress: [96.8, 100, 92.3, 78.1, 100, 98.1, 97.6, 100][i],
  owner: ["李华", "王敏", "陈刚", "刘洋", "张丽", "李华", "李华", "王敏"][i],
  status: [0, 2, 3].includes(i) ? "进行中" : "已完成",
  stage: i % 2 ? "初中" : "高中",
  school: schools[i % schools.length],
}));
export const indicators: RecordRow[] = [
  "学业成绩水平",
  "学习兴趣",
  "自主学习能力",
  "心理健康水平",
  "情绪管理能力",
  "行为规范表现",
  "集体合作意识",
  "身心健康状况",
].map((name, i) => ({
  id: `XSZB${[1001, 1002, 1003, 2001, 2002, 3001, 3002, 4001][i]}`,
  name,
  dimension: [
    "学业能力",
    "学习动力",
    "学习动力",
    "社会情感",
    "社会情感",
    "社会责任",
    "社会责任",
    "身心健康",
  ][i],
  scale:
    i === 0 ? "区间/等级" : i === 3 || i === 7 ? "标准化量表" : "李克特量表",
  stage: "小学、初中、高中",
  frequency: i % 3 === 0 ? "每学期" : "每学年",
  owner: ["王丽", "李明", "李明", "张华", "张华", "陈强", "陈强", "刘洋"][i],
  status: i === 4 ? "试运行" : "启用",
  type: i < 4 ? "核心指标" : "诊断指标",
}));
export const students: RecordRow[] = [
  "李梓涵",
  "王思睿",
  "陈奕辰",
  "刘雨欣",
  "张子墨",
  "赵心怡",
  "周嘉诚",
  "黄诗涵",
  "孙一诺",
  "徐子轩",
  "林沐阳",
  "何依然",
  "唐浩然",
  "吴佳怡",
  "郑宇宸",
].map((name, i) => ({
  id: `202310${String(i + 1).padStart(2, "0")}`,
  name,
  school: [
    "西湖第一中学",
    "西湖第一中学",
    "西湖第一中学",
    "文新中学",
    "文新中学",
    "行知中学",
    "行知中学",
    "紫金港中学",
    "紫金港中学",
    "西溪中学",
    "西溪中学",
    "之江一中",
    "之江一中",
    "绿城育华学校",
    "绿城育华学校",
  ][i],
  risk: i === 4 ? "高风险" : i % 3 === 1 ? "中风险" : "低风险",
  grade: "九年级",
  stage: "初中",
  class: "（3）班",
  score: 82.6 - i * 0.7,
  status: "已建档",
}));
export const risks: RecordRow[] = [
  "高一（3）班",
  "初二（6）班",
  "六年级（2）班",
  "高二（1）班",
  "初三（4）班",
  "五年级（5）班",
  "高一（8）班",
  "初一（3）班",
].map((name, i) => ({
  id: `R${i}`,
  name,
  school: [
    "西湖高级中学",
    "翠苑中学",
    "文三小学",
    "学军中学",
    "保俶塔实验中学",
    "求是小学",
    "杭二中",
    "西溪中学",
  ][i],
  grade: ["高一", "初二", "六年级", "高二", "初三", "五年级", "高一", "初一"][
    i
  ],
  risk: i < 2 ? "高风险" : i < 5 ? "中风险" : "低风险",
  topic: [
    "心理健康、学习动力",
    "学业表现、行为规范",
    "学习动力、人际关系",
    "心理健康、学业表现",
    "学业表现、升学压力",
    "行为规范、情绪管理",
    "学习动力",
    "人际关系、情绪管理",
  ][i],
  count: [12, 9, 7, 6, 8, 5, 4, 4][i],
  status: i % 3 === 0 ? "方案已制定" : i % 3 === 1 ? "跟踪中" : "未制定",
}));
export const metadata: RecordRow[] = [
  "stu_id",
  "stu_gender",
  "stu_grade",
  "stu_class",
  "school_id",
  "math_score",
  "chinese_score",
  "eng_score",
].map((name, i) => ({
  id: `M${i}`,
  name,
  label: [
    "学生ID",
    "学生性别",
    "年级",
    "班级",
    "学校ID",
    "数学成绩",
    "语文成绩",
    "英语成绩",
  ][i],
  type: i < 5 ? "字符串" : "数值",
  source: i < 5 ? "学籍系统" : "学业质量测评",
  missing: i < 5 ? "-9" : "-1, -9",
  wave: i < 5 ? "多波次" : "2024秋季",
  owner: ["李明", "李明", "王芳", "王芳", "张伟", "陈静", "陈静", "陈静"][i],
  status: "已启用",
}));
export const issues: RecordRow[] = [
  "学生身高存在较高缺失率（>5%）",
  "发现重复的学生ID",
  "数学成绩存在异常高值（>150）",
  "毕业年级学生仍有转入记录",
  "体重指数(BMI)超出合理范围",
  "性别与生理指标不匹配",
  "家长受教育程度缺失较多",
  "学校ID与名称不匹配",
].map((name, i) => ({
  id: `Q${i}`,
  name,
  type: [
    "缺失值",
    "重复ID",
    "异常值",
    "逻辑冲突",
    "异常值",
    "逻辑冲突",
    "缺失值",
    "重复ID",
  ][i],
  variable: [
    "stu_height",
    "stu_id",
    "math_score",
    "stu_grade",
    "bmi",
    "stu_gender",
    "parent_edu",
    "school_id",
  ][i],
  count: [1238, 86, 42, 17, 103, 28, 567, 23][i],
  level: i % 3 === 0 ? "高" : "中",
  status:
    i === 3 || i === 6 ? "已解决" : i === 2 || i === 7 ? "处理中" : "待处理",
  wave: "2024秋季",
}));
export const notices = [
  "关于开展2024年秋季学生发展监测数据应用工作的通知",
  "西湖区学生心理健康教育工作推进会会议通知",
  "2024年秋季学生发展评价数据表更新说明",
  "关于做好各学年、请各学校及时开展校内反馈",
];
export const roles = [
  "教育局管理员",
  "区县管理员",
  "学校管理员",
  "班主任",
  "任课教师",
  "心理教师",
  "数据分析师",
  "系统运维",
];
export const ranks = [
  89.2, 86.7, 84.5, 82.1, 80.6, 78.4, 76.8, 74.2, 72.1, 69.5,
];
