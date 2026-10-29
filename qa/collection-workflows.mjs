import './helpers/protect-demo.mjs';
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const base = process.env.E2E_URL || "http://localhost:5173";
if (new URL(base).port !== "5173") throw new Error("前端调测只能使用5173端口");
const tag = "E2EC" + Date.now(),
  artifact = "/tmp/edumetrics-collections";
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
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      !/Failed to load resource|net::ERR_FAILED/i.test(msg.text())
    )
      errors.push(msg.text());
  });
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
const sessions = [];
const screenshotDir = "docs/product-design/evidence/data-collection";
mkdirSync(screenshotDir, { recursive: true });
async function checkLayout(session, name) {
  const { page } = session;
  await page
    .getByRole("heading", {
      name: session.user.role === "bureau" ? "数据采集管理" : "数据填报",
      exact: true,
    })
    .waitFor();
  assert.equal(new URL(page.url()).port, "5173");
  assert.ok((await page.title()).includes("学生"));
  assert.equal(
    await page.locator("vite-error-overlay, .vite-error-overlay").count(),
    0,
  );
  assert.equal(
    await page
      .locator(".collection-management .table-scroll")
      .evaluateAll(
        (els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length,
      ),
    0,
    "操作列不应被水平裁切",
  );
  assert.deepEqual(session.errors, []);
  await page.getByText("班级说明填报", { exact: false }).first().waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "No page horizontal overflow",
  );
  await page.screenshot({
    path: `${screenshotDir}/${name}.png`,
    fullPage: false,
  });
}
async function openCollection(session, id) {
  await session.page.goto(
    base +
      (session.mode === "prototype" ? "/" : "/?mode=live") +
      `#${session.user.role}/collection${id ? "?record=" + id : ""}`,
  );
  await session.page
    .getByRole("heading", {
      name: session.user.role === "bureau" ? "数据采集管理" : "数据填报",
      exact: true,
    })
    .waitFor();
}
async function submitNote(session, button, note) {
  await session.page
    .getByRole("button", { name: button, exact: true })
    .first()
    .click();
  const dialog = session.page.getByRole("dialog");
  await dialog.getByLabel("处理说明").fill(note);
  await dialog
    .getByRole("button", {
      name:
        "确认" +
        (button === "提交说明"
          ? "提交学校"
          : button === "审核通过"
            ? "学校审核通过"
            : button === "学校汇总提交"
              ? "汇总提交"
              : button),
      exact: true,
    })
    .click();
  await dialog.waitFor({ state: "hidden" });
}
async function concurrencyChecks(session, school) {
  for (const kind of ["collection", "wave", "aggregate"]) {
    const w = await api(session, "/waves", {
      code: tag + "-RACE-" + kind,
      name: tag + "并发波次" + kind,
      kind: "常规监测",
      startsAt: "2026-09-01",
      endsAt: "2027-11-30",
      stages: ["高中"],
      schoolIds: kind === "aggregate" ? ["school-0", "school-1"] : ["school-0"],
      assessmentMode: "fixed",
    });
    let p = await api(session, `/waves/${w.id}/preview`, {
      expectedVersion: 1,
    });
    await api(session, `/waves/${w.id}/publish`, {
      expectedVersion: 1,
      token: p.token,
    });
    let task = await api(session, "/collection-tasks", {
      name: tag + "并发任务" + kind,
      note: "行锁验收",
      waveId: w.id,
      startsAt: "2026-09-01",
      endsAt: "2027-11-30",
      schoolIds: kind === "aggregate" ? ["school-0", "school-1"] : ["school-0"],
      stages: ["高中"],
    });
    p = await api(session, `/collection-tasks/${task.id}/publish-preview`, {
      expectedVersion: 1,
    });
    task = await api(session, `/collection-tasks/${task.id}/publish`, {
      expectedVersion: 1,
      token: p.token,
    });
    const school2 =
      kind === "aggregate"
        ? await api(session, "/users", {
            account: tag + "school2",
            password: "DemoPass123!",
            name: "并发验收学校管理员",
            role: "school",
            schoolId: "school-1",
          })
        : null;
    const code =
      kind === "aggregate"
        ? `import json,sys,threading
from sqlalchemy import select
from app.db import SessionLocal
from app.models import CollectionTask,Task,Submission,User,utcnow
from app.collections import record_transition
from app.main import task_transition,ActionInput
payload=json.loads(sys.argv[1]);barrier=threading.Barrier(2);outcome=[]
with SessionLocal.begin() as db:
 parent=db.get(CollectionTask,payload['task']);tasks=db.scalars(select(Task).where(Task.collection_id==parent.id)).all(); targets={t.school_id:t.id for t in tasks}
 for task in tasks:
  actor=db.get(User,payload['school0'] if task.school_id=='school-0' else payload['school1'])
  for sub in db.scalars(select(Submission).where(Submission.task_id==task.id)).all():
   sub.status='已通过';sub.version+=1;sub.note='并发验收夹具已提交';sub.review_note='并发验收夹具审核通过';sub.submitted_at=utcnow();sub.reviewed_at=utcnow();record_transition(db,actor,parent,task,'学校审核通过',sub.review_note,sub)
def aggregate(school_id,user_id):
 with SessionLocal() as db:
  # Both transactions establish a read snapshot before either can commit.
  actor=db.get(User,user_id);barrier.wait(5)
  try:
   result=task_transition(targets[school_id],ActionInput(action='汇总提交',note='真实并发汇总验收',expectedVersion=1),actor,db);outcome.append(result['status'])
  except Exception as exc:outcome.append(str(exc))
threads=[threading.Thread(target=aggregate,args=('school-0',payload['school0'])),threading.Thread(target=aggregate,args=('school-1',payload['school1']))]
for t in threads:t.start()
for t in threads:t.join(10);assert not t.is_alive()
assert outcome==['已完成','已完成'],outcome
with SessionLocal() as db:
 parent=db.get(CollectionTask,payload['task']);assert parent.status=='已完成',parent.status
 assert all(t.status=='已完成' for t in db.scalars(select(Task).where(Task.collection_id==parent.id)))
print('Concurrent school summaries passed: both children and parent completed')`
        : `import json,sys,threading
from sqlalchemy import select
from app.db import SessionLocal
from app.models import CollectionTask,Task,Submission,User,Wave,utcnow
from app.collections import lock_for_transition,event
from app.waves import record
from fastapi import HTTPException
payload=json.loads(sys.argv[1]); started=threading.Event(); outcome=[]
closing=SessionLocal(); actor=closing.get(User,payload['actor']); wave=closing.scalar(select(Wave).where(Wave.id==payload['wave']).with_for_update().execution_options(populate_existing=True)); parent=closing.scalar(select(CollectionTask).where(CollectionTask.id==payload['task']).with_for_update().execution_options(populate_existing=True))
if payload['kind']=='wave':
 wave.status='已关闭';wave.version+=1;wave.closed_at=utcnow();wave.close_reason='并发验收';record(closing,actor,wave,'close')
else:
 parent.status='已关闭';parent.version+=1;parent.closed_at=utcnow();parent.close_reason='并发验收';event(closing,actor,parent,'关闭任务',{'reason':'并发验收'})
closing.flush()
def writer():
 with SessionLocal() as db:
  user=db.get(User,payload['actor']);task=db.scalar(select(Task).where(Task.collection_id==payload['task']));started.set()
  try:lock_for_transition(db,user,task);outcome.append(200)
  except HTTPException as exc:outcome.append(exc.status_code)
thread=threading.Thread(target=writer);thread.start();assert started.wait(5);thread.join(.2);assert thread.is_alive(),'Writer must wait on shared wave lock';closing.commit();closing.close();thread.join(10);assert not thread.is_alive();assert outcome==[409],outcome
with SessionLocal() as db:
 rows=db.scalars(select(Submission).join(Task).where(Task.collection_id==payload['task'])).all();assert rows and all(r.status=='待提交' for r in rows)
print(payload['kind']+' close/write lock passed: blocked then 409, no submission changed')`;
    console.log(
      execFileSync(
        "docker",
        [
          "compose",
          "exec",
          "-T",
          "api",
          "python",
          "-c",
          code,
          JSON.stringify({
            kind,
            actor: session.user.id,
            wave: w.id,
            task: task.id,
            school0: school.user.id,
            school1: school2?.id,
          }),
        ],
        { encoding: "utf8" },
      ).trim(),
    );
  }
}
async function importCsv(session, kind, content) {
  const r = await session.context.request.post(
    base + `/api/v1/imports/preview?kind=${kind}`,
    {
      headers: { "X-CSRF-Token": session.csrf },
      multipart: {
        file: {
          name: "rows.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(content),
        },
      },
    },
  );
  assert.ok(r.ok(), await r.text());
  const p = await r.json();
  assert.deepEqual(p.errors, []);
  await api(session, "/imports/commit", { batchId: p.batchId });
}
async function largeSchoolPicker(session) {
  const ids = Array.from({ length: 205 }, (_, i) => String(i).padStart(3, "0"));
  await importCsv(
    session,
    "schools",
    "school_code,name,stage\n" +
      ids.map((i) => `${tag}-S${i},${tag}分页学校${i},小学`).join("\n") +
      "\n",
  );
  await importCsv(
    session,
    "classes",
    "school_code,class_code,name,grade,stage\n" +
      ids.map((i) => `${tag}-S${i},C,一班,一年级,小学`).join("\n") +
      "\n",
  );
  await importCsv(
    session,
    "students",
    "school_code,class_code,student_no,name\n" +
      ids.map((i) => `${tag}-S${i},C,1,验收学生`).join("\n") +
      "\n",
  );
  const first = await api(session, `/schools?q=${tag}&size=200`, null, "GET"),
    second = await api(
      session,
      `/schools?q=${tag}&size=200&page=2`,
      null,
      "GET",
    );
  assert.equal(first.total, 205);
  const w = await api(session, "/waves", {
    code: tag + "-MANY",
    name: tag + "分页波次",
    kind: "常规监测",
    startsAt: "2026-09-01",
    endsAt: "2027-11-30",
    stages: ["小学"],
    schoolIds: [...first.items, ...second.items].map((i) => i.id),
    assessmentMode: "fixed",
  });
  const p = await api(session, `/waves/${w.id}/preview`, {
    expectedVersion: 1,
  });
  await api(session, `/waves/${w.id}/publish`, {
    expectedVersion: 1,
    token: p.token,
  });
  await session.page
    .getByRole("button", { name: "新建任务", exact: true })
    .click();
  const dialog = session.page.getByRole("dialog");
  await dialog.getByLabel("任务名称", { exact: true }).fill(tag + "跨页选择");
  await pick(dialog, "关联波次", tag + "分页波次", tag + "分页波次");
  await dialog.getByLabel("小学", { exact: true }).check();
  await dialog.getByLabel("填报要求", { exact: true }).fill("跨页范围核对");
  const picker = dialog.locator(".collection-school-picker");
  await picker.getByLabel(tag + "分页学校000", { exact: true }).check();
  for (let page = 2; page <= 11; page++) {
    await picker.getByRole("button", { name: "下一页", exact: true }).click();
    await picker
      .getByText(`共 205 条 · 第 ${page} / 11 页`, { exact: true })
      .waitFor();
  }
  await picker.getByLabel(tag + "分页学校204", { exact: true }).check();
  await picker.getByLabel("搜索目标学校").fill(tag + "分页学校000");
  await picker.getByRole("button", { name: "搜索学校", exact: true }).click();
  await picker.getByLabel(tag + "分页学校000", { exact: true }).waitFor();
  assert.equal(
    await picker.getByLabel(tag + "分页学校000", { exact: true }).isChecked(),
    true,
  );
  await dialog.screenshot({
    path: `${screenshotDir}/school-picker-over-200.png`,
  });
  await dialog.getByRole("button", { name: "保存草稿", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const draft = (
    await api(session, `/collection-tasks?q=${tag}跨页选择`, null, "GET")
  ).items[0];
  assert.equal(draft.schoolIds.length, 2);
}
try {
  const bureau = await signIn("bureau_demo", "prototype");
  bureau.mode = "prototype";
  sessions.push(bureau);
  const school = await signIn("school_demo", "live", 1366);
  sessions.push(school);
  const teacher = await signIn("teacher_demo", "prototype", 1366);
  teacher.mode = "prototype";
  sessions.push(teacher);
  const wave = await api(bureau, "/waves", {
    code: tag,
    name: tag + "采集波次",
    kind: "常规监测",
    startsAt: "2026-09-01",
    endsAt: "2027-11-30",
    schoolIds: ["school-0", "school-1"],
    stages: ["高中"],
    note: "采集联调",
    assessmentMode: "fixed",
  });
  const wp = await api(bureau, `/waves/${wave.id}/preview`, {
    expectedVersion: 1,
  });
  await api(bureau, `/waves/${wave.id}/publish`, {
    expectedVersion: 1,
    token: wp.token,
  });
  await openCollection(bureau);
  // Network failure preserves the create form and server 422 renders clearly.
  await bureau.page
    .getByRole("button", { name: "新建任务", exact: true })
    .click();
  let dialog = bureau.page.getByRole("dialog");
  await dialog.getByLabel("任务名称", { exact: true }).fill(tag + "统一填报");
  await pick(dialog, "关联波次", tag, tag + "采集波次");
  await dialog.getByLabel("开始日期", { exact: true }).fill("2026-09-01");
  await dialog.getByLabel("截止日期", { exact: true }).fill("2026-09-30");
  await dialog.getByLabel("高中", { exact: true }).check();
  await dialog
    .getByLabel("填报要求", { exact: true })
    .fill("核对班级记录并提交说明");
  await dialog.getByLabel("杭州市西湖区实验学校", { exact: true }).check();
  await dialog.getByLabel("文一中学", { exact: true }).check();
  await dialog.screenshot({ path: `${screenshotDir}/create-modal-1672.png` });
  await bureau.page.setViewportSize({ width: 1366, height: 900 });
  await dialog.screenshot({ path: `${screenshotDir}/create-modal-1366.png` });
  await bureau.page.setViewportSize({ width: 1672, height: 941 });
  await bureau.page.route("**/api/v1/collection-tasks", (r) =>
    r.request().method() === "POST" ? r.abort() : r.continue(),
  );
  await dialog.getByRole("button", { name: "保存草稿", exact: true }).click();
  await dialog
    .getByRole("alert")
    .getByText("无法连接服务器", { exact: false })
    .waitFor();
  assert.equal(
    await dialog.getByLabel("任务名称", { exact: true }).inputValue(),
    tag + "统一填报",
  );
  await bureau.page.unroute("**/api/v1/collection-tasks");
  await dialog.getByLabel("截止日期", { exact: true }).fill("2026-08-01");
  await dialog.getByRole("button", { name: "保存草稿", exact: true }).click();
  await dialog
    .getByRole("alert")
    .getByText("截止日期不得早于开始日期", { exact: false })
    .waitFor();
  await dialog.getByLabel("截止日期", { exact: true }).fill("2026-09-30");
  // Delay the actual write and verify the button prevents duplicate submissions.
  await bureau.page.route("**/api/v1/collection-tasks", async (r) => {
    if (r.request().method() === "POST") {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    await r.continue();
  });
  await dialog.getByRole("button", { name: "保存草稿", exact: true }).click();
  assert.equal(
    await dialog
      .getByRole("button", { name: "保存草稿", exact: true })
      .isDisabled(),
    true,
  );
  await dialog.waitFor({ state: "hidden" });
  await bureau.page.unroute("**/api/v1/collection-tasks");
  const task = (await api(bureau, `/collection-tasks?q=${tag}`, null, "GET"))
    .items[0];
  assert.equal(task.status, "草稿");
  // Publish token conflict from a real edit, then publish from a refreshed version.
  await bureau.page
    .getByRole("row")
    .filter({ hasText: tag + "统一填报" })
    .getByRole("button", { name: "发布", exact: true })
    .click();
  dialog = bureau.page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "预览发布名单", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "确认发布任务", exact: true })
    .waitFor();
  await dialog.screenshot({ path: `${screenshotDir}/publish-modal-1672.png` });
  await api(
    bureau,
    `/collection-tasks/${task.id}`,
    {
      name: task.name,
      note: task.note + "（已更新）",
      waveId: task.waveId,
      startsAt: task.startsAt,
      endsAt: task.endsAt,
      schoolIds: task.schoolIds,
      stages: task.stages,
      expectedVersion: 1,
    },
    "PATCH",
  );
  await dialog
    .getByRole("button", { name: "确认发布任务", exact: true })
    .click();
  await dialog
    .getByRole("alert")
    .getByText("状态或配置已变化", { exact: false })
    .waitFor();
  await dialog.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await bureau.page
    .getByRole("button", { name: "刷新数据", exact: true })
    .click();
  await bureau.page
    .getByRole("row")
    .filter({ hasText: tag + "统一填报" })
    .getByRole("button", { name: "发布", exact: true })
    .click();
  dialog = bureau.page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "预览发布名单", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "确认发布任务", exact: true })
    .click();
  await dialog.waitFor({ state: "hidden" });
  await openCollection(teacher, task.id);
  assert.equal(
    await teacher.page
      .getByRole("button", { name: "新建任务", exact: true })
      .count(),
    0,
  );
  await submitNote(teacher, "提交说明", "教师核对完成");
  await openCollection(school, task.id);
  await submitNote(school, "退回填报", "请补充说明");
  await teacher.page
    .getByRole("button", { name: "刷新数据", exact: true })
    .click();
  await submitNote(teacher, "提交说明", "补充完成，重新提交");
  await school.page
    .getByRole("button", { name: "刷新数据", exact: true })
    .click();
  await submitNote(school, "审核通过", "审核符合要求");
  await submitNote(school, "学校汇总提交", "本校审核汇总完成");
  await school.page.reload();
  await school.page.getByText("学校汇总", { exact: false }).first().waitFor();
  assert.equal(
    (await api(school, `/collection-tasks/${task.id}`, null, "GET"))
      .completedSchools,
    1,
  );
  assert.equal(
    (await api(bureau, `/collection-tasks/${task.id}`, null, "GET")).status,
    "已发布",
  );
  await checkLayout(school, "school-1366");
  await checkLayout(teacher, "teacher-1366");
  await school.page.setViewportSize({ width: 1672, height: 941 });
  await checkLayout(school, "school-1672");
  await teacher.page.setViewportSize({ width: 1672, height: 941 });
  await checkLayout(teacher, "teacher-1672");
  await openCollection(bureau, task.id);
  await checkLayout(bureau, "bureau-1672");
  await bureau.page.setViewportSize({ width: 1366, height: 900 });
  await checkLayout(bureau, "bureau-1366");
  // Import preview + persisted errors. Closing collection does not prevent wave import.
  const fixed = await api(bureau, `/collection-tasks/${task.id}`, null, "GET");
  await bureau.page
    .getByRole("row")
    .filter({ hasText: tag + "统一填报" })
    .getByRole("button", { name: "关闭", exact: true })
    .click();
  dialog = bureau.page.getByRole("dialog");
  await dialog.getByLabel("关闭原因").fill("采集说明截止，成绩继续导入");
  await dialog
    .getByRole("button", { name: "确认提前关闭", exact: true })
    .click();
  await dialog.waitFor({ state: "hidden" });
  await bureau.page
    .getByRole("button", { name: "导入关联波次成绩", exact: true })
    .click();
  dialog = bureau.page.getByRole("dialog");
  const invalidFile = Buffer.from(
    "school_code,student_no,wave_code,score\n" +
      Array.from({ length: 125 }, () => `DEMO-S1,20240118,${tag},999`).join(
        "\n",
      ) +
      "\n",
  );
  await dialog.getByLabel("CSV / XLSX 文件").setInputFiles({
    name: "invalid.csv",
    mimeType: "text/csv",
    buffer: invalidFile,
  });
  await dialog.getByRole("button", { name: "预览校验", exact: true }).click();
  await dialog.getByText("249 项校验问题", { exact: false }).waitFor();
  await dialog.getByText("此处展示前100项", { exact: false }).waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: "确认导入", exact: true }).count(),
    0,
  );
  const file = Buffer.from(
    `school_code,student_no,wave_code,score\nDEMO-S1,20240118,${tag},0\n`,
  );
  await dialog
    .getByLabel("CSV / XLSX 文件")
    .setInputFiles({ name: "fixed.csv", mimeType: "text/csv", buffer: file });
  await dialog.getByRole("button", { name: "预览校验", exact: true }).click();
  await dialog.getByRole("button", { name: "确认导入", exact: true }).click();
  await dialog.getByText("已导入 1 条", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  assert.equal(
    (await api(bureau, `/collection-tasks/${task.id}`, null, "GET")).status,
    "已关闭",
  );
  await bureau.page
    .getByRole("button", { name: "查看问题", exact: true })
    .first()
    .click();
  dialog = bureau.page.getByRole("dialog");
  await dialog.getByText("共 249 条 · 第 1 / 13 页", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "下一页", exact: true }).click();
  await dialog.getByText("共 249 条 · 第 2 / 13 页", { exact: true }).waitFor();
  await dialog.screenshot({
    path: `${screenshotDir}/import-issues-page-2.png`,
  });
  await dialog.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  // School also creates a scoped draft through its real entry.
  await school.page
    .getByRole("button", { name: "新建任务", exact: true })
    .click();
  dialog = school.page.getByRole("dialog");
  await dialog.getByLabel("任务名称", { exact: true }).fill(tag + "学校自建");
  await pick(dialog, "关联波次", tag, tag + "采集波次");
  await dialog.getByLabel("高中", { exact: true }).check();
  await dialog.getByLabel("填报要求", { exact: true }).fill("本校核对说明");
  await dialog.getByRole("button", { name: "保存草稿", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const ownDraft = (
    await api(school, `/collection-tasks?q=${tag}学校自建`, null, "GET")
  ).items[0];
  assert.deepEqual(ownDraft.schoolIds, ["school-0"]);
  const noDraft = await bureau.context.request.get(
    base + `/api/v1/collection-tasks/${ownDraft.id}`,
  );
  assert.equal(noDraft.status(), 404);
  await api(bureau, `/waves/${wave.id}/close`, {
    expectedVersion: 2,
    reason: "完成联调",
  });
  const closedSub = (
    await api(teacher, `/collection-tasks/${task.id}/classes`, null, "GET")
  ).items[0];
  const rejected = await teacher.context.request.post(
    base + `/api/v1/tasks/${closedSub.taskId}/transition`,
    {
      headers: { "X-CSRF-Token": teacher.csrf },
      data: {
        action: "提交学校",
        targetId: closedSub.id,
        expectedVersion: closedSub.version,
        note: "不允许",
      },
    },
  );
  assert.equal(rejected.status(), 409);
  // No-result filters and reset use real responses.
  await bureau.page.getByLabel("搜索任务名称").fill("NO-MATCH-" + tag);
  await bureau.page.getByRole("button", { name: "查询", exact: true }).click();
  await bureau.page
    .getByText("没有符合条件的采集任务", { exact: true })
    .waitFor();
  await bureau.page.getByRole("button", { name: "重置", exact: true }).click();
  await concurrencyChecks(bureau, school);
  await largeSchoolPicker(bureau);
  for (const session of sessions) assert.deepEqual(session.errors, []);
  console.log(
    "Collection browser passed: draft/network/422/version conflict/publish, teacher submit, school return/approve/summary, close, independent zero-score import, persistence and 1366/1672 layouts.",
  );
} finally {
  for (const session of sessions) await session.context.close();
  await browser.close();
}
