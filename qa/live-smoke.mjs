import './helpers/protect-demo.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const base = process.env.E2E_URL || 'http://localhost:5173';
if (new URL(base).port !== '5173') throw new Error('前端调测只能使用 5173 端口');
const loginURL=new URL(base);loginURL.searchParams.set('mode','live');loginURL.hash='login';
const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const image = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="146" height="48"><rect width="146" height="48" fill="#f4f8fd"/><text x="17" y="34" font-size="27" fill="#1c497e">ABCDE</text></svg>');

function challenge() {
  const code = 'from datetime import timedelta; from uuid import uuid4; from app.db import SessionLocal; from app.models import Captcha, utcnow; from app.security import token_hash; ident=str(uuid4()); db=SessionLocal(); db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5))); db.commit(); db.close(); print(ident)';
  return execFileSync('docker', ['compose','exec','-T','api','python','-c',code], {encoding:'utf8'}).trim();
}

async function signIn(browser, account) {
  const context = await browser.newContext({viewport:{width:1366,height:900},acceptDownloads:true});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const id = challenge();
  await page.route('**/api/v1/auth/captcha', route => route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({challengeId:id,image})}));
  await page.goto(loginURL.href);
  assert.equal(await page.title(), '学生核心素养发展监测平台');
  assert.equal(await page.getByLabel('账号/手机号').inputValue(), 'bureau_demo');
  assert.equal(await page.getByLabel('密码', {exact:true}).inputValue(), 'DemoPass123!');
  if (account === 'bureau_demo') await page.screenshot({path:'/tmp/edumetrics-login-prefill.png'});
  await page.getByLabel('账号/手机号').fill(account);
  await page.getByLabel('密码', {exact:true}).fill('DemoPass123!');
  await page.getByLabel('验证码', {exact:true}).fill('ABCDE');
  await page.getByRole('button', {name:'登录系统'}).click();
  await page.locator(account === 'bureau_demo' ? '.bureau-dashboard' : account === 'teacher_demo' ? '.teacher-workbench' : account === 'student_demo' ? '.student-portal' : '.live-app').waitFor();
  assert.deepEqual(errors, []);
  return {context,page,errors};
}

const browser = await chromium.launch({headless:true,executablePath:chrome});
try {
  const remembered = await browser.newContext({viewport:{width:1366,height:900}});
  await remembered.addInitScript(() => localStorage.setItem('edumetrics.login-pref.v1', JSON.stringify({account:'student_demo',remember:true})));
  const rememberedPage = await remembered.newPage();
  await rememberedPage.goto(loginURL.href);
  assert.equal(await rememberedPage.getByLabel('账号/手机号').inputValue(), 'student_demo');
  assert.equal(await rememberedPage.getByLabel('密码', {exact:true}).inputValue(), '');
  await remembered.close();

  const bureau = await signIn(browser, 'bureau_demo');
  assert.match(await bureau.page.locator('aside.sidebar').innerText(), /数据导入/);
  await bureau.page.getByRole('link', {name:'学生档案'}).click();
  await bureau.page.getByLabel('搜索姓名或学号').fill('李梓涵');
  await bureau.page.getByRole('button', {name:'查询'}).click();
  await bureau.page.getByText('共 1 条').waitFor();
  await bureau.page.getByRole('button', {name:'查看完整档案'}).click();
  await bureau.page.getByRole('dialog').getByText('2024年秋季监测', {exact:true}).waitFor();
  await bureau.page.screenshot({path:'/tmp/edumetrics-bureau-live.png'});
  await bureau.page.getByRole('dialog').getByRole('button', {name:'关闭', exact:true}).click();
  await bureau.page.getByRole('link', {name:'数据导入'}).click();
  await bureau.page.getByLabel('数据类型').selectOption('students');
  const upload = bureau.page.getByLabel('CSV / XLSX 文件');
  await upload.setInputFiles({name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from('school_code,class_code,student_no,name\nUNKNOWN,G10-3,9999,无效记录\n')});
  await bureau.page.getByRole('button', {name:'预览校验'}).click();
  await bureau.page.getByText('学校不存在，请先导入学校').waitFor();
  assert.equal(await bureau.page.getByRole('button', {name:'确认导入'}).count(), 0);
  await upload.setInputFiles({name:'students.csv',mimeType:'text/csv',buffer:Buffer.from('school_code,class_code,student_no,name\nDEMO-S1,G10-3,20240118,李梓涵\n')});
  await bureau.page.getByRole('button', {name:'预览校验'}).click();
  await bureau.page.getByText('校验通过').waitFor();
  await bureau.page.getByRole('button', {name:'确认导入'}).click();
  await bureau.page.getByText('已导入 1 条').waitFor();
  await bureau.page.screenshot({path:'/tmp/edumetrics-import-live.png'});
  await bureau.page.getByRole('link', {name:'系统设置'}).click();
  await bureau.page.getByRole('heading', {name:'账号列表'}).waitFor();
  await bureau.page.getByRole('button', {name:'新增账号',exact:true}).click();
  await bureau.page.getByRole('dialog', {name:'新增账号'}).waitFor();
  await bureau.page.getByRole('button', {name:'取消',exact:true}).click();
  await bureau.page.getByRole('tab', {name:'操作审计'}).click();
  await bureau.page.getByRole('heading', {name:'已完成操作'}).waitFor();
  assert.deepEqual(bureau.errors, []);
  await bureau.context.close();

  const student = await signIn(browser, 'student_demo');
  assert.doesNotMatch(await student.page.locator('aside.sidebar').innerText(), /数据导入|干预反馈/);
  await student.page.locator('.sidebar').getByRole('link', {name:'学业表现'}).click();
  await student.page.getByRole('heading', {name:'学业表现'}).waitFor();
  await student.page.locator('.sp-table').getByRole('cell', {name:'2024年秋季监测',exact:true}).waitFor();
  const identity = await (await student.context.request.get(`${base}/api/v1/auth/me`)).json();
  const history = await (await student.context.request.get(`${base}/api/v1/students/${identity.user.studentId}/assessments`)).json();
  const historyRows = student.page.locator('table').filter({has:student.page.getByRole('columnheader',{name:'波次',exact:true})}).locator('tbody tr');
  await historyRows.first().waitFor();
  assert.equal(await historyRows.count(),history.length);
  const displayed = await historyRows.evaluateAll(rows => rows.map(row => Array.from(row.querySelectorAll('td'), cell => cell.textContent.trim())));
  assert.deepEqual(displayed.map(cells => [cells[0], cells[1]]), history.map(point => [point.label, point.score === null ? '—' : String(point.score)]));
  await student.page.screenshot({path:'/tmp/edumetrics-student-live.png'});
  assert.deepEqual(student.errors, []);
  await student.context.close();
  console.log('Live browser smoke passed: profile, import preview/commit, accounts, student academic view.');
} finally {
  await browser.close();
}
