// Read-only UI regression: deterministic API responses in an isolated context.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.E2E_URL || "http://localhost:5173";
if (new URL(base).port !== "5173")
  throw new Error("前端调测只能使用 5173 端口");
const artifact = process.env.WAVE_QA_ARTIFACT || "/tmp/edumetrics-wave-panels";
mkdirSync(artifact, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_BIN ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const wave = (id, name, startsAt, endsAt, extra = {}) => ({
  id,
  name,
  startsAt,
  endsAt,
  code: id,
  kind: "常规监测",
  academicYear: 2023,
  stages: ["小学"],
  schoolIds: [],
  note: "验收数据",
  assessmentMode: "fixed",
  indicatorVersionId: null,
  indicatorVersionName: null,
  status: "已发布",
  version: 26,
  legacy: false,
  owner: "测试管理员",
  targetStudents: 230,
  completedStudents: 115,
  targetSchools: 24,
  coveredSchools: 22,
  completionRate: 50,
  coverageRate: 91.7,
  closeReason: "",
  ...extra,
});
const rows = [
  wave("regular", "秋季综合素质常规监测", "2023-09-01", "2023-11-30"),
  wave("leap", "闰日学业质量监测", "2024-02-29", "2024-02-29", {
    kind: "学业监测",
    assessmentMode: "indicators",
    indicatorVersionId: "indicator-1",
    indicatorVersionName: "2023学年学业质量正式发布版本",
  }),
  wave("cross", "跨年专项监测", "2023-12-31", "2024-01-01", {
    kind: "专项监测",
  }),
  wave("left", "跨学年开始边界", "2023-08-20", "2023-09-10"),
  wave("right", "跨学年结束边界", "2024-08-31", "2024-09-10"),
  wave("unknown", "历史波次结束日期未补齐", "2023-10-01", null, {
    legacy: true,
    completionRate: null,
  }),
  wave("draft", "未发布的草稿波次", "2024-04-01", "2024-04-30", {
    status: "草稿",
    completionRate: null,
  }),
  wave(
    "long",
    "学校名称和监测名称较长时仍能直接阅读完整信息的专项监测验收波次",
    "2024-05-01",
    "2024-06-30",
    { kind: "专项监测" },
  ),
  ...Array.from({ length: 12 }, (_, i) =>
    wave(`extra-${i}`, `日程滚动验收波次 ${i + 1}`, "2024-07-01", "2024-07-31"),
  ),
];
const schools = Array.from({ length: 24 }, (_, i) => ({
  id: `school-${i}`,
  name: i === 0 ? "杭州市名称较长的目标学校测试校区" : `目标学校 ${i + 1}`,
  targetStudents: i === 2 ? 0 : 10,
  completedStudents: i === 0 || i === 2 ? 0 : i === 1 ? 10 : 5,
  completionRate: i === 2 ? null : i === 0 ? 0 : i === 1 ? 100 : 50,
}));
const events = Array.from({ length: 26 }, (_, i) => ({
  id: `event-${i}`,
  actor: "测试管理员",
  version: 26 - i,
  action: i === 0 ? "publish" : "edit",
  createdAt: "2024-03-01T01:02:03" + (i % 2 ? "Z" : ""),
  changes: {
    before: { name: "旧名称" },
    after: { name: `新版名称 ${26 - i}` },
  },
}));
const pageOf = (items, page = 1, size = 20) => ({
  items: items.slice((page - 1) * size, page * size),
  total: items.length,
  page,
  size,
});
const user = {
  id: "qa-user",
  account: "qa",
  name: "测试管理员",
  role: "bureau",
  regionId: "qa-region",
  classIds: [],
  organization: "隔离浏览器验收",
  avatar: "/assets/avatar.png",
};
const context = await browser.newContext({
  viewport: { width: 1672, height: 941 },
});
const page = await context.newPage();
const errors = [],
  calls = [],
  checks = [];
page.on("pageerror", (error) => errors.push(error.message));
let failures = new Set(),
  empty = false,
  delayRegular = false;
await page.route("**/api/v1/**", async (route) => {
  const url = new URL(route.request().url()),
    path = url.pathname.replace("/api/v1", "");
  calls.push(path + url.search);
  if (failures.has(path))
    return route.fulfill({
      status: 503,
      json: { detail: "验收网络错误，请重试" },
    });
  const p = Number(url.searchParams.get("page") || 1);
  if (path === "/auth/me")
    return route.fulfill({ json: { user, csrfToken: "qa" } });
  if (path === "/waves/summary")
    return route.fulfill({
      json: {
        total: empty ? 0 : 20,
        draft: 1,
        published: 19,
        closed: 0,
        completionRate: 50,
        academicYears: [2023, 2024],
      },
    });
  if (path === "/waves/schedule")
    return route.fulfill({
      json:
        empty || url.searchParams.get("academicYear") !== "2023" ? [] : rows,
    });
  if (path === "/waves")
    return route.fulfill({ json: pageOf(empty ? [] : rows, p) });
  const schoolMatch = path.match(/^\/waves\/([^/]+)\/schools$/);
  if (schoolMatch) {
    if (delayRegular && schoolMatch[1] === "regular")
      await new Promise((resolve) => setTimeout(resolve, 400));
    return route.fulfill({
      json: pageOf(
        schoolMatch[1] === "leap"
          ? [
              {
                id: "leap-school",
                name: "闰日专属学校",
                targetStudents: 1,
                completedStudents: 1,
                completionRate: 100,
              },
            ]
          : schools,
        p,
      ),
    });
  }
  if (/^\/waves\/[^/]+\/events$/.test(path))
    return route.fulfill({ json: pageOf(events, p) });
  const detail = rows.find((row) => path === "/waves/" + row.id);
  if (detail) return route.fulfill({ json: detail });
  if (path === "/tasks") return route.fulfill({ json: pageOf([]) });
  return route.fulfill({ json: { items: [], total: 0, page: 1, size: 20 } });
});

try {
  await page.goto(base + "/?mode=live#bureau/waves");
  const schedule = page.locator(".wave-schedule-panel"),
    progress = page.locator(".wave-progress-panel"),
    version = page.locator(".wave-version-panel");
  await page.locator(".wave-name").first().waitFor();
  assert.equal(await page.locator('.wave-list .table-scroll').evaluate(el=>{
    const bounds=el.getBoundingClientRect();
    return [...el.querySelectorAll('tbody tr')].filter(row=>row.getBoundingClientRect().bottom<=bounds.bottom+1).length;
  }),6,'six complete rows including the legacy configuration state');
  await page.getByLabel("日程学年").selectOption("2023");
  await schedule.locator(".wave-schedule-row").first().waitFor();
  const geometry = async (name) =>
    schedule
      .locator(".wave-schedule-row")
      .filter({ hasText: name })
      .locator("i")
      .evaluate((el) => ({
        left: parseFloat(el.style.left),
        width: parseFloat(el.style.width),
      }));
  // CSSOM serializes percentages to six significant digits.
  const approx = (actual, expected) =>
    assert.ok(Math.abs(actual - expected) < 1e-4, `${actual} != ${expected}`);
  const regular = await geometry("秋季综合素质");
  approx(regular.left, 0);
  approx(regular.width, 25);
  const leap = await geometry("闰日学业");
  approx(leap.left, ((5 + 28 / 29) / 12) * 100);
  approx(leap.width, 100 / 12 / 29);
  const cross = await geometry("跨年专项");
  approx(cross.left, ((3 + 30 / 31) / 12) * 100);
  approx(cross.width, (2 / 31 / 12) * 100);
  const left = await geometry("跨学年开始");
  approx(left.left, 0);
  approx(left.width, (10 / 30 / 12) * 100);
  const right = await geometry("跨学年结束");
  approx(right.left, ((11 + 30 / 31) / 12) * 100);
  approx(right.width, 100 / 12 / 31);
  const unknown = await geometry("历史波次");
  approx(unknown.width, 0);
  assert.equal(await schedule.locator(".wave-date-unknown").count(), 1);
  assert.ok(
    await schedule.getByText("2023-10-01 ～ 结束日期待补齐").isVisible(),
  );
  assert.equal(
    await schedule
      .locator(".wave-months b")
      .allTextContents()
      .then((v) => v.join(",")),
    "9月,10月,11月,12月,1月,2月,3月,4月,5月,6月,7月,8月",
  );
  assert.ok(
    await schedule
      .locator(".wave-schedule")
      .evaluate((el) => el.scrollHeight > el.clientHeight),
  );
  checks.push(
    "equal-month geometry: leap day, single day, cross-year, clipped boundaries, missing end date, scrollable long names",
  );

  await progress.locator(".wave-school-progress").first().waitFor();
  assert.equal(await progress.locator(".wave-rate b").nth(0).innerText(), "0%");
  assert.equal(
    await progress.locator(".wave-rate b").nth(1).innerText(),
    "100%",
  );
  assert.equal(await progress.locator(".wave-rate b").nth(2).innerText(), "—");
  await progress.getByRole("button", { name: "下一页" }).click();
  await progress.getByText("共 24 条 · 第 2 / 2 页").waitFor();
  assert.equal(await progress.locator(".wave-school-progress").count(), 4);
  assert.equal(await version.locator("tbody button").count(), 5);
  await version.getByRole("button", { name: "查看全部" }).click();
  const dialog = page.getByRole("dialog", { name: "波次变更日志" });
  await dialog.locator("tbody button").first().waitFor();
  assert.equal(await dialog.locator("tbody button").count(), 20);
  await dialog.getByRole("button", { name: "下一页" }).click();
  await dialog.getByText("共 26 条 · 第 2 / 2 页").waitFor();
  assert.equal(await dialog.locator("tbody button").count(), 6);
  const expand = dialog.locator("tbody button").first();
  await expand.focus();
  await page.keyboard.press("Enter");
  assert.equal(await expand.getAttribute("aria-expanded"), "true");
  assert.ok(await dialog.getByText("旧名称 → 新版名称 6").isVisible());
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  checks.push(
    "school 20-row pagination; recent 5 logs; full 20-row log pagination; keyboard expansion and Escape",
  );

  await page.locator(".wave-name").filter({ hasText: "闰日学业" }).click();
  await progress.getByText("闰日专属学校").waitFor();
  await version
    .getByText("2023学年学业质量正式发布版本", { exact: true })
    .waitFor();
  await page
    .locator(".wave-bottom")
    .screenshot({ path: artifact + "/dynamic-panels-1672.png" });
  assert.equal(
    await progress.getByRole("button", { name: "上一页" }).isEnabled(),
    false,
  );
  await page.getByLabel("筛选类型").selectOption("学业监测");
  await page.getByRole("button", { name: "查询", exact: true }).click();
  await page.locator(".wave-name").first().waitFor();
  assert.equal(await page.getByLabel("日程学年").inputValue(), "2023");
  await page.locator(".wave-name").filter({ hasText: "历史波次" }).click();
  await progress.getByText("历史配置待补齐，暂无固定目标名单").waitFor();
  await page.locator(".wave-name").filter({ hasText: "未发布" }).click();
  await progress.getByText("发布后固定名单并计算真实进度").waitFor();
  checks.push(
    "dynamic version name; local page reset; schedule independent of list query; legacy and draft states",
  );

  delayRegular = true;
  await page.locator(".wave-name").filter({ hasText: "秋季综合" }).click();
  await page.locator(".wave-name").filter({ hasText: "闰日学业" }).click();
  await progress.getByText("闰日专属学校").waitFor();
  await page.waitForTimeout(500);
  assert.equal(
    await progress.getByText("杭州市名称较长的目标学校测试校区").count(),
    0,
  );
  delayRegular = false;
  failures = new Set([
    "/waves/schedule",
    "/waves/leap/schools",
    "/waves/leap/events",
  ]);
  await page.getByRole("button", { name: "刷新数据", exact: true }).click();
  for (const [panel, path] of [
    [schedule, "/waves/schedule"],
    [progress, "/waves/leap/schools"],
    [version, "/waves/leap/events"],
  ]) {
    await panel.getByRole("button", { name: "重试", exact: true }).waitFor();
    failures.delete(path);
    await panel.getByRole("button", { name: "重试", exact: true }).click();
  }
  await schedule.locator(".wave-schedule-row").first().waitFor();
  await progress.getByText("闰日专属学校").waitFor();
  await version.locator("tbody button").first().waitFor();
  assert.equal(await page.locator(".wave-list tbody tr").count(), 20);
  checks.push(
    "rapid selection rejects late old responses; independent schedule/progress/log failure and retry",
  );

  await page.locator(".wave-name").filter({ hasText: "秋季综合" }).click();
  await progress.locator(".wave-school-progress").first().waitFor();
  await version.locator("tbody button").first().waitFor();
  await page.locator(".wave-bottom").scrollIntoViewIfNeeded();
  await schedule.locator("h2").click();
  await page
    .locator(".wave-bottom")
    .screenshot({ path: artifact + "/fixture-panels-1672.png" });
  for (const width of [1599, 1600, 1366, 1672]) {
    await page.setViewportSize({ width, height: 941 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const ys = await page
      .locator(".wave-bottom>.panel")
      .evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().y)),
      );
    assert.equal(ys[0], ys[2], "bureau supporting panels remain side by side");
    assert.equal(
      await version
        .locator("th")
        .nth(1)
        .evaluate((el) => getComputedStyle(el).fontSize),
      "12px",
    );
  }
  checks.push(
    "1599/1600 breakpoint; desktop no page overflow; compact log font overrides global table style",
  );
  await page.getByLabel("日程学年").selectOption("2024");
  await schedule.getByText("该学年暂无波次日程").waitFor();
  empty = true;
  await page.getByRole("button", { name: "刷新数据", exact: true }).click();
  await page.getByText("暂无匹配波次").waitFor();
  await progress.getByText("请选择波次").waitFor();
  assert.equal(
    await version.getByRole("button", { name: "查看全部" }).isEnabled(),
    false,
  );
  assert.deepEqual(errors, []);
  assert.equal(await page.locator("vite-error-overlay").count(), 0);
  assert.equal(
    calls
      .filter((c) => c.startsWith("/waves") && !c.includes("?"))
      .some((c) => /publish|close|copy|configure/.test(c)),
    false,
  );
  checks.push(
    "empty academic year and empty list; disabled log entry; no runtime overlay or page errors",
  );
  writeFileSync(
    artifact + "/fixture-checks.json",
    JSON.stringify({ checks, errors, calls }, null, 2),
  );
  console.log(JSON.stringify({ passed: checks.length, checks, artifact }));
} finally {
  await context.close();
  await browser.close();
}
