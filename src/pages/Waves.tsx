import {
  Panel,
  Button,
  Table,
  Progress,
  Actions,
  Select,
  Legend,
  More,
  Icon,
  serial,
  status,
} from "../components/ui";
import { Schedule } from "../components/charts";
import type { PageProps } from "./types";
export default function Waves({ rows, onAction }: PageProps) {
  return (
    <>
      <Panel
        title="波次列表"
        className="waves-list"
        actions={
          <>
            <Button primary icon="Plus" onClick={() => onAction("新建波次")}>
              新建波次
            </Button>
            <Button icon="Send" onClick={() => onAction("发布波次")}>
              发布波次
            </Button>
            <Button icon="Copy" onClick={() => onAction("复制波次", rows[0])}>
              复制波次
            </Button>
            <Button icon="NotebookPen" onClick={() => onAction("版本日志")}>
              版本日志
            </Button>
          </>
        }
      >
        <Table
          columns={[
            serial,
            { key: "name", title: "波次名称", width: "18%" },
            { key: "type", title: "类型" },
            { key: "date", title: "时间范围" },
            { key: "stage", title: "目标对象" },
            {
              key: "progress",
              title: "学校覆盖率",
              render: (r) => <Progress value={Number(r.progress)} />,
            },
            status,
            { key: "version", title: "版本" },
            { key: "owner", title: "负责人" },
            {
              key: "action",
              title: "操作",
              render: (r) => (
                <>
                  <Actions row={r} onAction={onAction} />
                  <button
                    className="text-link more-row"
                    onClick={() => onAction("版本详情", r)}
                  >
                    更多
                    <Icon name="ChevronDown" size={12} />
                  </button>
                </>
              ),
            },
          ]}
          rows={rows}
        />
      </Panel>
      <div className="grid waves-bottom">
        <Panel
          title="波次日程安排"
          actions={
            <>
              <Legend
                items={[
                  "综合素质",
                  "学业质量",
                  "体质健康",
                  "心理健康",
                  "劳动素养",
                ]}
                colors={["#0065ff", "#0bbb88", "#ffa743", "#8f3aff", "#06adc1"]}
              />
              <Select options={["2024学年"]} />
            </>
          }
        >
          <Schedule />
        </Panel>
        <Panel title="波次执行进度" actions={<Select options={["按区县"]} />}>
          <Legend
            items={["已完成", "进行中", "未开始"]}
            colors={["#3688ff", "#24c69e", "#d6dfea"]}
          />
          <div className="district-progress">
            {[
              "西湖区",
              "上城区",
              "拱墅区",
              "滨江区",
              "萧山区",
              "余杭区",
              "临平区",
              "钱塘区",
            ].map((n, i) => (
              <div key={n}>
                <span>{n}</span>
                <span className="stack-progress">
                  <i
                    style={{ width: `${[78, 73, 81, 76, 70, 62, 66, 59][i]}%` }}
                  />
                  <b style={{ width: "8%" }} />
                </span>
                <strong>{[92, 88, 95, 90, 86, 78, 80, 75][i]}%</strong>
              </div>
            ))}
          </div>
        </Panel>
        <Panel
          title="版本信息与变更日志"
          actions={<More onClick={() => onAction("版本日志")} />}
        >
          <div className="version-cards">
            {[
              ["Box", "工具版本", "v2.1", "2024-09-01 发布"],
              ["Link", "量尺链接规则", "第3版", "2024-08-15 更新"],
              ["Database", "数据提取时间点", "T+1", "每日 02:00"],
            ].map(([icon, n, v, foot]) => (
              <div key={n}>
                <Icon name={icon} size={24} />
                <span>
                  {n}
                  <b>{v}</b>
                  <small>{foot}</small>
                </span>
              </div>
            ))}
          </div>
          <h3 className="subheading">最近变更日志</h3>
          <Table
            compact
            columns={[
              { key: "time", title: "时间" },
              { key: "version", title: "版本" },
              { key: "name", title: "变更内容" },
              { key: "owner", title: "操作人" },
            ]}
            rows={[
              "优化量表题项与评分规则",
              "新增心理健康量表",
              "调整数据提取时间点",
              "优化学校覆盖范围规则",
              "修复已知问题",
            ].map((name, i) => ({
              id: `log${i}`,
              name,
              time: [
                "2024-09-01",
                "2024-08-15",
                "2024-07-10",
                "2024-06-01",
                "2024-03-05",
              ][i],
              version: ["v2.1", "v2.0", "v1.3", "v1.2", "v1.1"][i],
              owner: ["王丽", "李强", "陈敏", "刘洋", "张建国"][i],
            }))}
          />
        </Panel>
      </div>
      <div className="ticker">
        <b>
          <Icon name="Bell" size={17} />
          通知公告
        </b>
        {[
          "关于开展2024年秋季心理健康监测的通知",
          "监测数据上报时间安排及注意事项",
          "新版量表工具已发布，请及时更新使用",
          "关于2024学年监测结果反馈会的通知",
        ].map((n, i) => (
          <button
            key={n}
            onClick={() => onAction("查看", { id: `n${i}`, name: n })}
          >
            <i />
            {n}
            <time>2024-10-{18 - i * 3}</time>
          </button>
        ))}
      </div>
    </>
  );
}
