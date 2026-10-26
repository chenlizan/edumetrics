import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';

const dir='docs/product-design/evidence/class-daily';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],errors=[],root='/api/v1/class-management/';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const capture=async(p,name)=>{await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});};
try{
 const context=await teacherContext(browser,f),api=context.request;
 const initial=await (await api.get(base+root+f.classes[0]+'/daily?recordDate='+today)).json();
 assert.equal(initial.version,0);assert.equal(initial.items.length,12);assert.equal(initial.summary.attendanceRate,null);
 const body={recordDate:today,expectedVersion:initial.version,rosterToken:initial.rosterToken,requestId:crypto.randomUUID(),records:initial.items.map((item,index)=>({studentId:item.studentId,attendance:index<10?'出勤':index===10?'迟到':'未记录',performance:index<4?5:null,note:index===0?'积极发言':''}))};
 const saved=await api.put(base+root+f.classes[0]+'/daily',{data:body});assert.equal(saved.status(),200);const state=await saved.json();assert.equal(state.version,1);assert.equal(state.summary.attendanceRate,100);
 const retry=await api.put(base+root+f.classes[0]+'/daily',{data:body});assert.equal(retry.status(),200);assert.equal((await retry.json()).version,1);checks.push('MySQL daily save, summary and same-request idempotency');
 const stale=await api.put(base+root+f.classes[0]+'/daily',{data:{...body,requestId:crypto.randomUUID(),expectedVersion:0}});assert.equal(stale.status(),409);checks.push('Daily optimistic version conflict');
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const c=await teacherContext(browser,f,width),p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(?:503|409)/.test(m.text()))errors.push(m.text())});
  await p.goto(`${base}/${mode==='live'?'?mode=live':''}#teacher/classes`);await p.getByRole('button',{name:'记录今日',exact:true}).waitFor();await p.getByRole('button',{name:'记录今日',exact:true}).click();await p.getByRole('dialog').waitFor();
  await p.getByLabel('记录日期',{exact:true}).waitFor(); assert.equal(await p.getByLabel('记录日期',{exact:true}).inputValue(),today);const attendance=p.getByRole('dialog').locator('select').nth(0),performance=p.getByRole('dialog').locator('select').nth(1);assert.equal(await attendance.inputValue(),'出勤');await performance.selectOption('4');await p.getByRole('button',{name:'保存当天记录',exact:true}).click();await p.getByRole('dialog').waitFor({state:'hidden'});await p.getByText('当天出勤与课堂表现已保存。',{exact:true}).waitFor();
  assert.match(await p.locator('.tc-behavior').innerText(),/出勤率/);assert.equal(await p.locator('.tc-behavior').getByText(/100%/).count()>0,true);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await capture(p,`${mode}-${width}`);checks.push(`${mode}/${width}: daily dialog, save feedback and desktop layout`);await c.close();
 }
 assert.deepEqual(errors,[]);writeFileSync(dir+'/checks.json',JSON.stringify({at:new Date().toISOString(),checks},null,2));console.log('Class daily QA passed',checks.length,'checks');
}finally{await browser.close();cleanupTeacherFixture(f);}
