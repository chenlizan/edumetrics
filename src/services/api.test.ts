import test from "node:test";
import { auth } from "./auth.ts";
await auth.login("bureau_demo", "123456");
import assert from "node:assert/strict";
import { api, filterRows, csvContent } from "./api.ts";
test("filters combine school, risk and keyword without modifying records", () => {
  const rows = [
    { id: "1", name: "张同学", school: "西湖中学", risk: "高风险" },
    { id: "2", name: "李同学", school: "文新中学", risk: "低风险" },
  ];
  assert.deepEqual(
    filterRows(rows, { school: "西湖中学", risk: "高风险", search: "张" }),
    [rows[0]],
  );
  assert.equal(filterRows(rows, { search: "不存在" }).length, 0);
  assert.equal(filterRows(rows, { school: "全部学校" }).length, 2);
});
test("mock service creates, updates and isolates returned data", async () => {
  await api.save("waves", {
    id: "test-wave",
    name: "测试波次",
    status: "进行中",
  });
  let rows = await api.list("waves", { search: "测试波次" });
  assert.equal(rows.length, 1);
  rows[0].name = "外部修改";
  assert.equal((await api.list("waves", { search: "测试波次" })).length, 1);
  await api.save("waves", {
    id: "test-wave",
    name: "测试波次",
    status: "已完成",
  });
  assert.equal(
    (await api.list("waves", { search: "测试波次", status: "已完成" })).length,
    1,
  );
});
test("CSV handles commas, quotes, Chinese, and spreadsheet formulas", () => {
  const csv = csvContent([{ id: "1", name: '中文,"名字"', note: "=1+1" }]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"中文,""名字"""'));
  assert.ok(csv.includes('"\'=1+1"'));
});

test("overview aggregates exactly the filtered cohort, including empty results", async () => {
  const result = await api.overview("risks", { schoolId: "school-0", risk: "高风险", grade: "高一", search: "张子轩" });
  assert.equal(result.rows.length, 1);
  assert.equal(result.metrics[0].value, "1");
  assert.equal(result.metrics[1].value, String(result.rows[0].count));
  const empty = await api.overview("risks", { school: "不存在" });
  assert.equal(empty.rows.length, 0);
  assert.ok(empty.metrics.every(m => m.value === "0"));
});

test("indicator direction, zero baseline, unchanged values and contradictory outcomes", async () => {
  const { metricChange, riskEvaluation } = await import("./api.ts");
  assert.equal(metricChange(82.1, 64.3, false).improved, true);
  assert.equal(metricChange(76.8, 68.5, true).improved, false);
  assert.equal(metricChange(0, 10, true).percent, null);
  assert.equal(metricChange(20, 20, true).improved, null);
  const [row] = await api.list("risks", {search:"case-student-6-2"});
  const evaluation = riskEvaluation(row);
  assert.equal(evaluation[1].direction, "下降");
  assert.equal(evaluation[1].percent?.toFixed(1), "10.8");
});

test("intervention requires evidence and valid ordered transitions, logs review and closure", async () => {
  await assert.rejects(api.transitionRisk("case-student-6-2", "结案", "越级操作"));
  await assert.rejects(api.transitionRisk("case-student-6-2", "开始跟踪", "  "));
  await api.transitionRisk("case-student-6-2", "开始跟踪", "已启动支持措施");
  await api.transitionRisk("case-student-6-2", "提交复核", "提交活动记录与复测数据");
  await api.transitionRisk("case-student-6-2", "退回跟踪", "补充学习动力支持证据");
  await api.transitionRisk("case-student-6-2", "提交复核", "已补充记录");
  await api.transitionRisk("case-student-6-2", "复核通过", "后续支持已落实");
  const closed = await api.transitionRisk("case-student-6-2", "结案", "转入月度常态跟踪");
  assert.equal(closed.status, "已结案");
  assert.ok(String(closed.history).includes("退回跟踪"));
  await assert.rejects(api.transitionRisk("case-student-6-2", "结案", "重复提交"));
  await assert.rejects(api.save("risks", {id:"case-student-6-2",name:"更改",status:"跟踪中"}));
  const { isOverdue } = await import("./api.ts");
  assert.equal(isOverdue(closed), false);
});
