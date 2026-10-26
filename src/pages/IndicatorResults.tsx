import { useState } from "react";
import { Badge, Button, Icon, Panel } from "../components/ui";
import type { UserIdentity } from "../services/auth";
import { indicators } from "../services/indicators";
import type { ResultWave, StudentResult } from "../services/indicators";
import { Dialog, GridTable, Pager, RemoteState, useRemote } from "./Settings";
import {
  ImportDialog,
  numberText,
  Picker,
  ResultDetails,
} from "./IndicatorWidgets";
import "../indicators.css";
import AssessmentTabs from "../components/AssessmentTabs";
import { resultsParentFromHash } from "../roles/config";
export default function IndicatorResults({ user }: { user: UserIdentity }) {
  const initial = new URLSearchParams(location.hash.split("?")[1] || "");
  const [waveId, setWaveId] = useState<string | null>(initial.get("waveId")),
    [search, setSearch] = useState(initial.get("studentNo") || ""),
    [query, setQuery] = useState(initial.get("studentNo") || ""),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<StudentResult | null>(null),
    [importing, setImporting] = useState(false),
    [notice, setNotice] = useState("");
  const remote = useRemote(
    () =>
      waveId
        ? indicators.results(waveId, { q: query, page, size: 20 })
        : Promise.resolve(null),
    `${waveId}:${query}:${page}:${revision}`,
  );
  const version = remote.data?.indicatorVersion;
  return (
    <div className="settings-content indicator-results">
      <AssessmentTabs role={user.role} parent={resultsParentFromHash(user.role, location.hash)} results />
      <div className="page-title">
        <div className="title-main">
          <Icon name="ClipboardList" size={36} />
          <div>
            <h1>指标测评结果</h1>
            <p>按波次发布口径查看原值、标准分和综合结果</p>
          </div>
        </div>
        {user.role === "bureau" &&
          waveId &&
          remote.data?.wave.status === "已发布" && (
            <Button primary icon="Upload" onClick={() => setImporting(true)}>
              导入指标测评
            </Button>
          )}
      </div>
      <Panel title="测评范围">
        <form
          className="settings-filters"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search);
            setPage(1);
          }}
        >
          <Picker
            label="波次"
            value={waveId}
            name={remote.data?.wave.name}
            queryKey="result-wave"
            fetcher={(q, p) =>
              indicators.resultWaves({ q, page: p, size: 20 }) as Promise<{
                items: ResultWave[];
                total: number;
                page: number;
                size: number;
              }>
            }
            onChange={(id) => {
              setWaveId(id);
              setPage(1);
              setSelected(null);
              setQuery("");
              setSearch("");
            }}
          />
          <input
            aria-label="搜索学生姓名或学号"
            placeholder="学生姓名或学号"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button primary type="submit" disabled={!waveId}>
            查询
          </Button>
          <Button
            onClick={() => {
              setSearch("");
              setQuery("");
              setPage(1);
            }}
          >
            重置
          </Button>
        </form>
        <p className="settings-note">
          学校／教师按当前授权范围查看；计分适用学段使用发布快照。不同指标版本分别查看，不混算均分。
        </p>
      </Panel>
      {notice && <p role="status">{notice}</p>}
      {!waveId ? (
        <Panel title="结果列表">
          <p className="settings-empty">请选择有权查看的指标波次</p>
        </Panel>
      ) : (
        <RemoteState remote={remote}>
          {remote.data && (
            <>
              <Panel
                title={`${remote.data.wave.name} · 结果列表`}
                actions={<Badge>{remote.data.wave.status}</Badge>}
              >
                <p className="indicator-version-line">
                  指标版本：{version?.name}（{version?.code}） · 发布人：
                  {version?.actor}
                </p>
                <GridTable
                  headers={[
                    "学号",
                    "姓名",
                    "学校",
                    "发布学段",
                    "综合分",
                    "核心成绩",
                    "计分状态",
                    "有效测评",
                    "操作",
                  ]}
                >
                  {remote.data.items.map((r) => (
                    <tr key={r.id}>
                      <td>{r.studentNo}</td>
                      <td>{r.name}</td>
                      <td>{r.school}</td>
                      <td>{r.stage}</td>
                      <td>{numberText(r.score)}</td>
                      <td>
                        {r.filledCore} / {r.requiredCore}
                      </td>
                      <td>{r.complete ? "完整" : "待补齐"}</td>
                      <td>{r.valid ? "有" : "无"}</td>
                      <td>
                        <button
                          className="indicator-link"
                          onClick={() => setSelected(r)}
                        >
                          查看结果
                        </button>
                      </td>
                    </tr>
                  ))}
                </GridTable>
                {!remote.data.items.length && (
                  <p className="settings-empty">暂无匹配学生</p>
                )}
                <Pager
                  page={page}
                  total={remote.data.total}
                  onChange={setPage}
                />
              </Panel>
              <Panel title="本波次计分口径">
                <p className="settings-note">
                  核心指标正反向标准化后按指标权重计算主题分，再按主题权重计算综合分。缺任一适用核心成绩则该主题不出分，缺主题则不出综合分；背景不计分。
                </p>
                <GridTable
                  headers={[
                    "指标编码",
                    "名称",
                    "分类",
                    "学段",
                    "原值范围／类型",
                    "方向",
                    "权重",
                  ]}
                >
                  {version?.snapshot?.indicators.map((i) => (
                    <tr key={i.id}>
                      <td>{i.code}</td>
                      <td>{i.name}</td>
                      <td>{i.category}</td>
                      <td>{i.stages.join("、")}</td>
                      <td>
                        {i.dataType === "number"
                          ? `${i.lower}–${i.upper}`
                          : i.dataType === "enum"
                            ? i.options.join("、")
                            : "短文本"}
                      </td>
                      <td>
                        {i.category === "背景变量"
                          ? "—"
                          : i.direction === "negative"
                            ? "反向"
                            : "正向"}
                      </td>
                      <td>{i.category === "核心指标" ? i.weight : "—"}</td>
                    </tr>
                  ))}
                </GridTable>
              </Panel>
            </>
          )}
        </RemoteState>
      )}
      {selected && (
        <Dialog
          title={`${selected.name} · 指标测评结果`}
          onClose={() => setSelected(null)}
        >
          <div className="modal-body">
            <p>
              {version?.name} · {selected.stage} · 结果修订 {selected.version}
            </p>
            <ResultDetails result={selected} />
          </div>
          <div className="modal-footer">
            <Button onClick={() => setSelected(null)}>关闭</Button>
          </div>
        </Dialog>
      )}
      {importing && waveId && (
        <ImportDialog
          kind="dynamic-assessments"
          waveId={waveId}
          onClose={() => setImporting(false)}
          onSuccess={() => {
            setRevision((v) => v + 1);
            setSelected(null);
            setNotice("测评结果已保存");
          }}
        />
      )}
    </div>
  );
}
