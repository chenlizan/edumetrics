import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';
// Browser plugin not available. Student home -> academic -> task submission/review -> messages.
const dir='docs/product-design/evidence/student-portal';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
let active;
const api=async(c,path,data)=>{const r=await c.request[data?'post':'get'](base+'/api/v1'+path,data?{data}:{});assert(r.ok(),await r.text());return r.json();};
const capture=async(p,name)=>{await p.evaluate(()=>document.fonts.ready);await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await p.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});};
const attach=p=>{active=p;p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(?:503|409|404)/.test(m.text()))errors.push(m.text());});};
try {
 const teacher=await teacherContext(browser,f),student=await teacherContext(browser,f,1672,f.account+'_student');
 const task=await api(teacher,'/tasks',{name:'专项阅读与反思',note:'阅读一本书，记录具体收获。',kind:'growth',classId:f.classes[0],dueDate:'2025-01-01'});
 for(let i=0;i<10;i++)await api(teacher,'/tasks',{name:`日常成长任务${i}`,note:'记录本周学习行动',kind:'growth',classId:f.classes[0],dueDate:'2027-12-01'});
 python(`from app.db import SessionLocal;from app.models import Assessment,Message;from app.security import new_id;from sqlalchemy import select;from datetime import datetime,timedelta;db=SessionLocal();row=db.scalar(select(Assessment).where(Assessment.student_id=='${f.own[0]}',Assessment.wave_id=='${f.waves[3]}'));row.subjects=[0,None,20,30,40,50];db.add_all([Message(id=new_id(),thread_id='${f.threads[0]}',sender_id='${f.user}',recipient_id='${f.studentUser}',body='老师历史反馈'+str(i),created_at=datetime(2026,10,20)+timedelta(seconds=i)) for i in range(105)]);db.commit()`);
 const p=await student.newPage();attach(p);
 await p.goto(base+'/#student/overview');await p.locator('.sp-welcome').waitFor();
 assert.equal(await p.title(),'学生核心素养发展监测平台');
 assert.equal((await api(student,'/student-portal/overview')).unread,105);
 assert.equal(await p.locator('.sp-welcome').getByText(/学生0-00/).count(),1);
 await p.locator('.sidebar').getByRole('link',{name:'学业表现',exact:true}).click();await p.getByLabel('测评波次').waitFor();
 const subjectTable=p.locator('.sp-table').filter({has:p.getByRole('columnheader',{name:'学科',exact:true})});
 await subjectTable.getByRole('cell',{name:'数学',exact:true}).waitFor();
 assert.deepEqual(await subjectTable.locator('tbody tr').nth(1).locator('td').allTextContents(),['数学','—','0']);
 assert.equal(await subjectTable.locator('tbody tr').nth(0).locator('td').nth(1).innerText(),'0');
 await p.getByLabel('测评波次').selectOption(f.waves[0]);assert.equal(await subjectTable.locator('tbody tr').nth(0).locator('td').nth(2).innerText(),'—');
 checks.push('Academic real history, wave switching, zero vs missing, first-wave comparison');
 await p.locator('.sidebar').getByRole('link',{name:'成长任务',exact:true}).click();await p.getByText('共 11 条 · 第 1 / 2 页').waitFor();
 await p.getByRole('button',{name:'下一页',exact:true}).click();await p.getByText('共 11 条 · 第 2 / 2 页').waitFor();
 await p.getByLabel('任务名称',{exact:true}).fill('专项阅读');await p.getByRole('button',{name:'查询',exact:true}).click();await p.getByText('共 1 条 · 第 1 / 1 页').waitFor();
 await p.getByRole('button',{name:'查看并处理',exact:true}).click();const dialog=p.getByRole('dialog');await dialog.getByLabel('我的完成记录').waitFor();
 assert.equal(await dialog.getByRole('button',{name:'提交记录',exact:true}).isDisabled(),true);
 await dialog.getByLabel('我的完成记录').fill('阅读后的第一稿，保留此草稿。');
 await api(student,`/tasks/${task.id}/transition`,{action:'开始任务',note:'另一窗口开始任务',expectedVersion:1});
 await dialog.getByRole('button',{name:'提交记录',exact:true}).click();await dialog.getByRole('alert').filter({hasText:'状态已变化'}).waitFor();
 await dialog.getByLabel('我的完成记录').waitFor();assert.equal(await dialog.getByLabel('我的完成记录').inputValue(),'阅读后的第一稿，保留此草稿。');await capture(p,'task-conflict');
 await dialog.getByRole('button',{name:'提交记录',exact:true}).click();await dialog.getByRole('status').filter({hasText:'记录已提交'}).waitFor();
 let detail=await api(student,'/student-portal/tasks/'+task.id);
 await api(teacher,`/tasks/${task.id}/transition`,{action:'退回修改',note:'请补充一个具体的阅读例子。',expectedVersion:detail.submission.version,targetId:detail.submission.id});
 await dialog.getByRole('button',{name:'关闭',exact:true}).last().click();await p.getByRole('button',{name:'刷新',exact:true}).click();await p.getByRole('button',{name:'查看并处理',exact:true}).click();
 await dialog.getByText('请补充一个具体的阅读例子。',{exact:true}).waitFor();await capture(p,'task-returned');
 await p.setViewportSize({width:1366,height:900});await capture(p,'task-returned-1366');
 const modalBox=await dialog.boundingBox(),editorBox=await dialog.getByLabel('我的完成记录').boundingBox();
 assert(editorBox.x>=modalBox.x+20&&editorBox.x+editorBox.width<=modalBox.x+modalBox.width-20);
 await p.setViewportSize({width:1672,height:941});
 await dialog.getByLabel('我的完成记录').fill('补充了阅读例子和下一步行动。');await dialog.getByRole('button',{name:'提交记录',exact:true}).click();await dialog.getByRole('status').filter({hasText:'记录已提交'}).waitFor();
 detail=await api(student,'/student-portal/tasks/'+task.id);
 await api(teacher,`/tasks/${task.id}/transition`,{action:'审核通过',note:'记录完整，继续保持。',expectedVersion:detail.submission.version,targetId:detail.submission.id});
 await dialog.getByRole('button',{name:'关闭',exact:true}).last().click();await p.getByRole('button',{name:'刷新',exact:true}).click();await p.getByRole('button',{name:'查看记录',exact:true}).click();
 await dialog.getByText('记录完整，继续保持。',{exact:true}).waitFor();assert.equal(await dialog.getByLabel('我的完成记录').isDisabled(),true);await capture(p,'task-approved');await dialog.getByRole('button',{name:'关闭',exact:true}).last().click();
 assert.equal((await api(student,'/student-portal/overview')).history.at(-1).score,0);
 checks.push('Task pagination/search, empty submission prevention, real version conflict retains draft, return/re-submit/approve, scores unchanged');
 await p.locator('.sidebar').getByRole('link',{name:'互动反馈',exact:true}).click();await p.locator('.sp-messages').getByText('老师历史反馈104',{exact:true}).waitFor();
 await p.getByText('共 112 条 · 第 2 / 2 页').waitFor();await p.getByRole('button',{name:'上一页',exact:true}).click();await p.locator('.sp-messages').getByText('老师历史反馈0',{exact:true}).waitFor();
 const message='<script>window.studentLeak=1</script> 老师，我已经提交阅读任务。';
 await p.getByLabel('发送给老师',{exact:true}).fill(message);
 await Promise.all([p.waitForEvent('dialog').then(d=>d.dismiss()),p.locator('.sidebar').getByRole('link',{name:'成长任务',exact:true}).click()]);
 await p.waitForURL('**/#student/feedback');assert.equal(await p.getByLabel('发送给老师',{exact:true}).inputValue(),message);
 await Promise.all([p.waitForEvent('dialog').then(d=>d.dismiss()),p.evaluate(()=>history.back())]);
 await p.waitForURL('**/#student/feedback');assert.equal(await p.getByLabel('发送给老师',{exact:true}).inputValue(),message);
 checks.push('Unsaved message draft survives cancelled sidebar navigation and browser Back');
 await p.getByRole('button',{name:'发送消息',exact:true}).click();await p.locator('.sp-messages').getByText(message,{exact:true}).waitFor();
 assert.equal(await p.evaluate(()=>window.studentLeak),undefined);
 await api(teacher,`/threads/${f.threads[0]}/read`,{});
 await api(teacher,`/threads/${f.threads[0]}/messages`,{text:'老师已收到，期待你的下一次分享。'});
 await p.getByRole('button',{name:'刷新记录',exact:true}).click();await p.locator('.sp-messages').getByText('老师已收到，期待你的下一次分享。',{exact:true}).waitFor();
 const messageURL='**/api/v1/threads/'+f.threads[0]+'/messages';
 await p.route(messageURL,route=>route.request().method()==='POST'?route.fulfill({status:503,json:{detail:'模拟消息服务暂不可用'}}):route.continue());
 await p.getByLabel('发送给老师',{exact:true}).fill('失败时保留的消息草稿');await p.getByRole('button',{name:'发送消息',exact:true}).click();await p.getByRole('alert').filter({hasText:'模拟消息服务暂不可用'}).waitFor();
 assert.equal(await p.getByLabel('发送给老师',{exact:true}).inputValue(),'失败时保留的消息草稿');await capture(p,'message-retry');await p.unroute(messageURL);await p.getByRole('button',{name:'发送消息',exact:true}).click();await p.locator('.sp-messages').getByText('失败时保留的消息草稿',{exact:true}).waitFor();
 checks.push('Message pagination/latest page, student send/teacher reply/read, literal HTML, 503 preserves draft and manual retry');
 await p.route('**/api/v1/student-portal/overview',route=>route.fulfill({status:503,json:{detail:'模拟个人数据加载失败'}}));
 await p.locator('.sidebar').getByRole('link',{name:'我的首页',exact:true}).click();await p.getByRole('alert').filter({hasText:'模拟个人数据加载失败'}).waitFor();assert.equal(await p.locator('.sp-welcome').count(),0);await p.unroute('**/api/v1/student-portal/overview');await p.getByRole('button',{name:'重试',exact:true}).click();await p.locator('.sp-welcome').waitFor();checks.push('Overview failure shows retry, no mock data fallback');
 await student.close();
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
   const c=await teacherContext(browser,f,width,f.account+'_student'),page=await c.newPage();attach(page);
   for(const id of ['overview','academic','tasks','feedback','archive','literacy']){
     await page.goto(base+(mode==='live'?'/?mode=live':'/')+'#student/'+id);await page.locator('.student-portal h1').waitFor();
     await page.waitForFunction(()=>document.querySelectorAll('.student-portal .settings-empty').length===0);
     if(id==='feedback')await page.locator('.sp-messages').getByText('失败时保留的消息草稿',{exact:true}).waitFor();
     if(id==='academic')await page.getByLabel('测评波次').waitFor();
     if(id==='tasks')await page.getByText('共 11 条 · 第 1 / 2 页').waitFor();
     if(id==='overview')await page.locator('.sp-welcome').waitFor();
     assert.equal(await page.locator('vite-error-overlay').count(),0);
     const layout=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,main:document.querySelector('main').getBoundingClientRect().toJSON(),sidebar:document.querySelector('.sidebar').getBoundingClientRect().toJSON()}));
     assert(layout.document<=width+1,JSON.stringify(layout));
     assert.doesNotMatch(await page.locator('main').innerText(),/演示样本|本地演示|教师评语|成长跟进/);
     if(['archive','literacy'].includes(id))await page.getByText('个人自主记录 · 仅本人可见',{exact:true}).waitFor();
     await capture(page,`${mode}-${width}-${id}`);checks.push({mode,width,page:id,layout});
   }
   await c.close();
 }
 // Different indicator versions must never be compared as one series.
 const dynamic=JSON.parse(python(`
import json
from datetime import datetime
from app.db import SessionLocal
from app.models import IndicatorVersion,DynamicAssessment,Wave
from app.security import new_id
with SessionLocal() as db:
 versions=[new_id(),new_id()];waves=[]
 for i,vid in enumerate(versions):db.add(IndicatorVersion(id=vid,region_id='${f.region}',code=vid,name='学生专项版本'+str(i),revision=1,snapshot={},actor_id='${f.user}'))
 db.flush()
 for i,score in enumerate([40,60,90]):
  wid=new_id();waves.append(wid);vid=versions[0 if i<2 else 1]
  db.add(Wave(id=wid,region_id='${f.region}',code=wid,name='指标口径专项'+str(i),starts_at=datetime(2028,i+1,1),assessment_mode='indicators',indicator_version_id=vid));db.flush()
  db.add(DynamicAssessment(wave_id=wid,student_id='${f.own[0]}',indicator_version_id=vid,raw={},calculated={'score':score},valid=True))
 db.commit();print(json.dumps(waves))
 `));
 const mixed=await teacherContext(browser,f,1366,f.account+'_student'),mp=await mixed.newPage();attach(mp);await mp.goto(base+'/#student/academic');await mp.getByLabel('测评波次').waitFor();
 const delta=mp.locator('.metric').filter({hasText:'较上次同口径变化'}).locator('.metric-value');
 assert.equal((await delta.innerText()).trim(),'—');await mp.getByText('本次使用指标版本测评，请查看对应指标结果。',{exact:true}).waitFor();
 await mp.getByLabel('测评波次').selectOption(dynamic[1]);assert.equal((await delta.innerText()).trim(),'+20');
 await capture(mp,'same-version-comparison');
 await mp.getByLabel('测评波次').selectOption(f.waves[3]);assert.equal((await delta.innerText()).trim(),'0');
 checks.push('Real mixed indicator versions: new version has no delta; same-version delta +20; fixed results remain separate');
 python(`from app.db import SessionLocal;from app.models import Assessment,DynamicAssessment,Submission;from sqlalchemy import delete;db=SessionLocal();db.execute(delete(Assessment).where(Assessment.student_id=='${f.own[0]}'));db.execute(delete(DynamicAssessment).where(DynamicAssessment.student_id=='${f.own[0]}'));db.execute(delete(Submission).where(Submission.student_id=='${f.own[0]}'));db.commit()`);
 await mp.reload();await mp.getByText('暂无个人测评历史',{exact:true}).waitFor();await capture(mp,'academic-empty');
 await mp.locator('.sidebar').getByRole('link',{name:'成长任务',exact:true}).click();await mp.getByText('暂无符合条件的成长任务',{exact:true}).waitFor();await capture(mp,'tasks-empty');
 await mp.locator('.sidebar').getByRole('link',{name:'我的首页',exact:true}).click();await mp.getByText('当前没有待处理任务',{exact:true}).waitFor();await capture(mp,'home-empty');await mixed.close();
 checks.push('Empty assessments and growth tasks show explicit empty states');
 // Existing contact is not readable after teacher disablement.
 python(`from app.db import SessionLocal;from app.models import User;db=SessionLocal();db.get(User,'${f.user}').active=False;db.commit()`);
 const disabled=await teacherContext(browser,f,1366,f.account+'_student'),d=await disabled.newPage();attach(d);await d.goto(base+'/#student/feedback');await d.getByText('负责教师已变化或账号已停用',{exact:true}).waitFor();assert.equal(await d.locator('.sp-messages').count(),0);await capture(d,'teacher-disabled');
 python(`from app.db import SessionLocal;from app.models import User,Message,Thread;from sqlalchemy import delete;db=SessionLocal();db.get(User,'${f.user}').active=True;db.execute(delete(Message).where(Message.thread_id=='${f.threads[0]}'));db.execute(delete(Thread).where(Thread.id=='${f.threads[0]}'));db.commit()`);
 await d.getByRole('button',{name:'刷新联系人',exact:true}).click();await d.getByText('尚未建立沟通会话',{exact:true}).waitFor();await d.getByRole('button',{name:'发起沟通',exact:true}).click();await d.getByText('暂无消息，向老师说说你的想法吧',{exact:true}).waitFor();
 await d.getByLabel('发送给老师',{exact:true}).fill('老师您好，这是新会话的第一条消息。');await d.getByRole('button',{name:'发送消息',exact:true}).click();await d.locator('.sp-messages').getByText('老师您好，这是新会话的第一条消息。',{exact:true}).waitFor();await capture(d,'new-conversation');await disabled.close();
 checks.push('No prior thread: create conversation with unique current teacher and send first message');
 checks.push('Disabled teacher prevents reading old contact; archive/literacy use real private record pages in both modes');
 assert.deepEqual(errors,[]);writeFileSync(dir+'/checks.json',JSON.stringify({passed:true,browser:'Browser plugin not available; Playwright / Chrome',checks,errors},null,2));
 await teacher.close();console.log('Student portal passed: four real pages, task review loop, messages, errors, privacy, dual-mode dual-desktop.');
} catch(e) {if(active&&!active.isClosed())await active.screenshot({path:dir+'/failure.png',timeout:5000}).catch(()=>{});throw e;}
finally {await browser.close();cleanupTeacherFixture(f);}
