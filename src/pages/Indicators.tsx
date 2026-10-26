import { bureauResourceSummary } from '../services/pageSummaries';
import { downloadCsv } from '../services/api';
import { useState } from "react";
import {
  Metrics,
  Panel,
  Button,
  Table,
  Tabs,
  Badge,
  Actions,
  More,
  Icon,
  status,
} from "../components/ui";
import type { PageProps } from "./types";
import type { RecordRow } from "../data/mock";
export default function Indicators({ rows, onAction }: PageProps) {
  const [tab, setTab] = useState("全部指标"),
    [selected, setSelected] = useState<RecordRow | null>(null);
  
  const categories=['全部指标','核心指标','诊断指标','背景变量'];
  const shown=tab==='全部指标'?rows:rows.filter(r=>r.type===tab);
  const currentRow=shown.find(r=>r.id===selected?.id)||shown[0];

  return (
    <><Metrics items={bureauResourceSummary('indicators',shown)||[]}/><div className="grid indicator-layout">
      <div className="stack">
        <Panel
          title="指标库"
          className="indicator-library"
          actions={
            <>
              <Button icon="Download" disabled={!shown.length} onClick={()=>downloadCsv('当前筛选指标',shown)}>导出指标</Button>
              <Button primary icon="Plus" onClick={() => onAction("新增指标")}>
                新增指标
              </Button>
              <Button icon="Upload" onClick={() => onAction("批量导入")}>
                批量导入
              </Button>
              <Button icon="Send" onClick={() => onAction("版本发布")}>
                版本发布
              </Button>
              <Button
                icon="BookOpen"
                onClick={() => onAction("查看口径", currentRow)}
              >
                查看口径
              </Button>
            </>
          }
        >
          <Tabs
            items={categories}
            value={tab}
            onChange={(v) => {
              setTab(v);
              setSelected(null);
            }}
          />
          <p className="chart-caption">当前筛选共 {rows.length} 项演示指标，当前分类 {shown.length} 项。</p>
          <Table
            checkable
            columns={[
              { key: "id", title: "指标编码" },
              { key: "name", title: "指标名称" },
              { key: "dimension", title: "所属维度" },
              { key: "scale", title: "测量等级" },
              { key: "stage", title: "适用年级" },
              { key: "frequency", title: "采集频率" },
              { key: "owner", title: "责任人" },
              status,
              {
                key: "actions",
                title: "操作",
                render: (r) => (
                  <Actions
                    row={r}
                    onAction={(a, r) =>
                      a === "查看" ? setSelected(r!) : onAction(a, r)
                    }
                  />
                ),
              },
            ]}
            rows={shown}
            selected={currentRow?.id}
            onSelect={setSelected}
          />
        </Panel>
        <div className="grid indicator-bottom">
          <Panel
            title="量表 / 工具管理"
            actions={<More onClick={() => onAction("量表工具")}>更多</More>}
          >
            <Table
              compact
              columns={[
                { key: "name", title: "工具名称" },
                { key: "type", title: "工具类型" },
                { key: "stage", title: "适用年级" },
                { key: "count", title: "题目数量" },
                status,
                {
                  key: "actions",
                  title: "操作",
                  render: (r) => <Actions row={r} onAction={onAction} />,
                },
              ]}
              rows={[
                "中小学生学习动机量表",
                "中学生心理健康量表（MHT）",
                "学生社会适应性评估量表",
                "学生综合素质评价量表",
              ].map((name, i) => ({
                id: `scale${i}`,
                name,
                type: i < 2 ? "标准化量表" : "自编量表",
                stage: i % 2 ? "初中、高中" : "小学、初中",
                count: [28, 60, 32, 24][i],
                status: i === 2 ? "试运行" : "启用",
              }))}
            />
          </Panel>
          <Panel
            title="主题维度配置"
            actions={<More onClick={() => onAction("主题维度配置")}>更多</More>}
          >
            <Table
              compact
              columns={[
                {
                  key: "name",
                  title: "主题名称",
                  render: (r) => (
                    <span className="icon-text">
                      <Icon name={String(r.icon)} size={17} />
                      {r.name}
                    </span>
                  ),
                },
                { key: "dimensions", title: "包含维度" },
                { key: "count", title: "指标数量" },
                status,
                {
                  key: "actions",
                  title: "操作",
                  render: (r) => <Actions row={r} onAction={onAction} />,
                },
              ]}
              rows={[
                "学业能力",
                "社会情感",
                "身心健康",
                "社会责任",
                "学习动力",
                "发展背景",
              ].map((name, i) => ({
                id: `theme${i}`,
                name,
                dimensions: `${[3, 4, 3, 3, 2, 4][i]}个维度`,
                count: [68, 72, 52, 48, 32, 62][i],
                status: "启用",
                icon: [
                  "GraduationCap",
                  "Heart",
                  "ShieldCheck",
                  "Users",
                  "ChartNoAxesColumn",
                  "Grid2X2",
                ][i],
              }))}
            />
          </Panel>
        </div>
      </div>
      {currentRow&&<Panel
        title="指标详情"
        className="indicator-detail"
        actions={
          <Button
            primary
            small
            icon="Pencil"
            onClick={() => onAction("编辑", currentRow)}
          >
            编辑
          </Button>
        }
      >
        {currentRow ? (
          <>
            <h2 className="detail-name">
              {currentRow.name}
              <Badge>
                {currentRow.status === "启用" ? "已启用" : currentRow.status}
              </Badge>
            </h2>
            <p className="muted">指标编码：{currentRow.id}</p>
            {[
              {
                icon: "FileText",
                title: "指标定义",
                content: `反映学生在${currentRow.name === "学业成绩水平" ? "国家课程学习中的学业成绩表现，包括语文、数学、英语等主要学科的综合成绩水平" : currentRow.name + "方面的发展状况，为区域教育评价与精准支持提供依据"}。`,
              },
              {
                icon: "Database",
                title: "数据来源",
                content: "学校教学管理系统、区教育云平台",
              },
              {
                icon: "ChartLine",
                title: "计分规则",
                content:
                  "采用标准化处理的学科成绩，按区域统一规则换算为 0-100分，分为五个等级：A（90-100）、B（80-89）、C（70-79）、D（60-69）、E（<60）。",
              },
              {
                icon: "GraduationCap",
                title: "适用年级",
                content: String(currentRow.stage),
              },
              {
                icon: "Grid2X2",
                title: "使用场景",
                content:
                  "用于区域学生学业发展水平监测、学业预警、评价分析及教育决策支持。",
              },
            ].map((d) => (
              <div className="detail-block" key={d.title}>
                <Icon name={d.icon} size={23} />
                <div>
                  <h3>{d.title}</h3>
                  <p>{d.content}</p>
                </div>
              </div>
            ))}
          </>
        ) : (
          <p className="empty-state">请选择一个指标</p>
        )}
      </Panel>}
    </div></>
  );
}
