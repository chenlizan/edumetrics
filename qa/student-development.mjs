import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';
// Browser plugin not available; Playwright/Chrome. Archive -> CRUD -> literacy -> same-version results.
const dir='docs/product-design/evidence/student-development';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
let active;
const call=async(c,path,data,method=data?'post':'get')=>{const r=await c.request[method](base+'/api/v1'+path,data?{data}:{});assert(r.ok(),await r.text());return r.json();};
const capture=async(p,name)=>{await p.evaluate(()=>document.fonts.ready);await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await p.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});};
const attach=p=>{active=p;p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(?:503|409|404)/.test(m.text()))errors.push(m.text());});};
const confirm=async(p,locator,accept)=>Promise.all([p.waitForEvent('dialog').then(d=>accept?d.accept():d.dismiss()),locator.click()]);
try {
 const c=await teacherContext(browser,f,1672,f.account+'_student'),p=await c.newPage();attach(p);
 await p.goto(base+'/#student/overview');await p.locator('.sp-welcome').waitFor({timeout:30000});await p.locator('.sidebar').getByRole('link',{name:'我的成长档案',exact:true}).click();await p.getByText('从记录一次小小的成长开始',{exact:true}).waitFor();
 assert.equal(await p.title(),'学生核心素养发展监测平台');
 await capture(p,'archive-empty');
 await p.getByRole('button',{name:'记录成长',exact:true}).click();const d=p.getByRole('dialog');
 assert.equal(await d.getByRole('button',{name:'保存记录',exact:true}).isDisabled(),true);
 const body='<script>window.privateLeak=1</script> 我学会了倾听与合作。';
 await d.getByLabel('记录标题',{exact:true}).fill('校园志愿活动');await d.getByLabel('记录类型',{exact:true}).selectOption('activity');
 await d.getByLabel('发生日期',{exact:true}).fill('2025-06-01');await d.getByLabel('成长方向',{exact:true}).selectOption('社会责任');await d.getByLabel('内容与收获',{exact:true}).fill(body);
 await confirm(p,d.getByRole('button',{name:'关闭',exact:true}).last(),false);assert.equal(await d.getByLabel('内容与收获',{exact:true}).inputValue(),body);
 await Promise.all([p.waitForEvent('dialog').then(dialog=>dialog.dismiss()),p.evaluate(()=>history.back())]);await p.waitForURL('**/#student/archive');assert.equal(await d.getByLabel('内容与收获',{exact:true}).inputValue(),body);
 // Server commits but response is lost; retry the identical create without duplicating it.
 let lost=true;
 await p.route('**/api/v1/student-portal/entries',async route=>{if(route.request().method()==='POST'&&lost){lost=false;const r=await route.fetch();assert.equal(r.status(),201);await route.fulfill({status:503,json:{detail:'模拟保存响应丢失'}});}else await route.continue();});
 await d.getByRole('button',{name:'保存记录',exact:true}).click();await d.getByRole('alert').filter({hasText:'模拟保存响应丢失'}).waitFor();assert.equal(await d.getByLabel('内容与收获',{exact:true}).inputValue(),body);await capture(p,'create-retry');
 await d.getByRole('button',{name:'保存记录',exact:true}).click();await p.getByRole('status').filter({hasText:'记录已保存'}).waitFor();await p.unroute('**/api/v1/student-portal/entries');
 let list=await call(c,'/student-portal/entries');assert.equal(list.total,1);let entry=list.items[0];
 assert.equal(await p.evaluate(()=>window.privateLeak),undefined);
 await p.reload();await p.getByRole('heading',{name:'校园志愿活动',exact:true}).waitFor();
 await p.locator('.sidebar').getByRole('link',{name:'综合素养',exact:true}).click();await p.getByRole('heading',{name:'校园志愿活动',exact:true}).waitFor();
 checks.push('Private activity create, refresh persistence, cross-page sync, literal HTML, cancelled close/navigation, lost-response idempotent retry');
 await p.getByRole('button',{name:'查看与编辑 →',exact:true}).click();await d.getByLabel('内容与收获',{exact:true}).fill('本窗口未保存的修改');
 const fields=({id,version,createdAt,updatedAt,attachmentCount,...v})=>v;
 await call(c,'/student-portal/entries/'+entry.id,{...fields(entry),body:'另一窗口的新内容',expectedVersion:entry.version},'patch');
 await d.getByRole('button',{name:'保存记录',exact:true}).click();await d.getByRole('alert').filter({hasText:'记录已被修改'}).waitFor();assert.equal(await d.getByLabel('内容与收获',{exact:true}).inputValue(),'本窗口未保存的修改');await capture(p,'version-conflict');
 await confirm(p,d.getByRole('button',{name:'载入最新记录',exact:true}),false);assert.equal(await d.getByLabel('内容与收获',{exact:true}).inputValue(),'本窗口未保存的修改');
 await confirm(p,d.getByRole('button',{name:'载入最新记录',exact:true}),true);await p.waitForFunction(()=>document.querySelector('textarea[aria-label="内容与收获"]')?.value==='另一窗口的新内容');assert.equal(await d.getByLabel('内容与收获',{exact:true}).inputValue(),'另一窗口的新内容');
 await d.getByLabel('内容与收获',{exact:true}).fill('核对后的最终收获');await d.getByRole('button',{name:'保存记录',exact:true}).click();await p.getByText('核对后的最终收获',{exact:true}).waitFor();
 await p.getByRole('button',{name:'查看与编辑 →',exact:true}).click();await confirm(p,d.getByRole('button',{name:'删除记录',exact:true}),false);assert.equal(await d.count(),1);
 await confirm(p,d.getByRole('button',{name:'删除记录',exact:true}),true);await p.getByText('还没有活动经历',{exact:true}).waitFor();
 await p.locator('.sidebar').getByRole('link',{name:'我的成长档案',exact:true}).click();await p.getByText('从记录一次小小的成长开始',{exact:true}).waitFor();
 checks.push('Concurrent edit 409 retains draft, explicit reload/cancel, versioned save, cancel/confirm delete and cross-page removal');
 for(let i=0;i<10;i++)await call(c,'/student-portal/entries',{id:randomUUID(),kind:i%2?'reflection':'activity',title:i===0?'探索与实践：一次校园志愿活动':'我的成长记录 '+i,occurredOn:`2025-09-${String(i+1).padStart(2,'0')}`,category:i%2?'学业能力':'社会责任',body:'今天，我和同学一起完成了计划中的行动。\n我学会了更清楚地表达自己的想法，也尝试从不同角度理解问题。下一次，我想提前安排时间，给复盘留出空间。'});
 await p.getByRole('button',{name:'刷新记录',exact:true}).click();await p.getByText('共 10 条 · 第 1 / 2 页').waitFor();await p.getByRole('button',{name:'下一页',exact:true}).click();await p.getByText('共 10 条 · 第 2 / 2 页').waitFor();
 await p.getByLabel('记录标题查询',{exact:true}).fill('探索与实践');await p.getByRole('button',{name:'查询',exact:true}).click();await p.getByText('共 1 条 · 第 1 / 1 页').waitFor();
 await p.getByRole('button',{name:'重置',exact:true}).click();await p.getByLabel('记录类型筛选',{exact:true}).selectOption('reflection');await p.getByText('共 5 条 · 第 1 / 1 页').waitFor();
 await p.route('**/api/v1/student-portal/entries?**',r=>r.fulfill({status:503,json:{detail:'模拟记录加载失败'}}));await p.getByRole('button',{name:'刷新记录',exact:true}).click();await p.getByRole('alert').filter({hasText:'模拟记录加载失败'}).waitFor();await p.unroute('**/api/v1/student-portal/entries?**');await p.getByRole('button',{name:'重试',exact:true}).click();await p.getByText('共 5 条 · 第 1 / 1 页').waitFor();
 checks.push('Record pagination, title search, kind filter, load failure and retry');
 // Fixed assessment null vs zero and comparable prior result.
 python(`from app.db import SessionLocal;from app.models import Assessment;from sqlalchemy import select;db=SessionLocal();r=db.scalar(select(Assessment).where(Assessment.student_id=='${f.own[0]}',Assessment.wave_id=='${f.waves[3]}'));r.score=76;r.dimensions=[0,None,72,86,80,91];db.commit()`);
 await p.locator('.sidebar').getByRole('link',{name:'综合素养',exact:true}).click();await p.getByLabel('素养测评波次').waitFor();assert.match(await p.locator('.sd-dimensions article').nth(0).innerText(),/0/);assert.match(await p.locator('.sd-dimensions article').nth(1).innerText(),/—/);assert.equal(await p.locator('.sd-radar circle').count(),5);
 await capture(p,'literacy-missing');
 await p.getByLabel('素养测评波次').selectOption(f.waves[0]);assert.equal((await p.locator('.metric').filter({hasText:'较上次同口径变化'}).locator('.metric-value').innerText()).trim(),'—');
 checks.push('Fixed dimensions preserve zero/null; incomplete radar does not close missing points; first-wave no delta');
 await c.close();
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
   const context=await teacherContext(browser,f,width,f.account+'_student'),page=await context.newPage();attach(page);
   for(const id of ['archive','literacy']){
     await page.goto(base+(mode==='live'?'/?mode=live':'/')+'#student/'+id);await page.getByText('个人自主记录 · 仅本人可见',{exact:true}).waitFor();await page.locator('.sd-timeline article').first().waitFor();if(id==='literacy')await page.getByLabel('素养测评波次').waitFor();else await page.locator('.sp-welcome').waitFor();
     assert.equal(await page.locator('vite-error-overlay').count(),0);
     const layout=await page.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth}));assert(layout.width<=width+1,JSON.stringify(layout));
     assert.doesNotMatch(await page.locator('main').innerText(),/演示样本|教师评语|成长跟进|此模块正在建设中/);
     await capture(page,`${mode}-${width}-${id}`);checks.push({mode,width,page:id,layout});
   }
   await context.close();
 }
 // Dynamic themes with different ordering across waves and a different version.
 const dynamic=JSON.parse(python(`
import json
from datetime import datetime
from app.db import SessionLocal
from app.models import IndicatorVersion,DynamicAssessment,Wave
from app.security import new_id
with SessionLocal() as db:
 versions=[new_id(),new_id()];waves=[]
 for i,vid in enumerate(versions):db.add(IndicatorVersion(id=vid,region_id='${f.region}',code=vid,name='素养指标版本'+str(i),revision=1,snapshot={},actor_id='${f.user}'))
 db.flush()
 for i,score in enumerate([40,60,90,55]):
  wid=new_id();waves.append(wid);vid=versions[0 if i<2 else 1]
  db.add(Wave(id=wid,region_id='${f.region}',code=wid,name='素养指标波次'+str(i),starts_at=datetime(2028,i+1,1),assessment_mode='indicators',indicator_version_id=vid));db.flush()
  themes=[dict(id='b',name='协作与实践探索能力',score=None if i==0 else 70,weight='50'),dict(id='a',name='自主学习与长期目标规划能力',score=20+i*20,weight='50')]
  if i==1:themes.reverse()
  calculated=dict(score=score,themes=themes) if i<3 else dict(score=score)
  db.add(DynamicAssessment(wave_id=wid,student_id='${f.own[0]}',indicator_version_id=vid,raw={},calculated=calculated,valid=True))
 db.commit();print(json.dumps(waves))
 `));
 const dc=await teacherContext(browser,f,1366,f.account+'_student'),dp=await dc.newPage();attach(dp);await dp.goto(base+'/#student/literacy');await dp.getByText('本次结果尚无主题维度数据',{exact:true}).waitFor();
 await dp.getByLabel('素养测评波次').selectOption(dynamic[2]);const delta=dp.locator('.metric').filter({hasText:'较上次同口径变化'}).locator('.metric-value');assert.equal((await delta.innerText()).trim(),'—');
 await dp.getByLabel('素养测评波次').selectOption(dynamic[1]);assert.equal((await delta.innerText()).trim(),'+20');
 const a=dp.locator('.sd-dimensions article').filter({hasText:'自主学习与长期目标规划能力'}),b=dp.locator('.sd-dimensions article').filter({hasText:'协作与实践探索能力'});assert.match(await a.innerText(),/较上次 \+20/);assert.match(await b.innerText(),/较上次 —/);
 assert.equal(await dp.locator('.sd-selected').count(),1);await capture(dp,'dynamic-themes');
 checks.push('Dynamic missing themes, same-version +20, distinct-version no delta, theme id alignment despite reordering');
 python(`from app.db import SessionLocal;from app.models import Assessment,DynamicAssessment;from sqlalchemy import delete;db=SessionLocal();db.execute(delete(Assessment).where(Assessment.student_id=='${f.own[0]}'));db.execute(delete(DynamicAssessment).where(DynamicAssessment.student_id=='${f.own[0]}'));db.commit()`);
 await dp.reload();await dp.getByText('暂无素养测评记录',{exact:true}).waitFor();await capture(dp,'literacy-empty');await dc.close();
 checks.push('Empty measurements retain real activity records without invented scores');
 assert.deepEqual(errors,[]);writeFileSync(dir+'/checks.json',JSON.stringify({passed:true,browser:'Browser plugin not available; Playwright / Chrome',checks,errors},null,2));console.log('Student development passed:',checks.length,'checks');
} catch(e) {if(active&&!active.isClosed())await active.screenshot({path:dir+'/failure.png',timeout:5000}).catch(()=>{});throw e;}
finally {await browser.close();cleanupTeacherFixture(f);}
