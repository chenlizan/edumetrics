import { assessmentRecord } from './assessment.ts';
import { bureauResourceSummary } from './pageSummaries.ts';
import {
  tasks,
  waves,
  indicators,
  students,
  risks,
  metadata,
  issues,
  roles,
  schools,
} from "../data/mock.ts";
import type { Metric, RecordRow } from "../data/mock.ts";
import { requireUser } from "./auth.ts";
import { legacyStore, mutateMock, mockToday, domain } from "./mockStore.ts";
import { inScope } from "./access.ts";
import { DEMO_DATE } from "../data/demoConfig.ts";
import { SCHOOL_NAME } from "../data/roleFixtures.ts";
export type Resource =
  | "tasks"
  | "waves"
  | "indicators"
  | "students"
  | "risks"
  | "metadata"
  | "issues"
  | "roles"
  | "schools";
export type Filters = Record<string, string>;
export interface DataService {
  list(resource: Resource, filters?: Filters): Promise<RecordRow[]>;
  save(resource: Resource, row: RecordRow): Promise<RecordRow>;
  overview(resource: Resource, filters?: Filters): Promise<{ rows: RecordRow[]; metrics: Metric[] }>;
  transitionRisk(id: string, action: RiskAction, note: string): Promise<RecordRow>;
}
const regionalSchools = [SCHOOL_NAME, ...schools.slice(1), ...risks.map(r => String(r.school)).filter(name => name !== "西湖高级中学")].filter((name,i,all)=>all.indexOf(name)===i);
const seed: Record<Resource, RecordRow[]> = {
  tasks,
  waves,
  indicators,
  students,
  risks,
  metadata,
  issues,
  roles: roles.map((name, i) => ({
    id: `role-${i}`,
    name,
    status: "启用",
    count: [12, 28, 102, 56, 210, 18, 15, 8][i],
  })),
  schools: regionalSchools.map((name, i) => ({
    id: `school-${i}`,
    name,
    status: "正常",
    stage: "初中",
    type: "初级中学",
    district: "西湖区",
    students: 2368 + i * 103,
  })),
};
let data = structuredClone(seed);
for (const [resource, rows] of Object.entries(data))
  rows.forEach((row, i) => {
    row.year = String(row.date || row.start || "2024").slice(0, 4);
    row.wave = row.wave || "2024年秋季监测（第2次）";
    row.theme =
      row.dimension ||
      row.topic ||
      ["身心健康", "学业能力", "社会责任", "实践创新", "人文素养"][i % 5];
    row.department = ["基础教育科", "教育研究院", "教育技术中心"][i % 3];
    row.domain =
      resource === "metadata" ? (i < 5 ? "学籍数据" : "学业质量") : "学业质量";
  });
export const MOCK_TODAY = DEMO_DATE;
export type RiskAction = "记录行动" | "制定方案" | "开始跟踪" | "提交复核" | "退回跟踪" | "复核通过" | "结案";
export const riskTransitions: Record<string, Partial<Record<RiskAction, string>>> = {
  未制定: { 制定方案: "方案已制定" },
  方案已制定: { 开始跟踪: "跟踪中" },
  跟踪中: { 提交复核: "待复核" },
  待复核: { 退回跟踪: "跟踪中", 复核通过: "待结案" },
  待结案: { 结案: "已结案" },
};
export const riskActions = (row: RecordRow) => Object.keys(riskTransitions[String(row.status)] || {}) as RiskAction[];
export const isOverdue = (row: RecordRow) => row.status !== "已结案" && row.status !== "已完成" && String(row.dueDate || row.end || "9999") < mockToday();
data.risks.forEach((row, i) => {
  row.stage = String(row.grade).startsWith("高") ? "高中" : String(row.grade).startsWith("初") ? "初中" : "小学";
  row.class = String(row.name).match(/（.*）/)?.[0] + "班";
  row.owner = ["李芳", "王强", "陈敏"][i % 3];
  row.dueDate = ["2024-11-18", "2024-11-25", "2024-11-19", "2024-12-01"][i % 4];
  row.theme = ["身心健康", "学业能力", "学业能力", "身心健康", "学业能力", "社会责任", "学业能力", "身心健康"][i];
  row.total = 48 + i;
  row.score = 78 + i * .6;
  row.beforeRisk = 82.1 - i;
  row.afterRisk = 64.3 - i;
  row.beforeMotivation = 76.8 - i;
  row.afterMotivation = 68.5 + i;
  row.history = "2024-10-15｜建立预警档案";
  if (i === 3) row.status = "待复核";
  if (i === 7) row.status = "待结案";
});
// Stable identity fields support the same permission scope as all role pages.
for (const [resource, rows] of Object.entries(data)) rows.forEach((row, i) => {
  row.regionId = "westlake";
  row.schoolId = resource === "schools" ? row.id : `school-${row.school === "西湖高级中学" || row.school === schools[0] ? 0 : Math.max(0, regionalSchools.indexOf(String(row.school)))}`;
  if (row.schoolId === "school-0" && row.school) row.school = SCHOOL_NAME;
  if (["students", "risks"].includes(resource)) row.classId = resource === "risks" && i === 0 ? "class-6" : `regional-class-${row.id}`;
});
data.students = structuredClone(domain.pupils.map(assessmentRecord));
data = legacyStore(data) as Record<Resource, RecordRow[]>;

export function metricChange(before: number, after: number, higherIsBetter: boolean) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return { direction: "暂无数据", percent: null, improved: null };
  const delta = after - before;
  return { direction: delta > 0 ? "上升" : delta < 0 ? "下降" : "持平", percent: before === 0 ? null : Math.abs(delta / before * 100), improved: delta === 0 ? null : (delta > 0) === higherIsBetter };
}
export function riskEvaluation(row: RecordRow) {
  return [
    { name: "心理健康风险指数", before: Number(row.beforeRisk), after: Number(row.afterRisk), higherIsBetter: false },
    { name: "学习动力指数", before: Number(row.beforeMotivation), after: Number(row.afterMotivation), higherIsBetter: true },
  ].map(item => ({ ...item, ...metricChange(item.before, item.after, item.higherIsBetter) }));
}
export function summarize(resource: Resource, rows: RecordRow[]): Metric[] {
  const make = (label: string, value: number | string, icon: string, color = "blue", unit = "项"): Metric => ({ label, value: String(value), icon, color, unit, foot: "当前筛选范围 · 演示样本" });
  const specific=bureauResourceSummary(resource,rows);
  if(specific)return specific;
  if (resource === "risks") return [
    make("预警班级", new Set(rows.map(r=>r.classId)).size, "School", "blue", "个"),
    make("预警学生", rows.reduce((n,r) => n + Number(r.count || 0),0), "TriangleAlert", "red", "人"),
    make("逾期未结案", rows.filter(isOverdue).length, "Clock", "orange"),
    make("待复核", rows.filter(r => r.status === "待复核").length, "ClipboardList", "purple"),
    make("已结案", rows.filter(r => r.status === "已结案").length, "CircleCheck", "green"),
  ];
  return [make("当前记录", rows.length, "FileText"), make("涉及学校", new Set(rows.map(r => r.school).filter(Boolean)).size, "School", "blue", "所"), make("已完成 / 启用", rows.filter(r => ["已完成", "已解决", "启用"].includes(String(r.status))).length, "CircleCheck", "green"), make("待处理", rows.filter(r => !["已完成", "已解决", "启用"].includes(String(r.status))).length, "Clock", "orange")];
}
/** Aggregates only the supplied permitted, filtered student cohort. */
export function cohortSummary(pupils:RecordRow[],key='schoolId'):RecordRow[] {
 pupils=pupils.map(assessmentRecord);
 const ids=[...new Set(pupils.map(p=>String(p[key])))];
 return ids.map(id=>{const members=pupils.filter(p=>String(p[key])===id);const mean=(field:string)=>{const values=members.map(p=>p[field]).filter(v=>v!==null&&v!==undefined&&v!=='').map(Number).filter(Number.isFinite);return values.length?+(values.reduce((a,b)=>a+b,0)/values.length).toFixed(1):null;};const score=mean('score'),previous=mean('previous');
 return {id,name:String(members[0]?.[key==='classId'?'class':'school']),schoolId:members[0]?.schoolId,school:members[0]?.school,regionId:members[0]?.regionId,stage:[...new Set(members.map(p=>p.stage))].join('、'),status:'正常',total:members.length,students:members.length,count:members.filter(p=>p.risk==='重点关注').length,score:score??'—',previous:previous??'—',added:score===null||previous===null?'—':+(score-previous).toFixed(1)};});
}
export function schoolNames(){return [...new Set(domain.classes.map(c=>String(c.school)))];}
export function dashboardMetrics(rows: RecordRow[], pupils?:RecordRow[]): Metric[] {
  const make = (label: string, value: string, unit: string, icon: string, color = "blue"): Metric => ({label, value, unit, icon, color, foot: "当前筛选范围 · 演示样本"});
  const classes = pupils?cohortSummary(pupils,'classId'):[...new Map(rows.map(r=>[r.classId||r.id,r])).values()];
  const total = classes.reduce((n,r) => n + Number(r.total || 0),0);
  const scoredClasses=classes.filter(r=>Number.isFinite(Number(r.score))),scoredTotal=scoredClasses.reduce((n,r)=>n+Number(r.total||0),0);
  return [
    make("样本学生", String(total), "人", "GraduationCap"),
    make("样本学校", String(new Set((pupils||rows).map(r=>r.school)).size), "所", "School"),
    make("监测班级", String(classes.length), "个", "Building2"),
    make("风险预警学生", String(pupils?pupils.filter(p=>p.risk==='重点关注').length:rows.reduce((n,r)=>n+Number(r.count || 0),0)), "人", "TriangleAlert", "red"),
    make("平均发展指数", scoredTotal ? (scoredClasses.reduce((n,r)=>n+Number(r.score)*Number(r.total),0)/scoredTotal).toFixed(1) : "—", "", "ChartNoAxesColumn", "purple"),
  ];
}
export function filterRows(rows: RecordRow[], filters: Filters = {}) {
  return rows.filter((row) =>
    Object.entries(filters).every(([key, value]) => {
      if (!value || value.startsWith("全部") || value.startsWith("全区"))
        return true;
      if (key === "year") return String(row.year).startsWith(value.slice(0, 4));
      if (key === "wave")
        return (
          row.wave === "多波次" ||
          String(row.wave).includes(value) ||
          value.includes(String(row.wave))
        );
      if (key === "search")
        return Object.values(row).some((v) => String(v).includes(value));
      if (key === "grade") value = value.replace("七年级", "初一").replace("八年级", "初二").replace("九年级", "初三");
      return row[key] !== undefined && String(row[key]).includes(value);
    }),
  );
}
const delay = () => new Promise((resolve) => setTimeout(resolve, 120));
/** Replace this adapter with an HTTP implementation of DataService when the backend is ready. */
export const api: DataService = {
  async list(resource, filters = {}) {
    await delay();
    const user = requireUser(["bureau"]);
    if (["roles", "metadata", "issues", "indicators"].includes(resource) && user.role !== "bureau") throw new Error("当前角色无权访问此数据");
    if(resource==='schools') {
      const groups=cohortSummary(filterRows(domain.pupils.filter(r=>inScope(r,user)).map(assessmentRecord),filters));
      if(!Object.values(filters).some(v=>v&&!v.startsWith('全部'))) for(const info of domain.schoolInfo.filter(r=>inScope(r,user)))if(!groups.some(s=>s.id===info.schoolId))groups.push({...info,id:String(info.schoolId),total:0,students:0,count:0,score:'—',previous:'—',added:'—'});
      return structuredClone(groups.map(r=>({...r,district:'西湖区',type:String(r.stage).includes('、')?'多学段学校':r.stage==='高中'?'普通高中':r.stage==='小学'?'小学':'初级中学'})));
    }
    const rows = resource === "students" ? domain.pupils.map(r => ({...assessmentRecord(r), wave: r.wave || "2024年秋季监测（第2次）", year: r.year || "2024"})) : resource === "risks" ? domain.cases.map(r=>{
      const pupils=domain.pupils.filter(p=>p.classId===r.classId).map(assessmentRecord),cls=domain.classes.find(c=>c.id===r.classId);
      return {...r,name:`${r.class} · ${r.name}`,studentName:r.name,school:cls?.school||SCHOOL_NAME,topic:r.type,count:1,total:pupils.length,score:pupils.length?+(pupils.reduce((sum,p)=>sum+Number(p.score),0)/pupils.length).toFixed(1):0};
    }) : resource === "tasks" ? [...data.tasks,...domain.assignments.filter(a=>a.kind==='report'&&!data.tasks.some(r=>r.id===a.id))].map(r=>{
      const task=domain.assignments.find(a=>a.id===r.id),submissions=domain.submissions.filter(s=>s.assignmentId===r.id);
      return {...r,type:r.type||'监测填报',start:r.start||r.date,end:r.end||r.dueDate,sample:r.sample||domain.pupils.filter(p=>p.schoolId===r.schoolId).length,progress:task&&submissions.length?+(submissions.filter(s=>s.status==='已通过').length/submissions.length*100).toFixed(1):r.progress,status:task?.status==='已完成'?'已完成':r.status};
    }) : data[resource];
    return structuredClone(filterRows(rows.filter(row => inScope(row, user)), filters));
  },
  async overview(resource, filters = {}) {
    const rows = await this.list(resource, filters);
    return { rows, metrics: summarize(resource, rows) };
  },
  async transitionRisk(id, action, note) {
    await delay();
    const user = requireUser(["bureau"]);
    const row = domain.cases.find(r => r.id === id && inScope(r, user));
    if (!row) throw new Error("预警对象不存在");
    const next = action === "记录行动" && row.status !== "已结案" ? row.status : riskTransitions[String(row.status)]?.[action];
    if (!next) throw new Error("状态已变化，请刷新后重试");
    if (!note.trim()) throw new Error("请填写处理说明或复核依据");
    if (!row.owner || !row.dueDate) throw new Error("请先补充负责人和截止日期");
    return mutateMock(() => {
      row.status = next;
      row.history = `${row.history || ""}\n${mockToday()}｜${user.name}｜${action}：${note.trim()}`;
      return row;
    });
  },
  async save(resource, row) {
    await delay();
    const user = requireUser(["bureau"]);
    if(resource==='risks') {
      const existing=domain.cases.find(r=>r.id===row.id&&inScope(r,user));
      if(!existing||row.status!==undefined&&row.status!==existing.status) throw new Error("请使用干预状态流转接口变更状态");
      return mutateMock(()=>{for(const key of ['owner','dueDate','plan','note'])if(row[key]!==undefined)existing[key]=row[key];return existing;});
    }
    if(resource==='schools') return mutateMock(()=>{
      const existing=domain.schoolInfo.find(s=>s.schoolId===row.id);
      if(existing&&!inScope(existing,user))throw new Error('无权编辑学校');
      const saved={...existing,id:row.id,name:row.name.trim(),schoolId:row.id,regionId:user.regionId,status:row.status||existing?.status||'正常',stage:row.stage||existing?.stage};
      if(existing)Object.assign(existing,saved);else domain.schoolInfo.push(saved);
      for(const records of Object.values(domain))for(const related of records)if(related.schoolId===saved.schoolId&&related.id!==saved.id)related.school=saved.name;
      return saved;
    });
    if(resource==='students') {
      const existing=domain.pupils.find(p=>p.id===row.id&&inScope(p,user));
      if(!existing)throw new Error('学生不存在或无权编辑');
      return mutateMock(()=>{for(const key of ['name','phone','tags','risk'])if(row[key]!==undefined)existing[key]=row[key];domain.cases.filter(c=>c.studentId===existing.id).forEach(c=>c.name=existing.name);return existing;});
    }
    const index = data[resource].findIndex((item) => item.id === row.id);
    if (index >= 0 && !inScope(data[resource][index], user)) throw new Error("无权编辑此记录");
    if (row.regionId && row.regionId !== user.regionId) throw new Error("不能修改区域归属");
    return mutateMock(() => {
      const saved: RecordRow = { ...data[resource][index], ...row, regionId: user.regionId, schoolId: row.schoolId || data[resource][index]?.schoolId || "school-0" };
      if (index < 0) data[resource].unshift(saved);
      else data[resource][index] = saved;
      if (resource === "tasks" && ["进行中", "已发布"].includes(String(saved.status)) && !domain.assignments.some(a => a.id === saved.id)) {
        domain.assignments.unshift({ ...saved, kind: "report", ownerRole: "bureau", schoolId: "school-0", classId: "class-6", school: SCHOOL_NAME, class: "高一（3）班", wave: "2024年秋季监测（第2次）", status: "已发布", dueDate: saved.dueDate || "2024-11-25" });
        domain.classes.filter(c => c.schoolId === "school-0").forEach(c => domain.submissions.push({ id: `submission-${saved.id}-${c.id}`, name: String(c.name), assignmentId: saved.id, regionId: user.regionId, schoolId: c.schoolId, classId: c.id, class: c.name, grade: c.grade, stage: c.stage, status: "待提交", progress: 0 }));
      }
      return saved;
    });
  },
};
export function csvContent(rows: RecordRow[]): string {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const encode = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[=+@\t\r]/.test(s) || /^-(?!\d)/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return (
    "\uFEFF" +
    [
      keys.map(encode).join(","),
      ...rows.map((row) => keys.map((k) => encode(row[k])).join(",")),
    ].join("\r\n")
  );
}
export function downloadCsv(title: string, rows: RecordRow[]) {
  const url = URL.createObjectURL(
    new Blob([csvContent(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
