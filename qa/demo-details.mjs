import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw Error('前端仅允许5173');
const evidence='docs/product-design/evidence/demo-data';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[];
try {
 for(const role of ['bureau','school','teacher','student']) {
  const context=await browser.newContext({viewport:{width:1366,height:900}});
  const challenge=execFileSync('docker',['compose','exec','-T','api','python','-c','from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)'],{encoding:'utf8'}).trim();
  const login=await context.request.post(base+'/api/v1/auth/login',{data:{account:role+'_demo',password:'DemoPass123!',challengeId:challenge,code:'ABCDE'}});
  assert.equal(login.status(),200);
  const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.url().includes('/api/v1/')&&r.status()>=400)errors.push(r.status()+':'+r.url());});
  const goto=async route=>{await page.goto(base+'/?mode=live#'+role+'/'+route);await page.locator(`aside a[href="#${role}/${route}"][aria-current="page"]`).waitFor();await page.waitForLoadState('networkidle');await page.waitForFunction(()=>!document.querySelector('main')?.innerText.includes('正在加载'));};
  const proof=async name=>{assert.deepEqual(errors,[]);const screenshot='detail-'+name+'.png';await page.screenshot({path:evidence+'/'+screenshot,fullPage:true});checks.push({name,passed:true,screenshot});};
  if(role==='bureau') {
   await goto('students');await page.getByLabel('搜索姓名或学号',{exact:true}).fill('李梓涵');await page.getByRole('button',{name:'查询',exact:true}).click();await page.getByText('共 1 条',{exact:true}).waitFor();
   await page.getByRole('button',{name:'查看完整档案'}).click();const dialog=page.getByRole('dialog');await dialog.getByText('2026年秋季入学摸底',{exact:true}).waitFor();await dialog.getByText('2026年秋季阶段观察',{exact:true}).waitFor();assert((await dialog.innerText()).includes('明远高级中学'));await proof('bureau-student-history');
  }
  if(role==='school') {
   await goto('collection');const row=page.locator('tr').filter({hasText:'高一阶段观察资料核对'});await row.getByRole('button',{name:'查看',exact:true}).click();await page.waitForLoadState('networkidle');assert((await page.locator('main').innerText()).includes('高一阶段观察资料核对'));await proof('school-collection');
  }
  if(role==='teacher') {
   await goto('classes');await page.getByLabel('搜索学生姓名或学号',{exact:true}).fill('李梓涵');await page.getByRole('button',{name:'查看李梓涵',exact:true}).click();await page.getByRole('dialog').getByText('第1学习小组',{exact:true}).waitFor();await proof('teacher-student-seat-group');await page.getByRole('dialog').getByRole('button',{name:'关闭弹窗',exact:true}).click();
   await page.getByRole('button',{name:'趋势与导出',exact:true}).click();await page.getByRole('dialog').waitFor();await page.waitForLoadState('networkidle');await page.getByRole('dialog').getByRole('cell',{name:'2026-10-28',exact:true}).waitFor();await proof('teacher-daily-history');
   await goto('tasks');await page.getByRole('table').getByRole('button',{name:'数学错题归因与再练习',exact:true}).click();await page.getByRole('dialog').getByText('审核意见：请补写第二道题的检验过程，说明如何确认答案满足原题条件。',{exact:true}).waitFor();await proof('teacher-task-feedback');
  }
  if(role==='student') {
   await goto('tasks');await page.getByLabel('我的状态',{exact:true}).selectOption('已退回');const row=page.locator('tr').filter({hasText:'数学错题归因与再练习'});await row.getByRole('button',{name:'查看并处理',exact:true}).click();await page.getByRole('dialog').getByText('请补写第二道题的检验过程，说明如何确认答案满足原题条件。',{exact:true}).waitFor();assert((await page.getByLabel('我的完成记录',{exact:true}).inputValue()).includes('取值范围'));await proof('student-matching-feedback');
   await goto('archive');await page.getByText('把错题原因说清楚',{exact:true}).waitFor();await proof('student-personal-reflections');
  }
  await context.close();console.log(role+' details passed');
 }
 writeFileSync(evidence+'/detail-checks.json',JSON.stringify({checks,passed:checks.length},null,2));
}finally{await browser.close();}
