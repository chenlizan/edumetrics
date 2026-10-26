import { useEffect, useState } from "react";
import { Panel, Button, Table, Tabs, Badge, More, SearchBox, Icon, Select, Progress, Legend } from "../components/ui";
import { QualityTrend } from "../components/charts";
import { api } from "../services/api";
import type { RecordRow } from "../data/mock";
import type { PageProps } from "./types";
export default function Governance({ rows, onAction }: PageProps) {
  const [issues, setIssues] = useState<RecordRow[]>([]);
  useEffect(() => { let alive = true; api.list("issues").then(r => { if (alive) setIssues(r); }); return () => { alive = false; }; }, [rows]);
  const [search, setSearch] = useState(""), [issueType, setIssueType] = useState("全部"), [issueStatus, setIssueStatus] = useState("全部"), [tab, setTab] = useState("ID映射");
  return <div className="grid governance-layout"><div className="stack">
        <Panel
          title="元数据与变量定义（共 1,382 条）"
          actions={
            <>
              <SearchBox
                placeholder="搜索变量名或中文名称..."
                value={search}
                onChange={setSearch}
              />
              <Button
                primary
                small
                icon="Plus"
                onClick={() => onAction("新建规则")}
              >
                新建规则
              </Button>
              <Button
                small
                icon="SlidersHorizontal"
                onClick={() => onAction("批量修复")}
              >
                批量修复
              </Button>
              <Button
                small
                icon="Download"
                onClick={() => onAction("导出质量报告")}
              >
                导出质量报告
              </Button>
            </>
          }
        >
          <Table
            checkable
            columns={[
              { key: "name", title: "变量名" },
              { key: "label", title: "中文名称" },
              { key: "type", title: "类型" },
              { key: "source", title: "来源" },
              { key: "missing", title: "缺失代码" },
              { key: "wave", title: "波次" },
              { key: "owner", title: "责任人" },
              {
                key: "action",
                title: "操作",
                render: (r) => (
                  <button
                    className="text-link"
                    onClick={() => onAction("元数据详情", r)}
                  >
                    详情
                  </button>
                ),
              },
            ]}
            rows={rows.filter((r) =>
              (r.name + String(r.label)).includes(search),
            )}
          />
        </Panel>
        <Panel
          title="质量问题列表（共 1,560 条）"
          actions={<>
            <span>问题类型</span><Select options={["全部", "缺失值", "重复ID", "异常值", "逻辑冲突"]} value={issueType} onChange={setIssueType} />
            <span>状态</span><Select options={["全部", "待处理", "处理中", "已解决"]} value={issueStatus} onChange={setIssueStatus} />
          </>}

        >
          <Table
            checkable
            columns={[
              { key: "index", title: "序号", render: (_, i) => i + 1 },
              {
                key: "type",
                title: "问题类型",
                render: (r) => <Badge>{r.type}</Badge>,
              },
              { key: "name", title: "问题描述" },
              { key: "variable", title: "变量名" },
              { key: "count", title: "涉及数据量" },
              {
                key: "level",
                title: "严重程度",
                render: (r) => (
                  <span className="severity">
                    <i className={r.level === "高" ? "red" : "orange"} />
                    {r.level}
                  </span>
                ),
              },
              {
                key: "status",
                title: "状态",
                render: (r) => <Badge>{r.status}</Badge>,
              },
              { key: "wave", title: "发现波次" },
              {
                key: "action",
                title: "操作",
                render: (r) => (
                  <button
                    className="text-link"
                    onClick={() =>
                      onAction(
                        r.status === "已解决" ? "质量问题详情" : "处理质量问题",
                        r,
                      )
                    }
                  >
                    {r.status === "已解决" ? "查看" : "处理"}
                  </button>
                ),
              },
            ]}
            rows={issues.filter(r => (issueType === "全部" || r.type === issueType) && (issueStatus === "全部" || r.status === issueStatus))}
          />
        </Panel>
</div><div className="stack">
        <Panel
          title={
            <>
              数据质量概览 <small>（2024年秋季监测）</small>
            </>
          }
          actions={
            <More onClick={() => onAction("数据质量详情")}>查看详情</More>
          }
        >
          <div className="quality-metrics">
            {["缺失率", "重复ID", "异常值", "逻辑冲突"].map((n, i) => (
              <div className={["red", "blue", "orange", "purple"][i]} key={n}>
                <div>
                  <Icon
                    name={
                      ["Database", "FileText", "TriangleAlert", "Workflow"][i]
                    }
                    size={25}
                  />
                  <span>
                    {n}
                    <b>{[2.8, 0.6, 1.9, 0.7][i]}%</b>
                  </span>
                </div>
                <small>
                  较上次{" "}
                  <em className="positive">-{[1.2, 0.3, 0.8, 0.4][i]}% ↓</em>
                </small>
              </div>
            ))}
          </div>
          <div className="quality-title">
            <h3>近四次波次数据质量趋势</h3>
            <Legend
              items={["缺失率", "重复ID", "异常值", "逻辑冲突"]}
              colors={["#ff5a77", "#38a8ff", "#ffaa52", "#ad7af8"]}
            />
          </div>
          <QualityTrend />
        </Panel>
        <Panel
          title="ID映射与口径管理"
          actions={
            <Tabs
              items={["ID映射", "口径管理", "变更记录"]}
              value={tab}
              onChange={setTab}
              small
            />
          }
        >
          {tab === "ID映射" ? (
            <div className="grid mapping-grid">
              <div>
                <h3>映射完成情况</h3>
                {["学生ID映射", "学校ID映射", "波次ID映射"].map((n, i) => (
                  <div className="mapping-line" key={n}>
                    <Icon
                      name={["User", "School", "ClipboardList"][i]}
                      size={18}
                    />
                    <span>{n}</span>
                    <Progress value={i ? 100 : 96.8} />
                    <button className="text-link" onClick={() => onAction(n)}>
                      查看
                    </button>
                  </div>
                ))}
              </div>
              <div>
                <h3>近期ID变更事件</h3>
                {["转入", "转出", "更名", "合并", "拆分"].map((n, i) => (
                  <div className="id-event" key={n}>
                    <Badge>{n}</Badge>
                    <small>2024-10-{12 - i * 2}</small>
                    <span>
                      西湖区第
                      {["一中学", "二小学", "七中学", "三小学", "五小学"][i]}
                    </span>
                    <button
                      className="text-link"
                      onClick={() =>
                        onAction("变更详情", {
                          id: n,
                          name: `${n} · 西湖区学校`,
                          status: "已完成",
                        })
                      }
                    >
                      查看
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <Table
              compact
              columns={[
                {
                  key: "name",
                  title: tab === "口径管理" ? "统计口径" : "变更事项",
                },
                { key: "definition", title: "说明" },
                {
                  key: "status",
                  title: "状态",
                  render: (r) => <Badge>{r.status}</Badge>,
                },
              ]}
              rows={["学生覆盖数", "发展指数", "风险学生占比"].map(
                (name, i) => ({
                  id: name,
                  name,
                  definition: [
                    "区域在籍学生去重计数",
                    "当前样本监测综合指数的有效值均值",
                    "预警人数 / 监测学生数",
                  ][i],
                  status: "启用",
                }),
              )}
            />
          )}
        </Panel>
        <Panel
          title="版本与审计日志"
          actions={<More onClick={() => onAction("版本日志")}>更多</More>}
        >
          <Table
            compact
            columns={[
              { key: "version", title: "版本号" },
              { key: "date", title: "发布时间" },
              { key: "owner", title: "发布人" },
              { key: "name", title: "更新内容" },
              { key: "scope", title: "影响范围" },
              {
                key: "action",
                title: "操作",
                render: (r) => (
                  <button
                    className="text-link"
                    onClick={() => onAction("查看", r)}
                  >
                    查看
                  </button>
                ),
              },
            ]}
            rows={[
              "更新学业质量测评数据口径，新增3条质量规则",
              "修复学生ID映射冲突问题",
              "新增体质健康数据缺失规则",
              "优化学籍信息检测规则，调整阈值",
            ].map((name, i) => ({
              id: `v${i}`,
              name,
              version: ["v2024.10.2", "v2024.10.1", "v2024.09.1", "v2024.07.2"][
                i
              ],
              date: `2024-${11 - i}-18 16:20`,
              owner: ["张建国", "李明", "王芳", "陈静"][i],
              scope: ["全区", "学生数据", "体质健康", "学业成绩"][i],
            }))}
          />
        </Panel>
</div></div>;
}
