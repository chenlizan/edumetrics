import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';
const dir='docs/product-design/evidence/task-review-history';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
async function get(c,path){const r=await c.request.get(base+'/api/v1'+path);assert.equal(r.status(),200,await r.text());return r.json();}
async function create(c,name){const r=await c.request.post(base+'/api/v1/tasks',{data:{name,note:'记录阅读收获与依据',kind:'growth',classId:f.classes[0],dueDate:'2099-11-20'}});assert.equal(r.status(),201,await r.text());const t=await r.json();python(`from app.db import SessionLocal;from app.models import Submission;from sqlalchemy import update;db=SessionLocal();db.execute(update(Submission).where(Submission.task_id=='${t.id}').values(status='待审核',note='审核时的阅读收获与依据。',version=2));db.commit();db.close()`);return t;}
const hist=t=>`/tasks/${t.id}/reviews/batches`;
async function open(p,name,mode='live'){await p.goto(`${base}/${mode==='live'?'?mode=live':''}#teacher/tasks`);await p.getByRole('heading',{name:'任务中心',exact:true}).waitFor();assert.ok(await p.title());assert.match(p.url(),/#teacher\/tasks/);await p.getByLabel('搜索任务名称').fill(name);await p.getByRole('button',{name:'查询',exact:true}).click();await p.locator('tr').filter({hasText:name}).getByRole('button',{name:'查看详情'}).click();await p.getByRole('button',{name:'批量审核记录',exact:true}).click();await p.getByRole('heading',{name:'批量审核记录',exact:true}).waitFor();}
try{
 const teacher=await teacherContext(browser,f),student=await teacherContext(browser,f,1366,f.account+'_student'),other=await teacherContext(browser,f,1366,f.account+'_other');
 const t=await create(teacher,'审核历史快照验收'),rows=(await get(teacher,`/submissions?taskId=${t.id}&size=50`)).items;
 const mine=rows.find(r=>r.studentId===f.own[0]);const selected=[mine,...rows.filter(r=>r.id!==mine.id).slice(0,5)];
 for(let i=0;i<6;i++){
  const body={action:i%2?'审核通过':'退回修改',note:`第${i+1}批统一审核说明`,expectedTaskVersion:t.version,requestId:crypto.randomUUID(),targets:[{id:selected[i].id,expectedVersion:2}]};
  const response=await teacher.request.post(base+`/api/v1/tasks/${t.id}/reviews/batch`,{data:body});assert.equal(response.status(),200,await response.text());
  if(!i){const again=await teacher.request.post(base+`/api/v1/tasks/${t.id}/reviews/batch`,{data:body});assert.deepEqual(await again.json(),await response.json());}
 }
 let listing=await get(teacher,hist(t));assert.equal(listing.total,6);
 const all=[...listing.items,...(await get(teacher,hist(t)+'?page=2')).items];
 const details=await Promise.all(all.map(r=>get(teacher,hist(t)+'/'+r.id)));
 const snapshot=details.find(r=>r.items[0].id===mine.id),legacy=details.find(r=>r.id!==snapshot.id);
 const re=await student.request.post(base+`/api/v1/tasks/${t.id}/transition`,{data:{action:'提交记录',note:'学生后来重新提交的新内容',expectedVersion:3}});assert.equal(re.status(),200,await re.text());assert.deepEqual(await get(teacher,hist(t)+'/'+snapshot.id),snapshot);
 python(`from app.db import SessionLocal;from app.models import TaskReviewBatch;from sqlalchemy import select;from datetime import datetime;db=SessionLocal();row=db.get(TaskReviewBatch,'${legacy.id}');row.result={k:v for k,v in row.result.items() if k!='actorName'};row.result={**row.result,'items':[{k:v for k,v in r.items() if k in ('id','status','version')} for r in row.result['items']]};batches=db.scalars(select(TaskReviewBatch).where(TaskReviewBatch.task_id=='${t.id}')).all();[(setattr(r,'created_at',datetime(2026,10,26))) for r in batches];db.commit();db.close()`);
 const legacyData=await get(teacher,hist(t)+'/'+legacy.id);assert.equal(legacyData.actorSource,'current');assert.equal(legacyData.items[0].submittedNote,null);
 listing=await get(teacher,hist(t));assert.equal(listing.items.find(r=>r.id===legacy.id)?.actorSource||(await get(teacher,hist(t)+'?page=2')).items.find(r=>r.id===legacy.id).actorSource,'current');
 const ordered=[...listing.items,...(await get(teacher,hist(t)+'?page=2')).items];assert.deepEqual(ordered.map(r=>r.id),all.map(r=>r.id).sort().reverse());
 for(const c of [student,other])for(const path of [hist(t),hist(t)+'/'+snapshot.id])assert.equal((await c.request.get(base+'/api/v1'+path)).status(),c===student?403:404);
 checks.push('真实MySQL：新快照、重交后原正文/状态不变、幂等无重复、旧快照降级、同秒分页、学生及未授权教师拒绝');
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const c=await teacherContext(browser,f,width),p=await c.newPage(),errors=[];p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*503/.test(m.text()))errors.push(m.text());});
  await open(p,t.name,mode);await p.getByText('共 6 个批次',{exact:true}).waitFor();assert.equal(await p.locator('.to-history-batch').count(),5);assert.equal(await p.locator('vite-error-overlay').count(),0);
  await p.getByRole('dialog').getByRole('button',{name:'下一页',exact:true}).click();await p.getByText('共 6 条 · 第 2 / 2 页',{exact:true}).waitFor();assert.equal(await p.locator('.to-history-batch').count(),1);
  await p.getByLabel('审核记录操作').selectOption('审核通过');await p.getByText('共 3 个批次',{exact:true}).waitFor();assert.equal(await p.locator('.to-history-batch').count(),3);await p.getByText('共 3 条 · 第 1 / 1 页',{exact:true}).waitFor();
  await p.getByLabel('审核记录操作').selectOption('退回修改');await p.getByText('共 3 个批次',{exact:true}).waitFor();await p.locator('.to-history-batch').first().getByText('批量退回',{exact:true}).waitFor();
  await p.getByLabel('审核记录操作').selectOption('');await p.getByText('共 6 个批次',{exact:true}).waitFor();
  const listingRoute='**/api/v1/tasks/'+t.id+'/reviews/batches?**';await p.route(listingRoute,r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'历史列表暂时不可用'})}));await p.getByRole('button',{name:'刷新记录',exact:true}).click();await p.getByRole('alert').filter({hasText:'历史列表暂时不可用'}).waitFor();assert.equal(await p.locator('.to-history-batch').count(),0);await p.unroute(listingRoute);await p.getByRole('button',{name:'重试',exact:true}).click();await p.getByText('共 6 个批次',{exact:true}).waitFor();
  const detailRoute='**/api/v1/tasks/'+t.id+'/reviews/batches/*';await p.route(detailRoute,r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'历史详情暂时不可用'})}));await p.getByRole('button',{name:'查看记录',exact:true}).first().click();await p.getByRole('alert').filter({hasText:'历史详情暂时不可用'}).waitFor();await p.unroute(detailRoute);await p.getByRole('button',{name:'重试',exact:true}).click();await p.getByRole('heading',{name:'统一审核说明',exact:true}).waitFor();
  await p.getByRole('button',{name:'收起记录',exact:true}).click();
  // Locate a known immutable snapshot across the stable two-page history.
  const index=ordered.findIndex(r=>r.id===snapshot.id),legacyIndex=ordered.findIndex(r=>r.id===legacy.id);
  if(index>=5){await p.getByRole('dialog').getByRole('button',{name:'下一页',exact:true}).click();await p.getByText('共 6 条 · 第 2 / 2 页',{exact:true}).waitFor();}
  await p.getByRole('button',{name:'查看记录',exact:true}).nth(index%5).click();await p.getByRole('heading',{name:'统一审核说明',exact:true}).waitFor();await p.getByText('查看当时提交内容',{exact:true}).click();await p.locator('.to-history-detail').getByText('审核时的阅读收获与依据。',{exact:true}).waitFor();assert.equal(await p.locator('.to-history-detail').getByText('学生后来重新提交的新内容',{exact:true}).count(),0);await p.locator('.to-history-detail').scrollIntoViewIfNeeded();await p.screenshot({path:`${dir}/${mode}-${width}-snapshot.png`});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await p.getByRole('dialog').evaluate(e=>e.scrollWidth>e.clientWidth),false);
  await p.getByRole('button',{name:'收起记录',exact:true}).click();if(Math.floor(index/5)!==Math.floor(legacyIndex/5)){await p.getByRole('dialog').getByRole('button',{name:legacyIndex>=5?'下一页':'上一页',exact:true}).click();await p.getByText(`共 6 条 · 第 ${legacyIndex>=5?2:1} / 2 页`,{exact:true}).waitFor();}
  await p.getByRole('button',{name:'查看记录',exact:true}).nth(legacyIndex%5).click();await p.getByText('此历史批次未保存提交正文快照',{exact:true}).waitFor();await p.getByText('审核人：王老师（当前资料）',{exact:true}).waitFor();await p.locator('.to-history-detail').scrollIntoViewIfNeeded();await p.screenshot({path:`${dir}/${mode}-${width}-legacy.png`});
  await p.getByRole('button',{name:'返回任务详情',exact:true}).click();
  const current=(await get(c,`/submissions?taskId=${t.id}&size=8`)).items;const chosen=current.find(r=>r.status==='待审核');await p.getByLabel(`选择${chosen.name}`,{exact:true}).check();await p.getByRole('dialog').getByRole('button',{name:'下一页',exact:true}).click();await p.getByText('共 12 条 · 第 2 / 2 页',{exact:true}).waitFor();await p.getByRole('button',{name:'批量通过',exact:true}).click();await p.getByLabel('统一审核说明').fill('查看历史后继续的审核说明');await p.getByRole('button',{name:'返回选择',exact:true}).click();await p.getByRole('button',{name:'批量审核记录',exact:true}).click();await p.getByText('共 6 个批次',{exact:true}).waitFor();await p.getByRole('button',{name:'返回任务详情',exact:true}).click();await p.getByText('已选 1/50 份 · 本页 0 份 · 本页外 1 份',{exact:true}).waitFor();await p.getByRole('button',{name:'批量通过',exact:true}).click();assert.equal(await p.getByLabel('统一审核说明').inputValue(),'查看历史后继续的审核说明');
  const empty=await create(c,`无批次任务${mode}${width}`);await p.getByRole('button',{name:'返回选择',exact:true}).click();p.once('dialog',d=>d.accept());await p.keyboard.press('Escape');await p.getByRole('dialog').waitFor({state:'hidden'});await open(p,empty.name,mode);await p.getByText('暂无可查看的批量审核记录',{exact:true}).waitFor();assert.deepEqual(errors,[]);checks.push(`${mode}/${width}: 入口/页面身份、分页筛选、列表及详情503重试、历史快照和旧记录提示、返回保留跨页选择与说明、空态、无横向溢出/运行错误`);await c.close();
 }
 writeFileSync(dir+'/checks.json',JSON.stringify({at:new Date().toISOString(),browser:'Browser plugin not available; project Playwright + Chrome',checks},null,2));console.log('Task review history QA passed',checks.length,'checks');
}finally{await browser.close();cleanupTeacherFixture(f);}
