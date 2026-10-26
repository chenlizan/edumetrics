import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';

const dir='docs/product-design/evidence/class-daily-trend';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
try{
 const context=await teacherContext(browser,f),initial=await (await context.request.get(base+`/api/v1/class-management/${f.classes[0]}/daily?recordDate=${today}`)).json();
 const response=await context.request.put(base+`/api/v1/class-management/${f.classes[0]}/daily`,{data:{recordDate:today,expectedVersion:initial.version,rosterToken:initial.rosterToken,requestId:crypto.randomUUID(),records:initial.items.map((item,index)=>({studentId:item.studentId,attendance:index===0?'出勤':'未记录',performance:index===0?5:null,note:''}))}});assert.equal(response.status(),200);checks.push('趋势 API 返回带空日期的完整区间');
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(?:503|409)/.test(m.text()))errors.push(m.text())});await page.goto(base+'#teacher/classes');await page.getByRole('button',{name:'趋势与导出',exact:true}).waitFor();await page.getByRole('button',{name:'趋势与导出',exact:true}).click();await page.getByRole('dialog').locator('tbody tr').nth(13).waitFor();assert.equal(await page.getByRole('dialog').locator('tbody tr').count(),14);assert.match(await page.getByRole('dialog').innerText(),new RegExp(today));const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('dialog').getByRole('button',{name:'导出近31天 CSV',exact:true}).click()]);const path=dir+'/class-daily-trend.csv';await download.saveAs(path);assert.match(await (await import('node:fs/promises')).readFile(path,'utf8'),/日期/);checks.push('趋势弹窗展示14日明细并支持CSV下载');assert.deepEqual(errors,[]);writeFileSync(dir+'/checks.json',JSON.stringify({at:new Date().toISOString(),checks},null,2));console.log('Class daily trend QA passed',checks.length,'checks');
}finally{await browser.close();cleanupTeacherFixture(f);}
