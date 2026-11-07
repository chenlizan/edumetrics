import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';

// Browser plugin not available: use installed Playwright / Chrome on port 5173.
// Flow: archive -> record -> edit / complete / withdraw -> history and role summaries.
const dir='docs/product-design/evidence/student-records';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
let activePage;
const root='/api/v1/student-records',student=f.own[0];
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const capture=async(p,name)=>{await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});};
const attachErrors=p=>{p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(?:409|503|403|404)/.test(m.text()))errors.push(m.text());});};
try{
 python(`
from app.db import SessionLocal
from app.models import User,TeacherClass
from app.security import new_id
with SessionLocal() as db:
 t=db.get(User,'${f.user}')
 for role in ['school','bureau']:
  db.add(User(id=new_id(),account='${f.account}_'+role,password_hash=t.password_hash,name=role+'验收管理员',role=role,region_id=t.region_id,school_id=t.school_id if role=='school' else None))
 db.add(TeacherClass(user_id='${f.otherTeacher}',class_id='${f.classes[0]}'))
 db.commit()
 `);
 const tc=await teacherContext(browser,f),sc=await teacherContext(browser,f,1672,f.account+'_school'),bc=await teacherContext(browser,f,1672,f.account+'_bureau'),pc=await teacherContext(browser,f,1672,f.account+'_other'),st=await teacherContext(browser,f,1672,f.account+'_student');
 const get=(c,path)=>c.request.get(base+root+path),post=(c,path,data)=>c.request.post(base+root+path,{data});
 const before=await (await tc.request.get(base+'/api/v1/students/'+student)).json();
 const payload={kind:'followup',occurredOn:today,body:'并发测试支持计划',dueDate:today,requestId:randomUUID()};
 const creates=await Promise.all([post(tc,`/students/${student}`,payload),post(tc,`/students/${student}`,payload)]);
 assert.deepEqual(creates.map(r=>r.status()),[201,201]);
 const created=await Promise.all(creates.map(r=>r.json()));assert.equal(created[0].id,created[1].id);
 const rid=created[0].id;
 const writes=await Promise.all(['甲','乙'].map(result=>post(tc,`/${rid}/complete`,{expectedVersion:1,result})));
 assert.deepEqual(writes.map(r=>r.status()).sort(),[200,409]);
 assert.equal((await (await get(tc,`/${rid}/history`)).json()).total,2);
 assert.equal((await post(tc,`/students/${student}`,{...payload,body:'改变内容'})).status(),409);
 assert.equal((await get(st,`/students/${student}/summary`)).status(),403);
 assert.equal((await get(bc,`/${rid}/history`)).status(),403);
 assert.equal((await post(pc,`/${rid}/withdraw`,{expectedVersion:2,reason:'越权'})).status(),403);
 const bureau=await (await get(bc,`/students/${student}/summary`)).json();assert.equal('latest' in bureau,false);assert.equal('body' in bureau,false);
 await post(tc,`/${rid}/withdraw`,{expectedVersion:2,reason:'并发验收清理'});
 const redacted=await (await get(pc,`/${rid}`)).json();for(const key of ['body','result','withdrawalReason'])assert.equal(key in redacted,false);
 checks.push('MySQL concurrent creation idempotency and 200/409 version race; role and withdrawal redaction');
 const p=await tc.newPage();activePage=p;attachErrors(p);p.setDefaultTimeout(15000);
 await p.goto(base+'/#teacher/students');await p.locator('.student-records-card').waitFor();
 assert.match(await p.title(),/学生核心素养发展监测平台/);assert.match(p.url(),/#teacher\/students/);assert.match(await p.locator('h1').innerText(),/学生成长档案/);
 await p.getByRole('button',{name:'查看 / 记录',exact:true}).click();await p.getByRole('button',{name:'新增记录',exact:true}).click();
 await p.getByLabel('记录类型',{exact:true}).selectOption('followup');
 await p.getByLabel('记录正文',{exact:true}).fill('   ');await p.getByRole('button',{name:'保存记录',exact:true}).click();await p.getByRole('alert').filter({hasText:'请填写正文'}).waitFor();
 await p.getByLabel('记录正文',{exact:true}).fill('每周阅读后进行交流，记录学生主动表达的变化。<script>window.recordLeak=1</script>');
 await p.getByLabel('跟进截止日（选填）',{exact:true}).fill(today);
 const createUrl=`**/api/v1/student-records/students/${student}`;
 // Simulate a committed response being lost. Retrying the same draft must not duplicate it.
 await p.route(createUrl,async route=>{if(route.request().method()==='POST'){await route.fetch();await route.fulfill({status:503,json:{detail:'模拟保存响应丢失，请重试'}});}else await route.continue();});
 await p.getByRole('button',{name:'保存记录',exact:true}).click();await p.getByRole('alert').filter({hasText:'模拟保存响应丢失'}).waitFor();
 assert.match(await p.getByLabel('记录正文',{exact:true}).inputValue(),/每周阅读/);await capture(p,'teacher-save-retry');
 await p.unroute(createUrl);await p.getByRole('button',{name:'保存记录',exact:true}).click();await p.getByText('记录已保存，摘要与列表已更新。',{exact:true}).waitFor();
 let all=await (await get(tc,`/students/${student}`)).json();assert.equal(all.total,2);let row=all.items.find(r=>r.state==='active');
 assert.equal(await p.evaluate(()=>window.recordLeak),undefined);
 await p.getByRole('button',{name:'编辑记录',exact:true}).click();await p.getByLabel('记录正文',{exact:true}).fill('我的本地草稿：增加同伴分享与每周反馈。');await p.getByLabel('修改原因',{exact:true}).fill('补充跟进措施');
 await tc.request.patch(base+root+'/'+row.id,{data:{kind:row.kind,occurredOn:row.occurredOn,dueDate:row.dueDate,body:'另一窗口更新的正文',expectedVersion:row.version,reason:'并发修订'}});
 await p.getByRole('button',{name:'保存记录',exact:true}).click();await p.getByText('服务器最新版本 2 · 待跟进',{exact:true}).waitFor();assert.match(await p.getByLabel('记录正文',{exact:true}).inputValue(),/我的本地草稿/);await capture(p,'teacher-version-conflict');
 await p.getByRole('button',{name:'保存记录',exact:true}).click();await p.getByText('记录已保存，摘要与列表已更新。',{exact:true}).waitFor();
 await p.getByRole('button',{name:'完成跟进',exact:true}).click();await p.getByLabel('跟进结果',{exact:true}).fill('已连续三周主动分享，后续保持每月观察。');await p.getByRole('button',{name:'确认完成',exact:true}).click();await p.getByText('记录已保存，摘要与列表已更新。',{exact:true}).waitFor();
 assert.equal(await p.getByRole('button',{name:'编辑记录',exact:true}).count(),0);
 await p.getByRole('button',{name:'版本历史',exact:true}).first().click();await p.getByText('版本 4 · 完成跟进',{exact:true}).waitFor();await capture(p,'teacher-history');
 await p.getByRole('button',{name:'返回列表',exact:true}).click();await p.getByRole('button',{name:'撤回记录',exact:true}).click();await p.getByLabel('撤回原因',{exact:true}).fill('测试纠正，重新建立持续观察记录');await p.getByRole('button',{name:'确认撤回',exact:true}).click();await p.getByText('记录已保存，摘要与列表已更新。',{exact:true}).waitFor();
 assert.equal((await (await get(tc,`/students/${student}/summary`)).json()).total,0);
 await p.keyboard.press('Escape');
 checks.push('Teacher UI create, validation, lost-response idempotent retry, conflict draft retention, complete, history, withdraw, literal HTML');
 for(let i=0;i<6;i++)assert.equal((await post(tc,`/students/${student}`,{kind:i%2?'comment':'followup',occurredOn:today,body:i%2?'课堂讨论时愿意倾听同伴，能在反馈后主动修正思路。':'约定每周交流阅读收获，持续观察表达信心与参与情况。',requestId:randomUUID()})).status(),201);
 for(const role of ['teacher','school','bureau'])for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const c=await teacherContext(browser,f,width,role==='teacher'?f.account:f.account+'_'+role),page=await c.newPage();activePage=page;attachErrors(page);page.setDefaultTimeout(15000);
  await page.goto(`${base}/${mode==='live'?'?mode=live':''}#${role}/students`);await page.locator('.student-records-counts').waitFor();
  assert.match(await page.title(),/学生核心素养发展监测平台/);assert.match(await page.locator('h1').innerText(),/学生成长档案/);assert.equal(await page.locator('vite-error-overlay').count(),0);
  const card=page.locator('.student-records-card');await card.scrollIntoViewIfNeeded();
  const box=await card.boundingBox();const footer=await card.locator('.student-records-card-footer').boundingBox();assert.ok(footer.y+footer.height<=box.y+box.height+1,'card footer fits');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await capture(page,`${role}-${mode}-${width}-card`);
  if(role==='bureau')assert.equal(await page.getByRole('button',{name:/查看.*记录/}).count(),0);
  else{
   await page.getByRole('button',{name:role==='teacher'?'查看 / 记录':'查看记录',exact:true}).click();await page.locator('.student-records-item').first().waitFor();
   assert.equal(await page.locator('.student-records-item').count(),5);if(role==='school'){assert.equal(await page.getByRole('button',{name:'新增记录',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'编辑记录',exact:true}).count(),0);}
   await page.getByRole('dialog').getByRole('button',{name:'下一页',exact:true}).click();await page.getByRole('dialog').getByText('已撤回',{exact:true}).first().waitFor();assert.equal(await page.locator('.student-records-item').count(),3);
   await capture(page,`${role}-${mode}-${width}-records`);await page.keyboard.press('Escape');
  }
  checks.push(`${role}/${mode}/${width}: card, pagination, scope controls, no overflow/overlay`);await c.close();
 }
 // Scope is enforced by the database at request time, including after class and school transfers.
 python(`from app.db import SessionLocal;from app.models import Student;db=SessionLocal();p=db.get(Student,'${student}');p.class_id='${f.classes[4]}';db.commit()`);
 assert.equal((await get(tc,`/${row.id}`)).status(),404);assert.equal((await get(pc,`/${row.id}`)).status(),200);
 python(`from app.db import SessionLocal;from app.models import Student,ClassRoom;db=SessionLocal();p=db.get(Student,'${student}');p.class_id='${f.outsideClass}';p.school_id=db.get(ClassRoom,p.class_id).school_id;db.commit()`);
 assert.equal((await get(sc,`/${row.id}`)).status(),404);
 assert.equal((await (await get(bc,`/students/${student}/summary`)).json()).total,0);
 python(`from app.db import SessionLocal;from app.models import Student;db=SessionLocal();p=db.get(Student,'${student}');p.class_id='${f.classes[0]}';p.school_id='${f.school}';db.commit()`);
 const after=await (await tc.request.get(base+'/api/v1/students/'+student)).json();assert.equal(after.score,before.score);assert.equal(after.risk,before.risk);
 checks.push('MySQL same-school and cross-school transfer scopes; scores/risk unchanged');
 assert.deepEqual(errors,[]);checks.push('No relevant console or page errors');
 writeFileSync(`${dir}/acceptance.json`,JSON.stringify({at:new Date().toISOString(),base,browser:'Chrome / Playwright (Browser plugin not available)',checks},null,2));
 console.log('student-records PASS',checks.length,'checks');
}catch(e){if(activePage)await capture(activePage,'failure').catch(()=>{});throw e;}
finally{await browser.close();cleanupTeacherFixture(f);}
