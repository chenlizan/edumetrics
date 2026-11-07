import './helpers/protect-demo.mjs';
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const base = process.env.E2E_URL || "http://localhost:5173";
if (new URL(base).port !== "5173") throw new Error("前端调测只能使用5173端口");
const tag = "E2EI" + Date.now(),
  artifact = "/tmp/edumetrics-indicators";
mkdirSync(artifact, { recursive: true });
const image =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="146" height="48"><text x="17" y="34" font-size="27">ABCDE</text></svg>',
  );
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_BIN ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
function challenge() {
  return execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "api",
      "python",
      "-c",
      'from datetime import timedelta; from app.db import SessionLocal; from app.models import Captcha,utcnow; from app.security import token_hash,new_id; db=SessionLocal(); ident=new_id(); db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5))); db.commit(); print(ident)',
    ],
    { encoding: "utf8" },
  ).trim();
}
async function signIn(account, mode = "live", width = 1672) {
  const context = await browser.newContext({
    viewport: { width, height: width === 1672 ? 941 : 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = challenge();
  await page.route("**/api/v1/auth/captcha", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ challengeId: id, image }),
    }),
  );
  await page.goto(base + (mode === "live" ? "/?mode=live" : "/") + "#login");
  await page.getByLabel("账号/手机号").fill(account);
  await page.getByLabel("密码", { exact: true }).fill("DemoPass123!");
  await page.getByLabel("验证码", { exact: true }).fill("ABCDE");
  await page.getByRole("button", { name: "登录系统" }).click();
  await page.locator(".app-header").waitFor();
  const identity = await (
    await context.request.get(base + "/api/v1/auth/me")
  ).json();
  return {
    context,
    page,
    errors,
    csrf: identity.csrfToken,
    user: identity.user,
  };
}
async function api(session, path, body, method = "POST") {
  const r = await session.context.request.fetch(base + "/api/v1" + path, {
    method,
    headers: { "X-CSRF-Token": session.csrf },
    ...(body ? { data: body } : {}),
  });
  assert.ok(r.ok(), `${method} ${path}: ${await r.text()}`);
  return r.json();
}
async function pick(dialog, label, term, name) {
  const widget = dialog.locator(".indicator-picker").filter({ hasText: label });
  await widget.locator(".indicator-picker-value button").first().click();
  await widget.getByLabel("搜索" + label).fill(term);
  await widget.getByRole("button", { name: "搜索", exact: true }).click();
  await widget.getByRole("option", { name, exact: true }).click();
}
async function createCatalogue(session, entity) {
  const { page } = session;
  await page
    .getByRole("button", {
      name: entity === "工具" ? "管理工具" : "管理主题／维度",
    })
    .click();
  if (entity === "维度")
    await page.getByRole("tab", { name: "维度", exact: true }).click();
  await page
    .getByRole("button", { name: "新增" + entity, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("配置编码")
    .fill(tag + { 主题: "T", 维度: "D", 工具: "U" }[entity]);
  await dialog.getByLabel("配置名称").fill(tag + entity);
  await dialog.getByLabel("配置状态").selectOption("启用");
  if (entity === "主题") await dialog.getByLabel("综合权重").fill("2");
  if (entity === "维度") await pick(dialog, "所属主题", tag, tag + "主题");
  if (entity === "工具") await dialog.getByLabel("声明题目数量").fill("20");
  await dialog.getByRole("button", { name: "保存配置" }).click();
  await page
    .getByRole("heading", {
      name: entity === "工具" ? "量表／工具管理" : "主题／维度管理",
      exact: true,
    })
    .waitFor();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "关闭", exact: true })
    .click();
}
async function createIndicator(
  session,
  code,
  category = "核心指标",
  direction = "positive",
) {
  const { page, user } = session;
  await page.getByRole("button", { name: "新增指标", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("配置编码").fill(tag + code);
  await dialog.getByLabel("配置名称").fill(tag + code);
  await dialog.getByLabel("配置状态").selectOption("启用");
  await dialog.getByLabel("指标分类").selectOption(category);
  await pick(dialog, "所属主题", tag, tag + "主题");
  await pick(dialog, "所属维度", tag, tag + "维度");
  await pick(dialog, "负责人", "bureau_demo", user.name);
  await pick(dialog, "关联工具", tag, tag + "工具");
  await dialog.getByLabel("责任部门", { exact: true }).fill("监测部门");
  await dialog.getByLabel("指标定义").fill("真实验收指标定义");
  await dialog.getByLabel("计分说明").fill("按照发布版本标准化计分");
  if (category === "背景变量")
    await dialog.getByLabel("数据类型").selectOption("text");
  else {
    await dialog.getByLabel("改善方向").selectOption(direction);
    if (code === "B") await dialog.getByLabel("核心权重").fill("3");
  }
  await dialog.getByRole("button", { name: "保存配置" }).click();
  await dialog.waitFor({ state: "hidden" });
  if (!await page.getByLabel("指标搜索").isVisible()) await page.getByRole("button", { name: "更多筛选" }).click();
  await page.getByLabel("指标搜索").fill(tag);
  await page.getByRole("button", { name: "查询", exact: true }).click();
  await page
    .getByRole("cell", { name: tag + code, exact: true })
    .first()
    .waitFor();
}
async function noOverflow(page) {
  const metrics = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    width: innerWidth,
  }));
  assert.ok(metrics.page <= metrics.width, JSON.stringify(metrics));
  const clipped = await page
    .locator(".indicator-content .table-scroll")
    .evaluateAll(
      (els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length,
    );
  assert.equal(clipped, 0, "指标表格不应隐藏操作列");
  assert.equal(await page.locator("vite-error-overlay").count(), 0);
}
let session;
try {
  session = await signIn("bureau_demo");
  const { page } = session;
  await page.getByRole("link", { name: "指标体系", exact: true }).click();
  await page.getByRole("heading", { name: "指标体系管理" }).waitFor();
  assert.equal(await page.title(), "学生核心素养发展监测平台");
  await createCatalogue(session, "主题");
  await createCatalogue(session, "维度");
  await createCatalogue(session, "工具");
  await createIndicator(session, "A");
  await createIndicator(session, "B", "核心指标", "negative");
  await createIndicator(session, "BG", "背景变量");
  if (!await page.getByLabel("指标搜索").isVisible()) await page.getByRole("button", { name: "更多筛选" }).click();
  await page.getByLabel("指标搜索").fill(tag);
  await page.getByRole("button", { name: "查询", exact: true }).click();
  await page.getByText("共 3 条 · 第 1 / 1 页").waitFor();
  // Real configuration import through the page, including typed catalogue references.
  await page.getByRole("button", { name: "批量导入", exact: true }).click();
  let importModal = page.getByRole("dialog");
  const configHeaders = (
    await (
      await session.context.request.get(
        base + "/api/v1/imports/template/indicators",
      )
    ).text()
  )
    .replace(/^\uFEFF/, "")
    .trim()
    .split(",");
  const configValues = {
    code: tag + "DIAG",
    name: tag + "诊断",
    category: "诊断指标",
    theme_code: tag + "T",
    dimension_code: tag + "D",
    tool_code: tag + "U",
    stages: "高中",
    status: "启用",
    owner_account: "bureau_demo",
    dataType: "number",
    lower: "0",
    upper: "100",
    direction: "positive",
    weight: "1",
  };
  await importModal
    .getByLabel("CSV / XLSX 文件")
    .setInputFiles({
      name: "indicators.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        configHeaders.join(",") +
          "\n" +
          configHeaders.map((k) => configValues[k] || "").join(",") +
          "\n",
      ),
    });
  await importModal.getByRole("button", { name: "预览校验" }).click();
  await importModal.getByText("校验通过", { exact: false }).waitFor();
  await importModal.getByRole("button", { name: "确认导入" }).click();
  await importModal.getByText("已导入 1 条", { exact: true }).waitFor();
  await importModal.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByText("共 4 条 · 第 1 / 1 页").waitFor();
  await page.getByRole("button", { name: "版本发布", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("版本编码").fill(tag + "V");
  await dialog.getByLabel("版本名称").fill(tag + "版本");
  await dialog.getByRole("button", { name: "刷新指标库修订号" }).click();
  await dialog.getByRole("button", { name: "预览发布", exact: true }).click();
  await dialog.getByRole("button", { name: "确认发布", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const versionSummary = (
    await api(session, "/indicator-versions?q=" + tag, undefined, "GET")
  ).items[0];
  assert.ok(versionSummary);
  const version = await api(
    session,
    "/indicator-versions/" + versionSummary.id,
    undefined,
    "GET",
  );
  await page.screenshot({
    path: artifact + "/management-1672.png",
    fullPage: true,
  });
  await noOverflow(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.screenshot({
    path: artifact + "/management-1366.png",
    fullPage: true,
  });
  await noOverflow(page);

  const editCurrent = (
    await api(session, "/indicators?q=" + tag + "A", undefined, "GET")
  ).items[0];
  await page
    .locator("tr")
    .filter({ hasText: tag + "A" })
    .getByRole("button", { name: "编辑", exact: true })
    .click();
  let editModal = page.getByRole("dialog");
  await editModal.getByLabel("配置名称").fill("保留的用户输入");
  await api(session, "/indicators/" + editCurrent.id + "/status", {
    status: "启用",
    expectedVersion: editCurrent.version,
  });
  await editModal.getByRole("button", { name: "保存配置" }).click();
  await editModal
    .getByRole("alert")
    .filter({ hasText: "数据版本已变化" })
    .waitFor();
  assert.equal(
    await editModal.getByLabel("配置名称").inputValue(),
    "保留的用户输入",
  );
  await editModal.getByRole("button", { name: "取消", exact: true }).click();
  await page.reload();
  await page.getByRole("heading", { name: "指标体系管理" }).waitFor();
  if (!await page.getByLabel("指标搜索").isVisible()) await page.getByRole("button", { name: "更多筛选" }).click();
  await page.getByLabel("指标搜索").fill(tag);
  await page.getByRole("button", { name: "查询", exact: true }).click();
  await page
    .locator("tr")
    .filter({ hasText: tag + "A" })
    .getByRole("button", { name: "编辑", exact: true })
    .click();
  editModal = page.getByRole("dialog");
  await editModal.getByLabel("原值下界").fill("200");
  await editModal.getByRole("button", { name: "保存配置" }).click();
  await editModal
    .getByRole("alert")
    .filter({ hasText: "上界必须大于下界" })
    .waitFor();
  assert.equal(await editModal.getByLabel("原值下界").inputValue(), "200");
  await editModal.getByLabel("原值下界").fill("0");
  await page.route("**/api/v1/indicators/" + editCurrent.id, (r) => r.abort());
  await editModal.getByRole("button", { name: "保存配置" }).click();
  await editModal
    .getByRole("alert")
    .filter({ hasText: "无法连接服务器" })
    .waitFor();
  await page.unroute("**/api/v1/indicators/" + editCurrent.id);
  await editModal.getByRole("button", { name: "取消", exact: true }).click();
  if (!await page.getByLabel("指标搜索").isVisible()) await page.getByRole("button", { name: "更多筛选" }).click();
  await page.getByLabel("指标搜索").fill("NO_MATCH_" + tag);
  await page.getByRole("button", { name: "查询", exact: true }).click();
  await page.getByText("暂无匹配指标").waitFor();
  if (!await page.getByLabel("指标搜索").isVisible()) await page.getByRole("button", { name: "更多筛选" }).click();
  await page.getByLabel("指标搜索").fill(tag);
  await page.getByRole("button", { name: "查询", exact: true }).click();
  await page.getByText("共 4 条 · 第 1 / 1 页").waitFor();
  await page.getByRole("link", { name: "波次管理", exact: true }).click();
  await page.getByRole("button", { name: "新建波次", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("波次编码").fill(tag + "W");
  await dialog.getByLabel("波次名称").fill(tag + "波次");
  await dialog.getByLabel("开始日期").fill("2026-10-01");
  await dialog.getByLabel("结束日期").fill("2026-12-01");
  assert.equal(await dialog.getByLabel("测评口径").inputValue(), "indicators");
  await pick(dialog, "指标版本", tag, tag + "版本");
  await dialog.getByLabel("高中", { exact: true }).check();
  await dialog.getByLabel("搜索目标学校").fill("DEMO-S1");
  await dialog.locator(".wave-school-options input").first().check();
  await dialog.getByRole("button", { name: "保存草稿" }).click();
  await dialog.waitFor({ state: "hidden" });
  const wave = (await api(session, "/waves?q=" + tag, undefined, "GET"))
    .items[0];
  assert.equal(wave.indicatorVersionId, version.id);
  // Existing waves may span multiple pages; locate this run through the real filter.
  await page.getByLabel("搜索波次", { exact: true }).fill(tag);
  await page.getByRole("button", { name: "查询", exact: true }).click();
  const waveRow = page.locator("tr").filter({ hasText: tag + "W" });
  await waveRow.getByRole("button", { name: "发布", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "预览目标名单" }).click();
  await dialog
    .getByText("指标版本 · " + tag + "版本", { exact: false })
    .waitFor();
  await dialog.getByRole("button", { name: "确认发布" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.goto(
    base + "/?mode=live#bureau/waves?tab=results&waveId=" + wave.id,
  );
  await page
    .getByRole("heading", { name: "指标测评结果", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "导入指标测评" }).click();
  dialog = page.getByRole("dialog");
  const template = await session.context.request.get(
    base + "/api/v1/imports/template/dynamic-assessments?waveId=" + wave.id,
  );
  assert.ok(template.ok());
  const headers = (await template.text())
    .replace(/^\uFEFF/, "")
    .trim()
    .split(",");
  const values = {
    school_code: "DEMO-S1",
    student_no: "20240118",
    [tag + "A"]: "20",
    [tag + "B"]: "20",
    [tag + "BG"]: "验收背景",
  };
  for (const cfg of version.snapshot.indicators) {
    if (
      cfg.category !== "背景变量" &&
      cfg.stages.includes("高中") &&
      !(cfg.code in values)
    ) {
      values[cfg.code] = String(
        cfg.direction === "negative"
          ? Number(cfg.upper) - 0.65 * (Number(cfg.upper) - Number(cfg.lower))
          : Number(cfg.lower) + 0.65 * (Number(cfg.upper) - Number(cfg.lower)),
      );
    }
  }
  const csv =
    headers.join(",") +
    "\n" +
    headers.map((k) => values[k] || "").join(",") +
    "\n";
  await dialog
    .getByLabel("CSV / XLSX 文件")
    .setInputFiles({
      name: "results.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
  await dialog.getByRole("button", { name: "预览校验" }).click();
  await dialog.getByText("综合分：65", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "确认导入" }).click();
  await dialog.getByText("已导入 1 条", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("cell", { name: "65", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("cell", { name: "65", exact: true }).waitFor();
  await page.screenshot({
    path: artifact + "/results-1366.png",
    fullPage: true,
  });
  await noOverflow(page);
  const result = await api(
    session,
    "/waves/" + wave.id + "/indicator-results",
    undefined,
    "GET",
  );
  assert.equal(result.items.find((r) => r.studentNo === "20240118").score, 65);
  const current = (
    await api(session, "/indicators?q=" + tag + "A", undefined, "GET")
  ).items[0];
  await api(session, "/indicators/" + current.id + "/status", {
    status: "停用",
    expectedVersion: current.version,
  });
  assert.equal(
    (
      await api(session, "/indicator-versions/" + version.id, undefined, "GET")
    ).snapshot.indicators.find((i) => i.code === tag + "A").status,
    "启用",
  );
  const published = await api(session, "/waves/" + wave.id, undefined, "GET");
  await api(session, "/waves/" + wave.id + "/close", {
    expectedVersion: published.version,
    reason: "指标验收关闭",
  });
  assert.deepEqual(session.errors, []);
  await session.context.close();
  for (const role of ["school", "teacher", "student"]) {
    session = await signIn(role + "_demo");
    const parent = role === "school" ? "waves" : role === "teacher" ? "students" : "academic";
    await session.page.goto(base + "/?mode=live#" + role + "/" + parent);
    assert.equal(await session.page.locator(".sidebar").getByRole("link", { name: "指标测评结果", exact: true }).count(), 0);
    await session.page.getByRole("navigation", { name: /页面标签/ }).getByRole("link", { name: "指标测评结果", exact: true }).click();
    await session.page.getByRole("heading", { name: "指标测评结果", exact: true }).waitFor();
    await session.page.goto(base + "/?mode=live#" + role + "/" + parent + "?tab=results&waveId=" + wave.id);
    await session.page.getByRole("cell", { name: "65", exact: true }).waitFor();
    assert.equal(
      await session.page.getByRole("button", { name: "导入指标测评" }).count(),
      0,
    );
    assert.equal(
      await session.page
        .getByRole("link", { name: "指标体系", exact: true })
        .count(),
      0,
    );
    const data = await api(
      session,
      "/waves/" + wave.id + "/indicator-results",
      undefined,
      "GET",
    );
    assert.ok(data.items.every((r) => r.school === "杭州市西湖区实验学校"));
    if (role === "student") assert.equal(data.total, 1);
    assert.deepEqual(session.errors, []);
    await session.context.close();
  }
  session = await signIn("bureau_demo", "prototype", 1366);
  await session.page
    .getByRole("link", { name: "指标体系", exact: true })
    .click();
  if (!await session.page.getByLabel("指标搜索").isVisible()) await session.page.getByRole("button", { name: "更多筛选" }).click();
  await session.page.getByLabel("指标搜索").fill(tag);
  await session.page.getByRole("button", { name: "查询", exact: true }).click();
  await session.page.getByText("共 4 条 · 第 1 / 1 页").waitFor();
  await noOverflow(session.page);
  assert.deepEqual(session.errors, []);
  await session.context.close();
  console.log(
    JSON.stringify(
      {
        tag,
        waveId: wave.id,
        versionId: version.id,
        artifact,
        passed:
          "Catalogue CRUD, publication, snapshot isolation, wave binding, decimal import, persistence, four-role results, closed history, both modes and desktop layout",
      },
      null,
      2,
    ),
  );
} catch (e) {
  if (session?.page && !session.page.isClosed()) {
    await session.page
      .screenshot({ path: artifact + "/failure.png", fullPage: true })
      .catch(() => {});
    console.error(
      (await session.page.locator("body").innerText()).slice(-7000),
    );
  }
  throw e;
} finally {
  await browser.close();
  // Keep published test history, but do not leave fixture catalogues in the product.
  execFileSync('docker', ['compose', 'exec', '-T', 'api', 'python', '-c',
    'import sys;from app.db import SessionLocal;from app.curate_indicators import archive_test_run;\nwith SessionLocal.begin() as db: print(archive_test_run(db,"bureau_demo",sys.argv[1]))', tag],
    {encoding:'utf8'});
}
