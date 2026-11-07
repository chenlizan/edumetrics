import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';
// Browser plugin not available. Private record -> upload -> authorized download -> remove.
const dir='docs/product-design/evidence/student-attachments';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const photo=readFileSync('public/assets/brand/product-logo.png');
const file=(name='活动照片.png',buffer=photo)=>({name,mimeType:'image/png',buffer});
const capture=async(p,name)=>{await p.evaluate(()=>document.fonts.ready);await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await p.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});};
const attach=p=>{p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(?:503|409|404|422)/.test(m.text()))errors.push(m.text());});};
const confirm=async(p,button,yes)=>Promise.all([p.waitForEvent('dialog').then(d=>yes?d.accept():d.dismiss()),button.click()]);
const url=e=>`${base}/api/v1/student-portal/entries/${e.id}`;
const get=async(c,u)=>{const r=await c.request.get(u);assert(r.ok(),await r.text());return r.json();};
const create=async(c,title)=>{const r=await c.request.post(base+'/api/v1/student-portal/entries',{data:{id:randomUUID(),kind:'activity',title,occurredOn:'2026-01-01',category:'社会责任',body:'参与志愿活动，记录自己的收获。'}});assert.equal(r.status(),201,await r.text());return r.json();};
const upload=(c,e,name,id=randomUUID())=>c.request.post(url(e)+'/attachments',{multipart:{id,expectedVersion:String(e.version),file:file(name)}});
let active;
try {
 const c=await teacherContext(browser,f,1672,f.account+'_student'),teacher=await teacherContext(browser,f);let e=await create(c,'志愿活动与实践收获');
 const p=await c.newPage();active=p;attach(p);await p.goto(base+'/#student/archive');await p.getByRole('button',{name:'查看与编辑 →'}).click();const d=p.getByRole('dialog');await d.getByText('暂无附件，可补充活动照片或 PDF 材料。',{exact:true}).waitFor();
 assert.equal(await p.title(),'学生核心素养发展监测平台');
 await d.getByLabel('内容与收获').fill('尚未保存的文字');assert.equal(await d.getByLabel('选择私人附件').isDisabled(),true);
 await d.getByLabel('内容与收获').fill('参与志愿活动，记录自己的收获。');
 await d.getByLabel('选择私人附件').setInputFiles(file());
 assert.equal(await d.getByLabel('内容与收获').isDisabled(),true);
 await confirm(p,d.getByRole('button',{name:'关闭',exact:true}),false);await d.getByText('活动照片.png ·',{exact:false}).waitFor();
 let release;const pending=new Promise(r=>release=r);let received;
 const started=new Promise(r=>received=r);
 const routePattern='**/api/v1/student-portal/entries/'+e.id+'/attachments';
 await p.route(routePattern,async route=>{if(route.request().method()==='POST'){received();await pending;const result=await route.fetch();assert.equal(result.status(),201);await route.fulfill({status:503,json:{detail:'模拟上传响应丢失'}});}else await route.continue();});
 await d.getByRole('button',{name:'上传附件',exact:true}).click();await started;
 assert.equal(await d.getByRole('button',{name:'关闭',exact:true}).isDisabled(),true);
 await p.evaluate(()=>{location.hash='#student/literacy';});await p.waitForURL('**/#student/archive');assert.equal(await d.count(),1);
 release();await d.getByRole('alert').filter({hasText:'模拟上传响应丢失'}).waitFor();await capture(p,'upload-response-lost');await p.unroute(routePattern);
 await d.getByRole('button',{name:'上传附件',exact:true}).click();await d.getByText('附件已上传，仅本人可见',{exact:true}).waitFor();
 let state=await get(c,url(e)+'/attachments');e=state.entry;let attachment=state.items[0];assert.equal(state.items.length,1);assert.equal(e.attachmentCount,1);
 const dl=p.waitForEvent('download');await d.getByRole('button',{name:'下载附件 活动照片.png',exact:true}).click();const downloaded=await dl;
 assert.equal(downloaded.suggestedFilename(),'活动照片.png');assert.deepEqual(readFileSync(await downloaded.path()),photo);
 const denied=await teacher.request.get(url(e)+'/attachments/'+attachment.id+'/download');assert.equal(denied.status(),403);
 await d.getByRole('button',{name:'关闭',exact:true}).click();await p.locator('.sd-entry-meta').filter({hasText:'1个附件'}).waitFor();
 await p.locator('.sidebar').getByRole('link',{name:'综合素养',exact:true}).click();await p.locator('.sd-entry-meta').filter({hasText:'1个附件'}).waitFor();await p.getByRole('button',{name:'查看与编辑 →'}).click();await d.getByRole('button',{name:'下载附件 活动照片.png',exact:true}).waitFor();
 checks.push('Upload/download bytes match; lost-response retry idempotent; busy navigation blocked; unsaved text/file guards; cross-page counts; teacher download denied');
 // Create a real concurrent text edit after this dialog opened.
 await d.getByLabel('选择私人附件').setInputFiles(file('第二张照片.png'));
 const {id,version,createdAt,updatedAt,attachmentCount,...fields}=e;
 const changed=await c.request.patch(url(e),{data:{...fields,body:'另一窗口更新后的正文',expectedVersion:e.version}});assert.equal(changed.status(),200,await changed.text());
 await d.getByRole('button',{name:'上传附件',exact:true}).click();await d.getByRole('alert').filter({hasText:'记录或附件已变化'}).waitFor();await capture(p,'attachment-version-conflict');
 await d.getByRole('button',{name:'载入最新记录',exact:true}).click();await p.waitForFunction(()=>document.querySelector('textarea[aria-label="内容与收获"]')?.value==='另一窗口更新后的正文');
 await d.getByRole('button',{name:'上传附件',exact:true}).click();await d.getByRole('button',{name:'下载附件 第二张照片.png',exact:true}).waitFor();
 await p.route('**/attachments/*/download',r=>r.fulfill({status:503,json:{detail:'模拟下载失败'}}));await d.getByRole('button',{name:'下载附件 第二张照片.png',exact:true}).click();await d.getByRole('alert').filter({hasText:'模拟下载失败'}).waitFor();await p.unroute('**/attachments/*/download');
 await confirm(p,d.getByRole('button',{name:'删除附件 第二张照片.png',exact:true}),false);assert.equal(await d.getByRole('button',{name:'下载附件 第二张照片.png',exact:true}).count(),1);
 await confirm(p,d.getByRole('button',{name:'删除附件 第二张照片.png',exact:true}),true);await d.getByText('附件已删除',{exact:true}).waitFor();
 assert.equal((await get(c,url(e)+'/attachments')).items.length,1);
 checks.push('409 retains selected file, reload updates body/version without dropping file; download failure visible; delete cancel/confirm persists');
 await d.getByLabel('选择私人附件').setInputFiles(file('伪造照片.png',Buffer.from('not a png')));await d.getByRole('button',{name:'上传附件',exact:true}).click();await d.getByRole('alert').filter({hasText:'图片无法读取'}).waitFor();await d.getByRole('button',{name:'取消选择'}).click();
 await d.getByLabel('选择私人附件').setInputFiles({name:'script.html',mimeType:'text/html',buffer:Buffer.from('<script/>')});await d.getByRole('alert').filter({hasText:'请选择非空的PNG'}).waitFor();
 await d.getByRole('button',{name:'关闭',exact:true}).click();await p.reload();await p.getByRole('button',{name:'查看与编辑 →'}).click();await d.getByRole('button',{name:'下载附件 活动照片.png',exact:true}).waitFor();await d.getByRole('button',{name:'关闭',exact:true}).click();
 checks.push('Invalid file format rejected on server, HTML rejected in picker, refreshed attachment persistence');
 // Real MySQL races: identical create, different uploads sharing a version, account quota across entries, parent deletion.
 let race=await create(c,'并发附件测试');const requestId=randomUUID();let results=await Promise.all([upload(c,race,'相同.png',requestId),upload(c,race,'相同.png',requestId)]);
 assert.deepEqual(results.map(r=>r.status()),[201,201]);state=await get(c,url(race)+'/attachments');assert.equal(state.items.length,1);race=state.entry;
 results=await Promise.all([upload(c,race,'并发一.png'),upload(c,race,'并发二.png')]);assert.deepEqual(results.map(r=>r.status()).sort(),[201,409]);assert.equal((await get(c,url(race))).attachmentCount,2);
 const qa=await create(c,'容量并发甲'),qb=await create(c,'容量并发乙');
 const quotaAttachment=state.items[0].id;
 python(`from app.db import SessionLocal;from app.models import PersonalGrowthAttachment as A,PersonalGrowthEntry as E;from sqlalchemy import select;db=SessionLocal();rows=db.scalars(select(A).join(E,E.id==A.entry_id).where(E.owner_id=='${f.studentUser}',A.deleted==False)).all();other=sum(r.size for r in rows if r.id!='${quotaAttachment}');db.get(A,'${quotaAttachment}').size=50*1024*1024-${photo.length}-other;db.commit()`);
 results=await Promise.all([upload(c,qa,'容量一.png'),upload(c,qb,'容量二.png')]);assert.deepEqual(results.map(r=>r.status()).sort(),[201,422]);
 python(`from app.db import SessionLocal;from app.models import PersonalGrowthAttachment;db=SessionLocal();db.get(PersonalGrowthAttachment,'${quotaAttachment}').size=${photo.length};db.commit()`);
 const doomed=await create(c,'删除上传竞争');results=await Promise.all([upload(c,doomed,'竞争.png'),c.request.delete(url(doomed)+'?expectedVersion=1')]);
 const latest=await c.request.get(url(doomed));if(latest.ok()){const current=await latest.json();assert.equal(results[0].status(),201);assert.equal(results[1].status(),409);assert.equal((await c.request.delete(url(doomed)+'?expectedVersion='+current.version)).status(),200);}else {assert.equal(latest.status(),404);assert([404,409].includes(results[0].status()));}
 const remaining=python(`from app.db import SessionLocal;from app.models import PersonalGrowthAttachment;from sqlalchemy import select;db=SessionLocal();print(sum(len(r.content) for r in db.scalars(select(PersonalGrowthAttachment).where(PersonalGrowthAttachment.entry_id=='${doomed.id}'))))`);assert.equal(remaining,'0');
 checks.push('MySQL concurrent identical request deduplicates, different uploads conflict, cross-record account quota serializes, upload/delete race leaves no live orphan bytes');
 // Long filename and PDF rendering in both desktop modes, two pages.
 e=await get(c,url(e));let response=await upload(c,e,'学生个人社会实践与综合素养成长材料记录照片'.repeat(4)+'.png');assert.equal(response.status(),201,await response.text());e=(await response.json()).entry;
 const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
 response=await c.request.post(url(e)+'/attachments',{multipart:{id:randomUUID(),expectedVersion:String(e.version),file:{name:'活动说明.pdf',mimeType:'application/pdf',buffer:pdf}}});assert.equal(response.status(),201,await response.text());
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
   const context=await teacherContext(browser,f,width,f.account+'_student'),page=await context.newPage();active=page;attach(page);
   for(const route of ['archive','literacy']){
     await page.goto(base+(mode==='live'?'/?mode=live':'/')+'#student/'+route);await page.getByLabel('记录标题查询').fill('志愿活动与实践收获');await page.getByRole('button',{name:'查询',exact:true}).click();await page.getByText('共 1 条 · 第 1 / 1 页',{exact:true}).waitFor();await page.getByRole('button',{name:'查看与编辑 →'}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'下载附件 活动说明.pdf',exact:true}).waitFor();await dialog.locator('.sd-attachments').scrollIntoViewIfNeeded();
     const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,dialog:document.querySelector('[role=dialog]').getBoundingClientRect().toJSON(),attachment:document.querySelector('.sd-attachments').getBoundingClientRect().toJSON(),overlay:!!document.querySelector('vite-error-overlay')}));assert(layout.scroll<=width+1);assert(!layout.overlay);assert(layout.attachment.x>=layout.dialog.x&&layout.attachment.right<=layout.dialog.right+1);assert(layout.dialog.y>=0&&layout.dialog.bottom<= (width===1672?941:900));await capture(page,`${mode}-${width}-${route}`);checks.push({mode,width,route,layout});
   }
   await context.close();
 }
 active=p;await p.reload();await p.getByLabel('记录标题查询').fill('志愿活动与实践收获');await p.getByRole('button',{name:'查询',exact:true}).click();await p.getByText('共 1 条 · 第 1 / 1 页',{exact:true}).waitFor();await p.getByRole('button',{name:'查看与编辑 →'}).click();await d.getByRole('button',{name:'下载附件 活动说明.pdf',exact:true}).waitFor();await confirm(p,d.getByRole('button',{name:'删除记录',exact:true}),true);await p.getByText('没有符合条件的记录',{exact:true}).waitFor();
 assert.equal((await c.request.get(url(e)+'/attachments/'+attachment.id+'/download')).status(),404);
 assert.equal(python(`from app.db import SessionLocal;from app.models import PersonalGrowthAttachment;from sqlalchemy import select;db=SessionLocal();print(sum(len(r.content) for r in db.scalars(select(PersonalGrowthAttachment).where(PersonalGrowthAttachment.entry_id=='${e.id}'))))`),'0');
 checks.push('Deleting parent record removes all bytes and blocks previous download URL');
 assert.deepEqual(errors,[]);writeFileSync(dir+'/checks.json',JSON.stringify({passed:true,browser:'Browser plugin not available; Playwright/Chrome',checks,errors},null,2));console.log('Private growth attachments passed:',checks.length,'checks');
 await teacher.close();await c.close();
} catch(e){if(active&&!active.isClosed())await active.screenshot({path:dir+'/failure.png',timeout:5000}).catch(()=>{});throw e;}
finally {await browser.close();cleanupTeacherFixture(f);}
