import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';

const dir='docs/product-design/evidence/task-editing';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const body=(task,extra={})=>({name:task.name+'修订',note:'调整阅读要求\n请保留原有记录',dueDate:'2099-12-01',reason:'补充说明（内部）',expectedVersion:task.version,requestId:crypto.randomUUID(),...extra});
async function create(context,name,kind='growth'){
 const response=await context.request.post(base+'/api/v1/tasks',{data:{name,note:'请阅读并记录收获',kind,classId:f.classes[0],dueDate:'2099-11-20'}});assert.equal(response.status(),201,await response.text());return response.json();
}
async function patch(context,task,data=body(task)) {return context.request.patch(base+`/api/v1/tasks/${task.id}`,{data});}
async function get(context,path){const r=await context.request.get(base+'/api/v1'+path);assert.equal(r.status(),200,await r.text());return r.json();}
try{
 const teacher=await teacherContext(browser,f),student=await teacherContext(browser,f,1366,f.account+'_student'),other=await teacherContext(browser,f,1366,f.account+'_other');
 let task=await create(teacher,'编辑保留记录验收');const url=`/tasks/${task.id}`;
 const sub=(await get(student,`/submissions?taskId=${task.id}`)).items[0];
 assert.equal((await student.request.post(base+'/api/v1'+url+'/transition',{data:{action:'提交记录',note:'已完成阅读，原提交不可改写',expectedVersion:sub.version}})).status(),200);
 assert.equal((await teacher.request.post(base+'/api/v1'+url+'/transition',{data:{action:'审核通过',note:'原审核依据',targetId:sub.id,expectedVersion:sub.version+1}})).status(),200);
 const submissions=await get(teacher,`/submissions?taskId=${task.id}`),studentBefore=await get(student,`/students/${f.own[0]}`);
 const racers=await Promise.all([patch(teacher,task),patch(teacher,task,body(task,{note:'另一编辑者内容'}))]);assert.deepEqual(racers.map(r=>r.status()).sort(),[200,409]);
 task=await get(teacher,url);assert.equal(task.version,2);assert.equal((await get(teacher,url+'/editing')).total,1);
 checks.push('MySQL并发两个旧版本编辑：一次成功、一次409，仅一个历史事件');
 const retryBody=body(task);const retries=await Promise.all([patch(teacher,task,retryBody),patch(teacher,task,retryBody)]);assert.deepEqual(retries.map(r=>r.status()),[200,200]);assert.equal((await get(teacher,url)).version,3);assert.equal((await get(teacher,url+'/editing')).total,2);
 checks.push('MySQL相同请求并发重试幂等：仅递增一个版本');
 assert.deepEqual(await get(teacher,`/submissions?taskId=${task.id}`),submissions);assert.equal((await get(student,`/students/${f.own[0]}`)).score,studentBefore.score);
 assert.equal((await student.request.get(base+'/api/v1'+url+'/editing')).status(),403);assert.equal((await patch(student,task)).status(),403);assert.equal((await patch(other,task)).status(),404);
 checks.push('提交、审核、成绩不变；学生拒绝内部历史，跨教师修改拒绝');
 const studentPage=await student.newPage();await studentPage.goto(`${base}/?mode=live#student/tasks?taskId=${task.id}`);await studentPage.getByRole('dialog').waitFor();await studentPage.getByText('调整阅读要求\n请保留原有记录',{exact:true}).waitFor();assert.equal(await studentPage.getByText('补充说明（内部）',{exact:true}).count(),0);await studentPage.screenshot({path:dir+'/student-current.png'});checks.push('学生真实页面显示最新要求且不公开修改原因');
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const context=await teacherContext(browser,f,width),p=await context.newPage(),errors=[];p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(409|503)/.test(m.text()))errors.push(m.text());});
  const name=`任务编辑验收${mode}${width}`,row=await create(context,name,'work');
  await p.goto(`${base}/${mode==='live'?'?mode=live':''}#teacher/tasks`);await p.getByRole('heading',{name:'任务中心',exact:true}).waitFor();await p.getByLabel('搜索任务名称').fill(name);await p.getByRole('button',{name:'查询',exact:true}).click();await p.locator('tr').filter({hasText:name}).getByRole('button',{name:'查看详情'}).click();await p.getByRole('button',{name:'编辑任务',exact:true}).click();await p.getByLabel('编辑任务名称').waitFor();
  await p.getByLabel('编辑任务名称').fill(name+'修订');await p.getByLabel('编辑任务要求').fill('本轮新的任务要求\n已有提交与审核记录保持完整');await p.getByLabel('编辑截止日期').fill('2099-12-05');await p.getByLabel('修改原因').fill('调整安排并补充要求');
  p.once('dialog',d=>d.dismiss());await p.getByRole('button',{name:'取消编辑'}).click();assert.equal(await p.getByLabel('编辑任务名称').inputValue(),name+'修订');
  await Promise.all([p.waitForEvent('dialog').then(d=>d.dismiss()),p.evaluate(()=>{location.hash='teacher/intervention';})]);assert.equal(await p.getByLabel('编辑任务名称').inputValue(),name+'修订');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.screenshot({path:`${dir}/${mode}-${width}-editor.png`});
  const concurrent=await patch(context,row,body(row,{name:name+'他人更新'}));assert.equal(concurrent.status(),200);
  await p.getByRole('button',{name:'保存修改',exact:true}).click();await p.getByRole('button',{name:'核对最新任务'}).waitFor();assert.equal(await p.getByLabel('编辑任务名称').inputValue(),name+'修订');await p.getByRole('button',{name:'核对最新任务'}).click();await p.getByRole('button',{name:'已核对，保留草稿并采用此版本'}).click();
  const patchPath='**/api/v1/tasks/'+row.id;
  await p.route(patchPath,async route=>{if(route.request().method()==='PATCH')await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'验收暂时不可用'})});else await route.continue();});
  await p.getByRole('button',{name:'保存修改',exact:true}).click();await p.getByRole('alert').filter({hasText:'验收暂时不可用'}).waitFor();assert.equal(await p.getByLabel('修改原因').inputValue(),'调整安排并补充要求');await p.unroute(patchPath);
  await p.getByRole('button',{name:'保存修改',exact:true}).click();await p.getByRole('button',{name:'修改记录',exact:true}).waitFor();await p.getByRole('button',{name:'修改记录',exact:true}).click();await p.getByLabel('修改记录').getByText('修改原因：调整安排并补充要求',{exact:true}).waitFor();
  const history=await get(context,`/tasks/${row.id}/editing`);assert.equal(history.total,2);assert.equal(history.task.version,3);assert.equal(history.task.dueDate,'2099-12-05');assert.equal(history.items[0].before.name,name+'他人更新');
  await p.screenshot({path:`${dir}/${mode}-${width}-history.png`});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await p.keyboard.press('Escape');await p.locator('tr').filter({hasText:name+'修订'}).getByText('2099-12-05',{exact:true}).waitFor();
  const listing=await get(context,`/teacher-operations/tasks?q=${encodeURIComponent(name)}`);assert.equal(listing.total,1);assert.equal(listing.items[0].name,name+'修订');
  assert.deepEqual(errors,[]);checks.push(`${mode}/${width}: 编辑、取消保护、409核对草稿、503重试、历史前后对比及列表同步，无页面错误／横向溢出`);await context.close();
 }
 writeFileSync(dir+'/checks.json',JSON.stringify({at:new Date().toISOString(),checks},null,2));console.log('Task editing QA passed',checks.length,'checks');
}finally{await browser.close();cleanupTeacherFixture(f);}
