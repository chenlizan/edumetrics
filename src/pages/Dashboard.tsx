import { useState } from "react";
import {
  Panel,
  Select,
  Table,
  Tabs,
  Badge,
  More,
  Icon,
} from "../components/ui";
import {
  LineChart,
  Bars,
} from "../components/charts";
import { notices } from "../data/mock";
import { isOverdue, MOCK_TODAY, cohortSummary } from "../services/api";
import { RadarPlot, Heatmap } from "../roles/Charts";
import { dimensionMeans, assessmentTrend, previousDimensionMeans, ASSESSMENT_LABELS } from "../services/platform";
import { DIMENSIONS } from "../data/roleFixtures";
import type { PageProps } from "./types";
export default function Dashboard({
  rows,
  pupils = [],
  onAction,
  onNavigate,
  filters = {},
}: PageProps) {
  const [riskSort, setRiskSort] = useState("风险比例"),
    [riskTab, setRiskTab] = useState("学校预警"),
    [period, setPeriod] = useState("近四次监测"),
    [comparisonStage, setComparisonStage] = useState("初中"),
    
    [grade, setGrade] = useState("全部学段"),
    [radar, setRadar] = useState("六维素养（整体）");
  const activeTheme = DIMENSIONS.indexOf(filters.theme || "");
  const allData=assessmentTrend(pupils);
  const scopedData=activeTheme<0?allData:[allData[activeTheme]||[]];
  const scopedNames=activeTheme<0?DIMENSIONS:[DIMENSIONS[activeTheme]];
  const classRows=cohortSummary(pupils,'classId');
  const riskGroups:import("../data/mock").RecordRow[]=cohortSummary(pupils,riskTab==='学校预警'?'schoolId':'classId').map(g=>({...g,count:rows.filter(r=>String(r[riskTab==='学校预警'?'schoolId':'classId'])===g.id).length}));
  const heatPupils=pupils.filter(p=>grade==='全部学段'||p.stage===grade);
  const grades=[...new Set(heatPupils.map(p=>String(p.grade)))];
  const stage = filters.stage && filters.stage !== "全部" ? filters.stage : comparisonStage;
  const compared = classRows.filter(r => r.stage === stage);
  const pending = rows.filter(r => r.status !== "已结案").sort((a,b) => Number(isOverdue(b)) - Number(isOverdue(a)));
  return (
    <>
      <Panel title="优先处理" actions={<button className="text-link" onClick={() => onNavigate?.("intervention", filters)}>进入干预工作台 →</button>}>
        <p className="scope-note">截至 {MOCK_TODAY} · 当前监测样本的待办事项，逾期优先</p>
        <div className="priority-cards">
          <div><span>待处理</span><strong>{pending.length}</strong><small>尚未结案的预警对象</small></div>
          <div><span>已逾期</span><strong className="negative">{pending.filter(isOverdue).length}</strong><small>需要督促责任人处理</small></div>
          <div><span>待审核</span><strong>{pending.filter(r => r.status === "待复核").length}</strong><small>核查执行证据与改进效果</small></div>
        </div>
        <Table columns={[
          {key:"school",title:"学校"},{key:"name",title:"待办对象"},{key:"owner",title:"负责人"},{key:"dueDate",title:"截止日期"},
          {key:"status",title:"状态",render:r=><Badge>{r.status}</Badge>},
          {key:"timeliness",title:"时效",render:r=><span className={isOverdue(r)?"negative":"muted"}>{isOverdue(r)?"已逾期":"期限内"}</span>},
          {key:"action",title:"操作",render:r=> <button className="text-link" onClick={()=>onNavigate?.("intervention", {school:String(r.school),grade:String(r.grade).replace("初一","七年级").replace("初二","八年级").replace("初三","九年级"),class:String(r.class)},r.id)}>去处理</button>}
        ]} rows={pending.slice(0,6)} />
      </Panel>
      <h2 className="section-heading">区域趋势与比较 <small>趋势图为演示参考；上方统计与待办使用同一筛选范围</small></h2>
      <div className="dashboard-grid">
        <Panel
          title="核心素养发展趋势"
          actions={
            <Select
              options={["近四次监测", "近两次监测"]}
              value={period}
              onChange={setPeriod}
            />
          }
        >
          <LineChart
            data={
              period === "近四次监测"
                ? scopedData
                : scopedData.map((v) => v.slice(2))
            }
            names={scopedNames}
            labels={
              period === "近四次监测" ? ASSESSMENT_LABELS : ASSESSMENT_LABELS.slice(-2)
            }
          />
        </Panel>
        <Panel
          title="同学段监测样本对比"
          actions={
            <>
              <Select
                label="比较学段"
                options={filters.stage && filters.stage !== "全部" ? [stage] : ["初中", "小学", "高中"]}
                value={stage}
                onChange={setComparisonStage}
              />
            </>
          }
        >
          <p className="scope-note">仅比较{stage} · 当前样本 {compared.length} 个班级 · 0–100分，非学校排名</p>
          {compared.length ? <Bars values={compared.map(r => Number(r.score))} labels={compared.map(r => String(r.name))} /> : <div className="empty-state">当前筛选下暂无同学段样本</div>}
        </Panel>
        <Panel
          title="学生素养维度雷达图"
          actions={
            <Select
              options={["六维素养（整体）", "学生素养画像"]}
              value={radar}
              onChange={setRadar}
            />
          }
        >
          <RadarPlot values={dimensionMeans(pupils)} comparison={previousDimensionMeans(pupils)}/>
        </Panel>
        <Panel
          title="各年级学生发展水平差异（发展指数）"
          actions={
            <Select
              options={["全部学段", "小学", "初中", "高中"]}
              value={grade}
              onChange={setGrade}
            />
          }
        >
          <div className="heat-stage" data-stage={grade}>
            <Heatmap labels={grades} values={grades.map(g=>dimensionMeans(heatPupils.filter(p=>p.grade===g)))}/>
          </div>
        </Panel>
        <Panel
          title="重点关注学校 / 班级（风险预警）"
          actions={<Select options={["风险比例", "风险学生数"]} value={riskSort} onChange={setRiskSort} />}
        >
          <Tabs
            items={["学校预警", "班级预警"]}
            value={riskTab}
            onChange={setRiskTab}
            small
          />
          <Table
            compact
            columns={[
              {
                key: "rank",
                title: "序号",
                render: (_, i) => (
                  <span className={`rank-badge rank-${i}`}>{i + 1}</span>
                ),
              },
              {
                key: "name",
                title: riskTab === "学校预警" ? "学校名称" : "班级名称",
              },
              { key: "count", title: "风险学生数" },
              {
                key: "ratio",
                title: "风险比例",
                render: (r) => <b className="negative">{r.ratio}</b>,
              },
              {
                key: "delta",
                title: "较上次",
                render: (r) => <span className="negative">{r.delta}</span>,
              },
            ]}
            rows={riskGroups.sort((a,b)=>riskSort==='风险比例'?Number(b.count)/Number(b.total)-Number(a.count)/Number(a.total):Number(b.count)-Number(a.count)).map(r=>({...r,ratio:Number(r.total)?`${(Number(r.count)/Number(r.total)*100).toFixed(1)}%`:'—',delta:'—'}))}
            onSelect={() => onNavigate?.("intervention")}
          />
        </Panel>
        <Panel
          title="区域学生发展水平分布"
          actions={<Select options={["发展总指数"]} />}
        >
          <Bars values={cohortSummary(pupils).map(s=>Number(s.score))} labels={cohortSummary(pupils).map(s=>s.name)} height={210}/><p className="chart-caption">当前筛选学校的平均发展指数 · 满分100</p>
        </Panel>
      </div>
      <div className="grid dashboard-bottom">
        <Panel
          title="公告与提醒"
          actions={<More onClick={() => onAction("公告与提醒")} />}
        >
          {notices.map((n, i) => (
            <button
              className="notice-line"
              key={n}
              onClick={() =>
                onAction("查看", {
                  id: `notice-${i}`,
                  name: n,
                  status: "已发布",
                  date: `2024-11-${18 - i * 3}`,
                })
              }
            >
              <Icon
                name={["TriangleAlert", "Lock", "TriangleAlert", "FileText"][i]}
                size={15}
              />
              <span>{n}</span>
              <time>2024-11-{18 - i * 3}</time>
            </button>
          ))}
        </Panel>
      </div>
    </>
  );
}
