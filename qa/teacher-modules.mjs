import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';
// Browser plugin not available. Isolated Playwright contexts reuse port 5173.
const f=createTeacherFixture(),checks=[];
const modules={students:'teacher-student-archives',analysis:'teacher-analysis',intervention:'teacher-intervention',communication:'teacher-communication',tasks:'teacher-tasks'};
for(const dir of Object.values(modules))mkdirSync(`docs/product-design/evidence/${dir}`,{recursive:true});
let activePage;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const capture=async(p,key,name)=>{await p.evaluate(async()=>{window.scrollTo(0,0);await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});await p.screenshot({path:`docs/product-design/evidence/${modules[key]}/${name}.png`,animations:'disabled'});};
try{
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const context=await teacherContext(browser,f,width),p=await context.newPage(),errors=[];
  activePage=p;p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(?:409|503|404)/.test(m.text()))errors.push(m.text());});
  for(const key of Object.keys(modules)){
   console.log('Checking',mode,width,key);
   const url=`${base}/${mode==='live'?'?mode=live':''}#teacher/${key}`;await p.goto(url);
   if(key==='students'){
    await p.locator('.archive-profile').waitFor();assert.match(await p.locator('h1').innerText(),/学生成长档案/);
    assert.equal(await p.getByLabel('学校',{exact:true}).count(),0);assert.equal(await p.locator('.archive-roster tbody tr').count(),15);
    assert.match(await p.locator('.archive-profile-score').innerText(),/0/);
    await p.getByRole('button',{name:'下一页',exact:true}).click();await p.getByRole('radio',{name:'查看学生1-03档案',exact:true}).waitFor();
    await p.getByRole('button',{name:'上一页',exact:true}).click();await p.getByRole('radio',{name:'查看学生0-00档案',exact:true}).waitFor();
    await p.getByRole('button',{name:/查看完整档案/}).click();await p.getByRole('dialog').waitFor();assert.equal(await p.locator('.archive-history tbody tr').count(),4);await p.keyboard.press('Escape');
    await p.getByLabel('搜索姓名或学号',{exact:true}).fill('S0-09');await p.getByRole('button',{name:'查询',exact:true}).click();await p.getByRole('radio',{name:'查看学生0-09档案',exact:true}).waitFor();await p.getByRole('button',{name:'建立干预档案'}).waitFor();
    await p.getByRole('button',{name:'重置',exact:true}).click();await p.getByRole('radio',{name:'查看学生0-00档案',exact:true}).waitFor();await p.locator('.archive-profile').waitFor();
   }else if(key==='analysis'){
    await p.locator('.ae-school-table tbody tr').first().waitFor();assert.equal(await p.locator('.ae-school-table tbody tr').count(),4);
    await p.getByRole('button',{name:'查看报告',exact:true}).first().click();await p.getByRole('dialog').waitFor();await p.keyboard.press('Escape');
    await p.getByRole('tab',{name:'群体差异分析',exact:true}).click();await p.getByText('群体差异分析明细',{exact:true}).waitFor();
    await p.getByRole('tab',{name:'学生分析',exact:true}).click();await p.locator('.teacher-analysis-students tbody tr').first().waitFor();assert.equal(await p.locator('.teacher-analysis-students tbody tr').count(),10);await capture(p,key,`${mode}-${width}-students`);
    if(mode==='prototype'&&width===1672){
     await p.getByLabel('波次',{exact:true}).selectOption(f.waves[1]);await p.getByRole('button',{name:'查询',exact:true}).click();await p.getByRole('tab',{name:'学生分析',exact:true}).click();
     await p.locator('.teacher-analysis-students tbody tr').first().waitFor();const link=p.getByRole('link',{name:'查看成长档案',exact:true}).first();const params=new URLSearchParams((await link.getAttribute('href')).split('?')[1]);
     await link.click();await p.locator('.archive-profile').waitFor();assert.equal(await p.getByLabel('波次',{exact:true}).inputValue(),f.waves[1]);assert.equal(await p.getByLabel('搜索姓名或学号',{exact:true}).inputValue(),params.get('q'));assert.equal(await p.locator('.archive-roster tbody tr').count(),1);await capture(p,'students','analysis-wave-link');
     await p.goto(url);await p.locator('.ae-school-table tbody tr').first().waitFor();
    }
    await p.getByRole('tab',{name:'教师分析报告',exact:true}).click();
    if(mode==='prototype'&&width===1672){await p.getByRole('button',{name:'一键生成报告'}).click();await p.getByRole('button',{name:'下载报告 HTML'}).waitFor();const [d]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'下载报告 HTML'}).click()]);await d.saveAs(`docs/product-design/evidence/${modules[key]}/report.html`);await p.keyboard.press('Escape');}
   }else if(key==='intervention'){
    await p.locator('.if-roster tbody tr').first().waitFor();await p.locator('.if-object').waitFor();assert.equal(await p.getByRole('button',{name:'复核通过',exact:true}).count(),0);
    await p.getByRole('button',{name:'记录行动',exact:true}).click();await p.getByLabel('处理说明',{exact:true}).fill('页面验收：记录真实学习支持行动');
    if(mode==='prototype'&&width===1672){
     const current=await(await context.request.get(base+'/api/v1/teacher-intervention/cases/'+f.cases[0])).json();
     assert.equal((await context.request.post(base+'/api/v1/cases/'+f.cases[0]+'/transition',{data:{action:'记录行动',note:'另一会话同时补充行动依据',expectedVersion:current.case.version}})).status(),200);
     await p.getByRole('button',{name:'确认记录行动'}).click();await p.getByRole('alert').filter({hasText:'状态已变化'}).waitFor();
     assert.equal(await p.getByRole('button',{name:'确认记录行动'}).isDisabled(),true);
     await p.getByRole('button',{name:'刷新最新状态',exact:true}).click();await p.getByRole('status').filter({hasText:'已刷新最新状态'}).waitFor();
     assert.equal(await p.getByLabel('处理说明',{exact:true}).inputValue(),'页面验收：记录真实学习支持行动');await capture(p,key,'conflict-draft-preserved');
    }
    await p.getByRole('button',{name:'确认记录行动'}).click();await p.getByRole('dialog').waitFor({state:'hidden'});await p.locator('.if-object').waitFor();
   }else if(key==='communication'){
    await p.locator('.to-thread-list>button').first().waitFor();await p.locator('.to-thread-list>button').first().click();await p.locator('.to-messages article').first().waitFor();
    await p.getByLabel('沟通内容',{exact:true}).fill(`页面验收 ${mode} ${width}：已收到本周学习反馈。`);
    await p.route('**/api/v1/threads/*/messages',async r=>{if(r.request().method()==='POST')await r.fulfill({status:503,json:{detail:'测试发送失败'}});else await r.continue();});
    await p.getByRole('button',{name:'发送消息',exact:true}).click();await p.getByRole('alert').filter({hasText:'测试发送失败'}).waitFor();assert.match(await p.getByLabel('沟通内容',{exact:true}).inputValue(),/已收到/);await p.unroute('**/api/v1/threads/*/messages');
    await p.getByRole('button',{name:'发送消息',exact:true}).click();await p.waitForFunction(()=>document.querySelector('.to-composer textarea')?.value==='');await p.locator('.to-messages article.mine').last().waitFor();
    await p.getByRole('button',{name:'发起师生沟通',exact:true}).click();await p.locator('.to-pick-list>button').first().waitFor();assert.equal(await p.locator('.to-pick-list>button').count(),15);await p.getByRole('dialog').getByRole('button',{name:'下一页',exact:true}).click();await p.getByRole('dialog').getByText('学生1-03',{exact:true}).waitFor();await p.keyboard.press('Escape');
   }else if(key==='tasks'){
    await p.locator('.to-table-scroll tbody tr').first().waitFor();assert.match(await p.locator('h1').innerText(),/任务中心/);
    await p.getByRole('tab',{name:'状态看板',exact:true}).click();await p.locator('.to-kanban').waitFor();await p.getByRole('tab',{name:'任务列表',exact:true}).click();
    await p.getByRole('button',{name:'查看详情',exact:true}).first().click();await p.getByRole('dialog').getByText('任务要求',{exact:true}).waitFor();await p.keyboard.press('Escape');
    const [d]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'导出任务',exact:true}).click()]);await d.saveAs(`docs/product-design/evidence/${modules[key]}/${mode}-${width}.csv`);
   }
   if(key==='students'){
    await capture(p,key,`${mode}-${width}`);
    await p.screenshot({path:`docs/product-design/evidence/${modules[key]}/${mode}-${width}-full.png`,fullPage:true,animations:'disabled'});
    const bounds=await p.evaluate(()=>['.archive-radar svg','.archive-trends .chart svg','.archive-subjects table'].map(selector=>{const element=document.querySelector(selector),panel=element.closest('.panel'),r=element.getBoundingClientRect(),b=panel.getBoundingClientRect();return {selector,inside:r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1,bottom:r.bottom,panelBottom:b.bottom};}));
    assert(bounds.every(b=>b.inside),JSON.stringify(bounds));
   }
   assert.equal(await p.title(),'学生核心素养发展监测平台');const dims=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,overlay:!!document.querySelector('vite-error-overlay')}));assert(dims.scroll<=width,JSON.stringify({key,dims}));assert.equal(dims.broken,0);assert(!dims.overlay);await capture(p,key,`${mode}-${width}`);checks.push({key,mode,width,dims,passed:true});
  }
  assert.deepEqual(errors,[]);await context.close();
 }
 // Persisted write lifecycles with real student submissions and shared school review.
 const context=await teacherContext(browser,f),student=await teacherContext(browser,f,1672,f.account+'_student'),p=await context.newPage();activePage=p;p.setDefaultTimeout(15000);
 await p.goto(base+'/#teacher/tasks');await p.getByRole('button',{name:'发布任务',exact:true}).click();await p.getByLabel('任务名称',{exact:true}).fill('真实成长记录验收');await p.getByLabel('发布类型',{exact:true}).selectOption('growth');await p.getByLabel('目标班级',{exact:true}).selectOption(f.classes[0]);await p.getByLabel('截止日期',{exact:true}).fill('2030-12-31');await p.getByLabel('任务要求',{exact:true}).fill('提交一段真实学习感想。');await p.getByRole('button',{name:'确认发布'}).click();await p.getByRole('dialog').waitFor({state:'hidden'});
 await p.getByLabel('搜索任务名称',{exact:true}).fill('真实成长记录验收');await p.getByRole('button',{name:'查询',exact:true}).click();await p.getByRole('button',{name:'查看详情',exact:true}).click();await p.locator('.to-submissions article').first().waitFor();
 const submissionResponse=()=>p.waitForResponse(r=>r.url().includes('/api/v1/submissions?')&&r.request().method()==='GET'&&r.status()===200);
 const findStudentSubmission=async()=>{
  const dialog=p.getByRole('dialog'),previous=dialog.getByRole('button',{name:'上一页',exact:true}),next=dialog.getByRole('button',{name:'下一页',exact:true});
  while(await previous.isEnabled())await Promise.all([submissionResponse(),previous.click()]);
  for(let i=0;i<5;i++){
   const article=p.locator('.to-submissions article').filter({hasText:'学生0-00'});
   if(await article.count())return article;
   assert(await next.isEnabled(),'Student submission absent from all visible pages');
   await Promise.all([submissionResponse(),next.click()]);
  }
  throw Error('Student submission pagination did not terminate');
 };
 const tasks=await(await context.request.get(base+'/api/v1/teacher-operations/tasks?q='+encodeURIComponent('真实成长记录验收'))).json(),task=tasks.items[0];
 assert.equal((await student.request.post(base+`/api/v1/tasks/${task.id}/transition`,{data:{action:'提交记录',note:'学生真实提交内容',expectedVersion:1}})).status(),200);
 await Promise.all([submissionResponse(),p.getByRole('button',{name:'刷新详情',exact:true}).click()]);await (await findStudentSubmission()).getByRole('button',{name:'退回修改',exact:true}).click();await p.getByLabel('处理说明',{exact:true}).fill('请补充阅读例子');await Promise.all([submissionResponse(),p.getByRole('button',{name:'确认退回修改'}).click()]);await (await findStudentSubmission()).getByText('已退回',{exact:true}).waitFor();
 assert.equal((await student.request.post(base+`/api/v1/tasks/${task.id}/transition`,{data:{action:'提交记录',note:'学生补充例子后重新提交',expectedVersion:3}})).status(),200);
 await Promise.all([submissionResponse(),p.getByRole('button',{name:'刷新详情',exact:true}).click()]);await (await findStudentSubmission()).getByRole('button',{name:'审核通过',exact:true}).click();await p.getByLabel('处理说明',{exact:true}).fill('内容完整，同意通过');await Promise.all([submissionResponse(),p.getByRole('button',{name:'确认审核通过'}).click()]);await (await findStudentSubmission()).getByText('已通过',{exact:true}).waitFor();await capture(p,'tasks','growth-review');await p.keyboard.press('Escape');
 await p.goto(base+'/#teacher/intervention?record='+f.cases[1]);await p.getByRole('button',{name:'制定方案',exact:true}).click();await p.getByLabel('负责人',{exact:true}).fill('王老师');await p.getByLabel('截止日期',{exact:true}).fill('2030-12-31');await p.getByLabel('支持措施',{exact:true}).fill('每周跟进一次学习计划。');await p.getByLabel('处理说明',{exact:true}).fill('已核对需要支持的具体情况。');await p.getByRole('button',{name:'确认制定方案'}).click();await p.getByRole('button',{name:'开始跟踪',exact:true}).click();await p.getByLabel('处理说明',{exact:true}).fill('开始执行学习支持。');await p.getByRole('button',{name:'确认开始跟踪'}).click();await p.getByRole('button',{name:'提交复核',exact:true}).click();await p.getByLabel('处理说明',{exact:true}).fill('已记录本阶段行动，请学校复核。');await p.getByRole('button',{name:'确认提交复核'}).click();await p.getByRole('dialog').waitFor({state:'hidden'});await p.getByText('等待学校复核处理',{exact:true}).waitFor();await capture(p,'intervention','submitted-review');
 // Archive creation uses the same case API and navigates to the persisted record.
 await p.goto(base+'/#teacher/students?q=S0-09');await p.getByRole('button',{name:'建立干预档案',exact:true}).click();await p.getByLabel('建档依据',{exact:true}).fill('依据近期学习反馈，建立持续支持档案。');await p.getByRole('button',{name:'确认建档',exact:true}).click();await p.locator('.if-object').waitFor();assert.match(p.url(),/#teacher\/intervention\?record=/);await capture(p,'intervention','archive-created-case');
 // More than 200 contacts and messages: use the real database and visible pagination.
 python(`from app.db import SessionLocal;from app.models import Student,Message;from app.security import new_id;from datetime import datetime,timedelta;db=SessionLocal();db.add_all([Student(id=new_id(),school_id='${f.school}',class_id='${f.classes[0]}',student_no='LONG'+str(i).zfill(3),name='分页学生'+str(i)) for i in range(205)]);db.add_all([Message(id=new_id(),thread_id='${f.threads[0]}',sender_id='${f.studentUser}',recipient_id='${f.user}',body='历史分页消息'+str(i),created_at=datetime(2026,10,20)+timedelta(seconds=i)) for i in range(205)]);db.commit()`);
 await p.goto(base+'/#teacher/communication');await p.locator('.to-thread-list>button').first().click();await p.locator('.to-messages article').first().waitFor();await p.waitForFunction(()=>document.querySelector('.to-conversation .settings-pager')?.innerText.includes('3 / 3')||document.querySelector('.to-conversation')?.innerText.includes('第 3 / 3 页'));
 await p.locator('.to-conversation').getByRole('button',{name:'上一页',exact:true}).click();await p.waitForFunction(()=>document.querySelectorAll('.to-messages article').length===100);await capture(p,'communication','long-history');
 await p.getByRole('button',{name:'发起师生沟通',exact:true}).click();await p.getByLabel('搜索沟通学生',{exact:true}).fill('LONG204');await p.getByRole('dialog').getByRole('button',{name:'搜索',exact:true}).click();await p.getByRole('dialog').getByText('分页学生204',{exact:true}).waitFor();await capture(p,'communication','contact-over-200');await p.keyboard.press('Escape');
 // Unauthorized scopes, report access after revocation, and stale conversation reads.
 for(const suffix of ['/teacher-analysis?classId=','/teacher-intervention?classId=','/teacher-operations/tasks?classId=','/teacher-operations/contacts?classId=','/student-archives?classId='])assert.equal((await context.request.get(base+'/api/v1'+suffix+f.classes[4])).status(),404);
 python(`from sqlalchemy import delete;from app.db import SessionLocal;from app.models import TeacherClass;db=SessionLocal();db.execute(delete(TeacherClass).where(TeacherClass.user_id=='${f.user}'));db.commit()`);
 assert.equal((await context.request.get(base+'/api/v1/threads/'+f.threads[0]+'/messages')).status(),404);
 for(const key of Object.keys(modules)){await p.goto(base+'/#teacher/'+key);await p.waitForFunction(()=>!document.querySelector('.remote-loading'));assert.equal(await p.locator('vite-error-overlay').count(),0);}
 await context.close();await student.close();
 for(const dir of Object.values(modules))writeFileSync(`docs/product-design/evidence/${dir}/checks.json`,JSON.stringify({checks:checks.filter(c=>modules[c.key]===dir),realWorkflows:true,extendedChecks:['真实任务退回重交通过','教师干预制定跟踪提交','并发冲突弹窗刷新保留草稿','档案建立干预并定位','分析跳转保留学生及历史波次','超过200联系人搜索','超过200消息最新页及上一页','撤权后会话拒绝访问'],browser:'Playwright / Chrome',frontend:base},null,2));
 console.log('Teacher modules QA passed',JSON.stringify(checks));
}catch(e){if(activePage){console.log('FAIL UI',await activePage.locator('body').innerText());await activePage.screenshot({path:'/tmp/teacher-qa-failure.png'});}throw e;}finally{await browser.close();cleanupTeacherFixture(f);}
