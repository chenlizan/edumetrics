import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';
const dir='docs/product-design/evidence/task-batch-review';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
async function get(c,path){const r=await c.request.get(base+'/api/v1'+path);assert.equal(r.status(),200,await r.text());return r.json();}
async function create(c,name){const r=await c.request.post(base+'/api/v1/tasks',{data:{name,note:'记录阅读收获并给出依据',kind:'growth',classId:f.classes[0],dueDate:'2099-11-20'}});assert.equal(r.status(),201,await r.text());const t=await r.json();python(`from app.db import SessionLocal;from app.models import Submission;from sqlalchemy import update;db=SessionLocal();db.execute(update(Submission).where(Submission.task_id=='${t.id}').values(status='待审核',note='我完成了阅读并记录收获。\u005cn本次提交包含个人理解和阅读依据。',version=2));db.commit();db.close()`);return t;}
const submissions=(c,t)=>get(c,`/submissions?taskId=${t.id}&size=50`).then(r=>r.items);
const payload=(t,rows,extra={})=>({action:'审核通过',note:'内容完整，符合任务要求',expectedTaskVersion:t.version,requestId:crypto.randomUUID(),targets:rows.map(r=>({id:r.id,expectedVersion:r.version})),...extra});
const send=(c,t,body)=>c.request.post(base+`/api/v1/tasks/${t.id}/reviews/batch`,{data:body});
try{
 const teacher=await teacherContext(browser,f),other=await teacherContext(browser,f,1366,f.account+'_other'),student=await teacherContext(browser,f,1366,f.account+'_student');
 const task=await create(teacher,'批量审核数据完整性验收');let rows=await submissions(teacher,task);
 assert.equal((await send(other,task,payload(task,rows.slice(0,2)))).status(),404);assert.equal((await send(student,task,payload(task,rows.slice(0,2)))).status(),403);
 const own=rows.find(r=>r.studentId===f.own[0]),another=rows.find(r=>r.id!==own.id),body=payload(task,[own,another],{action:'退回修改',note:'请补充引用依据'});
 const before=await get(student,`/students/${f.own[0]}`);
 const retries=await Promise.all([send(teacher,task,body),send(teacher,task,body)]);assert.deepEqual(retries.map(r=>r.status()),[200,200]);assert.deepEqual(await retries[0].json(),await retries[1].json());
 rows=await submissions(teacher,task);assert.equal(rows.filter(r=>r.status==='已退回').length,2);assert.equal(rows.filter(r=>r.version===3).length,2);assert.equal((await get(student,`/students/${f.own[0]}`)).score,before.score);
 const sp=await student.newPage();await sp.goto(`${base}/?mode=live#student/tasks?taskId=${task.id}`);await sp.getByText('请补充引用依据',{exact:true}).waitFor();await sp.getByLabel('我的完成记录').fill('补充阅读依据后重新提交');await sp.getByRole('button',{name:'提交记录',exact:true}).click();await sp.getByRole('status').filter({hasText:'记录已提交，等待教师审核'}).waitFor();assert.equal((await submissions(student,task))[0].status,'待审核');
 checks.push('同一请求并发幂等、部分退回、学生查看说明并重交、未选记录与成绩不变');
 python(`from app.db import SessionLocal;from app.models import TeacherClass;db=SessionLocal();db.add(TeacherClass(user_id='${f.otherTeacher}',class_id='${f.classes[0]}'));db.commit();db.close()`);
 rows=(await submissions(teacher,task)).filter(r=>r.status==='待审核').slice(0,2);const racers=await Promise.all([send(teacher,task,payload(task,rows)),send(other,task,payload(task,rows,{note:'另一位教师的审核'}))]);assert.deepEqual(racers.map(r=>r.status()).sort(),[200,409]);checks.push('两位授权教师竞争：一次整批成功、另一次409');
 const atomicTask=await create(teacher,'逐条批量竞争验收'),atomicRows=(await submissions(teacher,atomicTask)).slice(0,2);
 const competition=await Promise.all([send(teacher,atomicTask,payload(atomicTask,atomicRows)),other.request.post(base+`/api/v1/tasks/${atomicTask.id}/transition`,{data:{action:'审核通过',note:'逐条审核依据',targetId:atomicRows[0].id,expectedVersion:2}})]);assert.deepEqual(competition.map(r=>r.status()).sort(),[200,409]);
 const atomicAfter=await submissions(teacher,atomicTask);assert.equal(atomicAfter.find(r=>r.id===atomicRows[1].id).status,competition[0].status()===200?'已通过':'待审核');checks.push('逐条与批量共享锁；冲突时整批无部分写入');
 const revised=await create(teacher,'任务修订批量审核冲突验收'),revisedRows=(await submissions(teacher,revised)).slice(0,2);
 const changed=await teacher.request.patch(base+`/api/v1/tasks/${revised.id}`,{data:{name:revised.name,note:'任务要求已调整，需要重新核对',dueDate:revised.dueDate,reason:'调整审核标准',expectedVersion:revised.version,requestId:crypto.randomUUID()}});assert.equal(changed.status(),200);
 assert.equal((await send(teacher,revised,payload(revised,revisedRows))).status(),409);assert.equal((await submissions(teacher,revised)).every(r=>r.status==='待审核'&&r.version===2),true);checks.push('任务要求修改后旧批次拒绝，所有提交保持未审核');
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const context=await teacherContext(browser,f,width),p=await context.newPage(),errors=[];p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(409|503)/.test(m.text()))errors.push(m.text());});
  const name=`批量审核页面验收${mode}${width}`,t=await create(context,name);
  await p.goto(`${base}/${mode==='live'?'?mode=live':''}#teacher/tasks`);await p.getByRole('heading',{name:'任务中心',exact:true}).waitFor();await p.getByLabel('搜索任务名称').fill(name);await p.getByRole('button',{name:'查询',exact:true}).click();await p.locator('tr').filter({hasText:name}).getByRole('button',{name:'查看详情'}).click();
  const current=(await get(context,`/submissions?taskId=${t.id}&page=1&size=8`)).items;
  await p.getByLabel(`选择${current[0].name}`,{exact:true}).check();await p.getByLabel(`选择${current[1].name}`,{exact:true}).check();
  await p.getByRole('dialog').getByRole('button',{name:'下一页',exact:true}).click();await p.getByRole('dialog').getByText('共 12 条 · 第 2 / 2 页',{exact:true}).waitFor();await p.getByText('已选 2/50 份 · 本页 0 份 · 本页外 2 份',{exact:true}).waitFor();
  await p.getByRole('dialog').getByRole('button',{name:'上一页',exact:true}).click();await p.getByLabel(`选择${current[0].name}`,{exact:true}).waitFor();assert.equal(await p.getByLabel(`选择${current[0].name}`,{exact:true}).isChecked(),true);
  p.once('dialog',d=>d.dismiss());await p.keyboard.press('Escape');assert.equal(await p.getByLabel(`选择${current[0].name}`,{exact:true}).isChecked(),true);
  await Promise.all([p.waitForEvent('dialog').then(d=>d.dismiss()),p.evaluate(()=>{location.hash='teacher/intervention';})]);
  await p.getByRole('button',{name:'批量通过',exact:true}).click();await p.getByLabel('统一审核说明').fill('逐条核对后统一通过');assert.equal(await p.getByRole('button',{name:'确认批量通过 2 份'}).isDisabled(),true);await p.getByRole('checkbox',{name:/我已逐条核对/}).check();
  await p.screenshot({path:`${dir}/${mode}-${width}-confirm.png`});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const url='**/api/v1/tasks/'+t.id+'/reviews/batch';await p.route(url,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'暂时无法处理'})}));
  await p.getByRole('button',{name:'确认批量通过 2 份'}).click();await p.getByRole('alert').filter({hasText:'暂时无法处理'}).waitFor();assert.equal(await p.getByLabel('统一审核说明').inputValue(),'逐条核对后统一通过');await p.unroute(url);
  assert.equal((await context.request.post(base+`/api/v1/tasks/${t.id}/transition`,{data:{action:'审核通过',note:'另一处已经审核',targetId:current[0].id,expectedVersion:current[0].version}})).status(),200);
  await p.getByRole('button',{name:'确认批量通过 2 份'}).click();await p.getByRole('button',{name:'刷新并重新选择'}).waitFor();const failed=await submissions(context,t);assert.equal(failed.find(r=>r.id===current[1].id).status,'待审核');
  await p.getByRole('button',{name:'刷新并重新选择'}).click();await p.getByLabel(`选择${current[1].name}`,{exact:true}).check();await p.getByRole('button',{name:'批量通过',exact:true}).click();assert.equal(await p.getByLabel('统一审核说明').inputValue(),'逐条核对后统一通过');await p.getByRole('checkbox',{name:/我已逐条核对/}).check();await p.getByRole('button',{name:'确认批量通过 1 份'}).click();await p.getByRole('status').filter({hasText:'已通过 1 份成长记录'}).waitFor();
  await p.getByLabel('全选本页待审核').check();assert.equal(await p.locator('.to-submissions input:checked').count(),8);
  await p.getByRole('button',{name:'批量退回',exact:true}).click();await p.getByLabel('统一审核说明').fill('请补充依据后重新提交');await p.getByRole('checkbox',{name:/我已逐条核对/}).check();await p.getByRole('button',{name:'确认批量退回 8 份'}).click();await p.getByRole('status').filter({hasText:'已退回 8 份成长记录'}).waitFor();
  const done=await submissions(context,t);assert.equal(done.filter(r=>r.status==='已通过').length,2);assert.equal(done.filter(r=>r.status==='已退回').length,8);assert.equal(done.filter(r=>r.status==='待审核').length,2);
  await p.screenshot({path:`${dir}/${mode}-${width}-result.png`});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const summary=await get(context,`/teacher-operations/tasks?q=${encodeURIComponent(name)}`);assert.equal(summary.summary.review,2);assert.equal(summary.items[0].approved,2);
  await p.getByLabel(`选择${done.find(r=>r.status==='待审核').name}`,{exact:true}).check();await p.getByRole('button',{name:'批量通过',exact:true}).click();await p.getByLabel('统一审核说明').fill('任务关闭后仍需保留的审核草稿');await p.getByRole('checkbox',{name:/我已逐条核对/}).check();
  python(`from app.db import SessionLocal;from app.models import Task;db=SessionLocal();db.get(Task,'${t.id}').status='已关闭';db.commit();db.close()`);
  await p.getByRole('button',{name:'确认批量通过 1 份'}).click();await p.getByRole('button',{name:'刷新并重新选择'}).click();await p.getByRole('heading',{name:'保留的批量审核说明',exact:true}).waitFor();await p.getByText('任务关闭后仍需保留的审核草稿',{exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'批量通过',exact:true}).count(),0);
  p.once('dialog',d=>d.accept());await p.keyboard.press('Escape');assert.deepEqual(errors,[]);
  checks.push(`${mode}/${width}: 部分选择、切页保留选择、全选本页、确认门槛、关闭/离开保护、503重试、409整批回滚与说明保留、通过/退回和统计刷新、关闭任务草稿仍可复制`);await context.close();
 }
 writeFileSync(dir+'/checks.json',JSON.stringify({at:new Date().toISOString(),checks},null,2));console.log('Task batch review QA passed',checks.length,'checks');
}finally{await browser.close();cleanupTeacherFixture(f);}
