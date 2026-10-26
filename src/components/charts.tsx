import { useState } from "react";
import { scaleLinear } from "d3-scale";
import { line, arc, pie } from "d3-shape";
import { colors as baseColors, themes, trendData, schools, ranks } from "../data/mock";
import { Legend } from "./ui";
const colors=[...baseColors,'#ff6e91'];
export function LineChart({
  data = trendData,
  labels = ["2023春季", "2023秋季", "2024春季", "2024秋季"],
  names = themes,
  height = 190,
  minimum = 40,
}: {
  data?: number[][];
  labels?: string[];
  names?: string[];
  height?: number;
  minimum?: number;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const w = 600,
    h = height,
    x = scaleLinear()
      .domain([0, labels.length - 1])
      .range([92, w - 55]),
    y = scaleLinear()
      .domain([minimum, 100])
      .range([h - 30, 15]);
  return (
    <div className="chart">
      <div className="legend interactive-legend">
        {names.map((n, i) => (
          <button
            key={n}
            onClick={() =>
              setHidden((prev) =>
                prev.includes(n) ? prev.filter((v) => v !== n) : [...prev, n],
              )
            }
            style={{ opacity: hidden.includes(n) ? 0.35 : 1 }}
          >
            <i style={{ background: colors[i] }} />
            {n}
          </button>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="核心素养发展趋势折线图"
      >
        <title>核心素养各波次发展趋势，满分100</title>
        {Array.from(
          { length: (100 - minimum) / 20 + 1 },
          (_, i) => minimum + i * 20,
        ).map((v) => (
          <g key={v}>
            <line x1="32" x2={w} y1={y(v)} y2={y(v)} className="grid-line" />
            <text x="23" y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        <path d={`M32,15V${h - 30}H600`} className="axis-line" />
        {labels.map((l, i) => (
          <g key={l}>
            <line
              x1={x(i)}
              x2={x(i)}
              y1="15"
              y2={h - 30}
              className="grid-line"
            />
            <text x={x(i)} y={h - 8} textAnchor="middle">
              {l}
            </text>
          </g>
        ))}
        {data.map(
          (values, i) =>
            !hidden.includes(names[i]) && (
              <g key={i}>
                <path
                  d={
                    line<number>()
                      .defined(Number.isFinite)
                      .x((_, j) => x(j))
                      .y((v) => y(v))(values) || ""
                  }
                  fill="none"
                  stroke={colors[i]}
                  strokeWidth="1.8"
                />
                {values.map((v, j) => Number.isFinite(v) ? (
                  <circle
                    key={j}
                    cx={x(j)}
                    cy={y(v)}
                    r="4"
                    fill={colors[i]}
                    tabIndex={0}
                  >
                    <title>
                      {names[i]} · {labels[j]}：{v}
                    </title>
                  </circle>
                ):null)}
              </g>
            ),
        )}
      </svg>
    </div>
  );
}
export function Bars({
  series,
  values = [82.1, 78.6, 76.4, 74.2, 72.5, 70.1],
  labels = [
    "西湖实验中学",
    "文新中学",
    "学军中学",
    "之江一中",
    "西溪小学",
    "留下中学",
  ],
  height = 205,
  grouped = false,
  maximum = 100,
  ariaLabel = "发展指数对比柱状图",
}: {
  series?: number[][];
  values?: number[];
  labels?: string[];
  height?: number;
  grouped?: boolean;
  maximum?: number;
  ariaLabel?: string;
}) {
  const w = 460,
    h = height,
    max = grouped && !series ? 50 : maximum,
    y = scaleLinear()
      .domain([0, max])
      .range([h - 32, 22]),
    bw = (w - 54) / Math.max(1,labels.length);
  return (
    <svg
      className="chart-svg"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={ariaLabel}
    >
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <g key={i}>
          <line
            x1="32"
            x2={w - 5}
            y1={y((i * max) / 5)}
            y2={y((i * max) / 5)}
            className="grid-line"
          />
          <text x="23" y={y((i * max) / 5) + 4} textAnchor="end">
            {(i * max) / 5}
          </text>
        </g>
      ))}
      <path d={`M32,22V${h - 32}H455`} className="axis-line" />
      {labels.map((l, i) => (
        <g key={l}>
          {Array.from({ length: grouped ? 4 : 1 }, (_, j) => {
            const v = series ? series[i]?.[j] ?? NaN : grouped
              ? [
                  [21, 13, 18, 16],
                  [33, 36, 40, 32],
                  [19, 22, 25, 20],
                  [10, 13, 16, 15],
                ][i]?.[j] ?? NaN
              : values[i];
            return (
              <g key={j}>
                <rect
                  x={39 + i * bw + (j * (bw - 20)) / 4}
                  y={Number.isFinite(v)?y(v):h-32}
                  width={grouped ? (bw - 24) / 4 : bw - 15}
                  height={Number.isFinite(v)?Math.max(0,h - 32 - y(v)):0}
                  fill={
                    grouped
                      ? ["#318fff", "#28ccaf", "#ffa437", "#9553f7"][j]
                      : [
                          "#308cff",
                          "#57d6ac",
                          "#35c6d4",
                          "#27c6e8",
                          "#42b8f4",
                          "#51c5f5",
                        ][i % 6]
                  }
                  opacity=".92"
                >
                  <title>
                    {l}：{v}
                  </title>
                </rect>
                {!grouped && (
                  <text
                    x={39 + i * bw + (bw - 15) / 2}
                    y={Number.isFinite(v)?y(v) - 8:h-40}
                    textAnchor="middle"
                    className="value-label"
                  >
                    {Number.isFinite(v)?v:'—'}
                  </text>
                )}
              </g>
            );
          })}
          <text
            x={39 + i * bw + (bw - 15) / 2}
            y={h - 10}
            textAnchor="middle"
            fontSize="11"
          >
            {l}
          </text>
        </g>
      ))}
    </svg>
  );
}
export function Radar({ student = false }: { student?: boolean }) {
  const labels = student
    ? ["身心健康", "学业能力", "实践创新", "社会责任", "人文素养", "科学素养"]
    : ["身心健康", "学业能力", "实践创新", "人文素养", "社会责任"];
  const vals = student
    ? [85.2, 88.1, 76.3, 79.1, 78.6, 82.4]
    : [80, 78.5, 72, 76.2, 74.1];
  const n = labels.length,
    cx = 175,
    cy = 109,
    r = 73;
  const point = (i: number, value: number) => [
    cx + (Math.sin((i * Math.PI * 2) / n) * r * value) / 100,
    cy - (Math.cos((i * Math.PI * 2) / n) * r * value) / 100,
  ];
  const points = (values: number[]) =>
    values.map((v, i) => point(i, v).join(",")).join(" ");
  return (
    <div className="radar-chart">
      <svg viewBox="0 0 350 215" role="img" aria-label="学生素养维度雷达图">
        {[20, 40, 60, 80, 100].map((v) => (
          <polygon
            key={v}
            points={points(labels.map(() => v))}
            fill="none"
            className="radar-grid"
          />
        ))}
        {labels.map((_, i) => (
          <line
            key={i}
            x1={cx}
            y1={cy}
            x2={point(i, 100)[0]}
            y2={point(i, 100)[1]}
            className="grid-line"
          />
        ))}
        <polygon
          points={points(vals.map((v) => v - 7))}
          fill="#0ac794"
          fillOpacity=".18"
          stroke="#0ac794"
          strokeWidth="1.3"
        />
        <polygon
          points={points(vals)}
          fill="#168dff"
          fillOpacity=".2"
          stroke="#096bff"
          strokeWidth="1.7"
        />
        {labels.map((l, i) => {
          const [x, y] = point(i, 136);
          const [px, py] = point(i, vals[i]);
          return (
            <g key={l}>
              <circle cx={px} cy={py} r="3" fill="#0665ff" />
              <text x={x} y={y} textAnchor="middle">
                {l}
              </text>
              <text
                x={x}
                y={y + 17}
                textAnchor="middle"
                fill="#0665ff"
                fontWeight="700"
                fontSize="14"
              >
                {vals[i].toFixed(1)}
              </text>
            </g>
          );
        })}
      </svg>
      <Legend
        items={student ? ["区域平均", "该生"] : ["区域平均", "全市平均"]}
        colors={["#0765ff", "#08bd89"]}
      />
    </div>
  );
}
export function Heatmap({ stage = "全部学段" }: { stage?: string }) {
  const allGrades = [
    "一年级",
    "二年级",
    "三年级",
    "四年级",
    "五年级",
    "六年级",
    "初一",
    "初二",
    "初三",
    "高一",
    "高二",
    "高三",
  ];
  const grades = allGrades
    .map((name, index) => ({ name, index }))
    .filter((g) =>
      stage === "小学"
        ? g.index < 6
        : stage === "初中"
          ? g.index >= 6 && g.index < 9
          : stage === "高中"
            ? g.index >= 9
            : true,
    );
  const values = [
    [78, 71, 78, 82, 85, 86, 90, 95, 83, 80, 71, 79],
    [82, 70, 73, 77, 79, 82, 85, 82, 93, 69, 81, 95],
    [87, 72, 75, 78, 75, 91, 76, 82, 79, 82, 90, 87],
    [71, 78, 87, 79, 88, 73, 83, 91, 81, 76, 75, 95],
    [79, 91, 72, 77, 82, 89, 93, 95, 90, 78, 81, 80],
  ];
  const [selected, setSelected] = useState("");
  return (
    <div className="heatmap">
      <div className="heat-label" />
      <div className="heat-grades">
        {grades.map((g) => (
          <span key={g.name} style={{ width: `${100 / grades.length}%` }}>
            {g.name}
          </span>
        ))}
      </div>
      <div />
      {themes.map((t, i) => (
        <div className="heat-row" key={t}>
          <span>{t}</span>
          <div>
            {grades.map((g) => (
              <button
                key={g.index}
                title={`${t} · ${g.name}：${values[i][g.index]}`}
                aria-label={`${t} · ${g.name}：${values[i][g.index]}`}
                aria-pressed={selected === `${i}-${g.index}`}
                onClick={() => setSelected(`${i}-${g.index}`)}
                style={{
                  width: `${100 / grades.length}%`,
                  background: `rgba(28,124,255,${0.23 + (values[i][g.index] - 64) / 48})`,
                  outline:
                    selected === `${i}-${g.index}`
                      ? "2px solid #0062ff"
                      : undefined,
                }}
              />
            ))}
          </div>
        </div>
      ))}
      <div className="heat-scale">
        <span>高</span>
        <i />
        <span>低</span>
      </div>
    </div>
  );
}
export function RegionMap() {
  const [selected, setSelected] = useState("");
  const regions = [
    {
      name: "三墩片",
      value: 78.2,
      color: "#c6e5ff",
      d: "M105 5L116 2 126 10 139 11 143 17 160 19 165 28 163 39 149 49 143 64 129 71 125 85 106 78 101 63 79 57 69 45 76 33 85 30 91 17 101 16Z",
      x: 119,
      y: 37,
    },
    {
      name: "蒋村片",
      value: 80.9,
      color: "#b1eafa",
      d: "M69 45L79 57 101 63 106 78 125 85 124 102 112 117 113 131 95 137 81 125 74 113 66 111 61 96 47 86 45 72 53 66 60 53Z",
      x: 88,
      y: 91,
    },
    {
      name: "翠树片",
      value: 85.5,
      color: "#008fff",
      d: "M163 39L175 33 185 38 199 37 203 47 214 50 214 63 219 72 210 83 213 95 205 103 191 104 181 111 173 101 158 102 143 87 125 85 129 71 143 64 149 49Z",
      x: 177,
      y: 70,
    },
    {
      name: "西溪片",
      value: 73.6,
      color: "#aacfff",
      d: "M45 72L47 86 61 96 66 111 74 113 81 125 95 137 88 154 94 166 89 181 76 188 62 183 46 184 38 175 27 172 26 155 15 148 10 133 13 120 22 114 24 98 34 91 37 80Z",
      x: 53,
      y: 141,
    },
    {
      name: "之江片",
      value: 77.1,
      color: "#b7ebf7",
      d: "M95 137L113 131 112 117 124 102 140 105 150 117 155 135 166 151 165 175 153 183 128 189 107 187 89 181 94 166 88 154Z",
      x: 125,
      y: 155,
    },
    {
      name: "文教片",
      value: 81.3,
      color: "#b9e3ff",
      d: "M143 87L158 102 173 101 181 111 191 104 201 117 201 130 209 142 203 154 189 157 181 170 165 175 166 151 155 135 150 117 140 105 124 102 125 85Z",
      x: 180,
      y: 133,
    },
  ];
  return (
    <div className="region-map">
      <svg
        viewBox="0 0 265 195"
        role="img"
        aria-label="区域学生发展水平示意分布"
      >
        <title>依据参考图的区域示意边界，非精确行政区划</title>
        {regions.map((r) => (
          <g
            key={r.name}
            tabIndex={0}
            role="button"
            aria-label={`${r.name} ${r.value}`}
            onClick={() => setSelected(r.name)}
            onKeyDown={(e) => e.key === "Enter" && setSelected(r.name)}
          >
            <path
              d={r.d}
              fill={r.color}
              stroke={selected === r.name ? "#0062ff" : "white"}
              strokeWidth={selected === r.name ? 2.5 : 1}
            />
            <text
              x={r.x}
              y={r.y}
              textAnchor="middle"
              fill={r.value > 85 ? "white" : "#294476"}
            >
              {r.name}
            </text>
            <text
              x={r.x}
              y={r.y + 18}
              textAnchor="middle"
              fill={r.value > 85 ? "white" : "#0062ff"}
              fontWeight="700"
              fontSize="14"
            >
              {r.value}
            </text>
          </g>
        ))}
      </svg>
      <div className="map-legend">
        {["≥85", "80 - 85", "75 - 80", "70 - 75", "< 70"].map((v, i) => (
          <span key={v}>
            <i
              style={{
                background: [
                  "#0b4ab8",
                  "#168eff",
                  "#53b3ff",
                  "#a6d0ff",
                  "#d0e7fc",
                ][i],
              }}
            />
            {v}
          </span>
        ))}
      </div>
    </div>
  );
}
export function Donut() {
  const segments = pie<number>().sort(null)([18, 21, 23, 22, 16]);
  const path = arc<ReturnType<typeof segments.slice>[number]>()
    .innerRadius(46)
    .outerRadius(67);
  return (
    <svg
      className="donut"
      viewBox="0 0 180 150"
      role="img"
      aria-label="数据质量分类环图"
    >
      <g transform="translate(90,75)">
        {segments.map((s, i) => (
          <path
            key={i}
            d={path(s) || ""}
            fill={["#0965ff", "#0bc491", "#ffa132", "#9254ff", "#24b5ff"][i]}
            stroke="white"
          />
        ))}
        <text
          textAnchor="middle"
          y="-2"
          fontWeight="700"
          fontSize="22"
          fill="#080c48"
        >
          892
        </text>
        <text textAnchor="middle" y="18">
          异常数据条数
        </text>
      </g>
    </svg>
  );
}
export function RankChart() {
  return (
    <div className="rank-chart">
      <div className="rank-heading">
        <span>排名</span>
        <span>学校</span>
        <span>发展指数</span>
      </div>
      {schools.map((s, i) => (
        <div className="rank-row" key={s}>
          <b className={i < 3 ? "top-rank" : ""}>{i + 1}</b>
          <span>{s}</span>
          <div>
            <i
              style={{
                width: `${ranks[i]}%`,
                background:
                  i === 0
                    ? "#0877ff"
                    : i === 2
                      ? "#3dc5cd"
                      : `rgba(50,154,255,${0.8 - i * 0.065})`,
              }}
            />
            <span>{ranks[i]}</span>
          </div>
        </div>
      ))}
      <div className="rank-axis">0　　　　 20　　 40　　 60　　 80　　 100</div>
    </div>
  );
}
export function Scatter() {
  const groups = [
    { name: "优势领先型", color: "#096aff", x: 96, y: 95 },
    { name: "稳定发展型", color: "#ffab08", x: 88, y: 62 },
    { name: "潜力提升型", color: "#11c78b", x: 62, y: 88 },
    { name: "关注帮扶型", color: "#ff807b", x: 62, y: 61 },
  ];
  const x = scaleLinear().domain([35, 125]).range([45, 450]),
    y = scaleLinear().domain([35, 125]).range([240, 25]);
  return (
    <>
      <svg
        className="scatter chart-svg"
        viewBox="0 0 470 290"
        role="img"
        aria-label="学校表现与增值指数四象限图"
      >
        <rect x="45" y="25" width="405" height="215" fill="#f2f7ff" rx="8" />
        {[40, 60, 80, 100, 120].map((v) => (
          <g key={v}>
            <text x={x(v)} y="260" textAnchor="middle">
              {v}
            </text>
            <text x="33" y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        <path d="M45,25V240H450" className="axis-line" />
        <line
          x1={x(80)}
          x2={x(80)}
          y1="25"
          y2="240"
          stroke="#97aad1"
          strokeDasharray="4 4"
        />
        <line
          x1="45"
          x2="450"
          y1={y(80)}
          y2={y(80)}
          stroke="#97aad1"
          strokeDasharray="4 4"
        />
        {groups.map((g, gi) => (
          <g key={g.name}>
            {Array.from({ length: 18 }, (_, i) => {
              const vx = g.x + (i % 6) * 3 - 8 + Math.sin(i * 7) * 4,
                vy = g.y + Math.cos(i * 4) * 8 + (i % 3) * 2;
              return (
                <circle
                  key={i}
                  cx={x(vx)}
                  cy={y(vy)}
                  r="3.8"
                  fill={g.color}
                  stroke="white"
                  strokeWidth="1"
                >
                  <title>
                    {schools[i % 10]} · 发展指数 {vx.toFixed(1)} · 增值指数{" "}
                    {vy.toFixed(1)}
                  </title>
                </circle>
              );
            })}
            <text
              x={x(gi === 0 || gi === 1 ? 108 : 56)}
              y={gi === 0 || gi === 2 ? 25 : 211}
              textAnchor="middle"
              fontWeight="600"
            >
              {g.name}
            </text>
            <text
              x={x(gi === 0 || gi === 1 ? 105 : 58)}
              y={gi === 0 || gi === 2 ? 44 : 230}
              textAnchor="middle"
              fill="#8292ba"
            >
              （当前表现{gi < 2 ? "高" : "低"}·增值{gi % 2 === 0 ? "高" : "低"}
              ）
            </text>
          </g>
        ))}
        <text x="245" y="282" textAnchor="middle">
          综合发展指数
        </text>
        <text x="12" y="135" transform="rotate(-90,12,135)" textAnchor="middle">
          增值指数
        </text>
      </svg>
      <Legend
        items={groups.map((g, i) => `${g.name} (${[24, 39, 18, 21][i]}所)`)}
        colors={groups.map((g) => g.color)}
      />
    </>
  );
}
export function QualityTrend() {
  return (
    <svg
      className="chart-svg"
      viewBox="0 0 570 145"
      role="img"
      aria-label="近四次波次数据质量趋势"
    >
      {[0, 2, 4, 6, 8, 10].map((v, i) => (
        <g key={v}>
          <line
            x1="35"
            x2="560"
            y1={115 - i * 20}
            y2={115 - i * 20}
            className="grid-line"
            strokeDasharray="2 3"
          />
          <text x="25" y={119 - i * 20} textAnchor="end">
            {v}%
          </text>
        </g>
      ))}
      {[6.2, 5.1, 4.8, 4.1].map((v, i) => (
        <g key={v}>
          {[0, 1, 2, 3].map((j) => (
            <rect
              key={j}
              x={72 + i * 126}
              y={115 - (v * 10 * (j + 1)) / 4}
              width="66"
              height={(v * 10) / 4}
              fill={["#ff5a77", "#38a8ff", "#ffaa52", "#ad7af8"][j]}
            />
          ))}
          <text x={105 + i * 126} y={107 - v * 10} textAnchor="middle">
            {v}%
          </text>
          <text x={105 + i * 126} y="136" textAnchor="middle">
            {["2023春季", "2023秋季", "2024春季", "2024秋季"][i]}
          </text>
        </g>
      ))}
    </svg>
  );
}
export function Schedule() {
  return (
    <div className="schedule">
      <div className="semesters">
        <span />
        <b>春季学期（2月 - 7月）</b>
        <b>秋季学期（9月 - 1月）</b>
      </div>
      <div className="schedule-months">
        <span />
        {[
          "2月",
          "3月",
          "4月",
          "5月",
          "6月",
          "7月",
          "8月",
          "9月",
          "10月",
          "11月",
          "12月",
          "1月",
        ].map((m) => (
          <span key={m}>{m}</span>
        ))}
      </div>
      {[
        "综合素质监测",
        "学业质量监测",
        "体质健康监测",
        "心理健康监测",
        "劳动素养监测",
      ].map((name, i) => (
        <div className="schedule-row" key={name}>
          <span>{name}</span>
          <div className="schedule-track">
            {Array.from({ length: 12 }, (_, j) => (
              <i key={j} />
            ))}
            {(i < 2
              ? [
                  { left: 7 + i * 8, width: 15 + i * 12 },
                  { left: 67 + i * 8, width: 15 - i * 3 },
                ]
              : [{ left: 67 + (i - 2) * 6, width: 15 }]
            ).map((bar, j) => (
              <span
                className="gantt-bar"
                key={j}
                style={{
                  left: `${bar.left}%`,
                  width: `${bar.width}%`,
                  color: colors[i],
                  background: colors[i] + "45",
                }}
              >
                <i />
                <i />
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
