import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const evidence='docs/product-design/evidence/intervention-feedback';mkdirSync(evidence,{recursive:true});
// Browser plugin is absent; use existing Playwright and isolated contexts on 5173.
// Flow: bureau intervention -> formulate / track / review / close -> persisted evaluation and examples.
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[];const fixtures=[];
function python(code){return execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();}
async function session(){
 const context=await browser.newContext({viewport:{width:1672,height:941},acceptDownloads:true});
 const id=python('from datetime import timedelta; from app.db import SessionLocal; from app.models import Captcha,utcnow; from app.security import token_hash,new_id; db=SessionLocal(); ident=new_id(); db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5))); db.commit(); print(ident)');
 const response=await context.request.post(base+'/api/v1/auth/login',{data:{account:'bureau_demo',password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(response.status(),200);
 return {context,csrf:(await response.json()).csrfToken};
}
function seed(){const data=JSON.parse(python(`
import json
from datetime import datetime,timedelta
from sqlalchemy import select,func
from app.db import SessionLocal
from app.models import User,School,ClassRoom,Student,InterventionCase,Wave,Assessment
from app.security import new_id
with SessionLocal() as db:
 user=db.scalar(select(User).where(User.account=='bureau_demo')); sid=new_id()
 db.add(School(id=sid,region_id=user.region_id,code=sid,name='干预闭环验收学校',stage='初中'));db.flush()
 # Keep this fixture pair adjacent even when older test waves exist.
 first=(db.scalar(select(func.min(Wave.starts_at)).where(Wave.region_id==user.region_id)) or datetime(1980,1,1))-timedelta(days=2)
 waves=[]
 for i in range(2):
  wid=new_id();waves.append(wid);db.add(Wave(id=wid,region_id=user.region_id,code=wid,name='干预验收'+('前次' if i==0 else '本次'),starts_at=first+timedelta(days=i),status='已关闭'));db.flush()
 classes=[];students=[]
 for i in range(9):
  cid=new_id();classes.append(cid);db.add(ClassRoom(id=cid,school_id=sid,code=str(i),name='七年级（'+str(i+1)+'）班',grade='七年级',stage='初中'));db.flush()
  for j in range(5 if i==0 else 1):
   pid=new_id();students.append(pid);db.add(Student(id=pid,school_id=sid,class_id=cid,student_no=str(i)+'-'+str(j),name='验收学生'+str(i)+'-'+str(j),risk='中风险'));db.flush()
   db.add(InterventionCase(id=new_id(),student_id=pid,risk='中风险',kind='学习支持'))
   for k,wid in enumerate(waves):db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=60+k*10+j,dimensions=[50+k*10+j,60+k*5+j,65+k*4,70+k*2,75+k*3,55+k*8],subjects=[]))
 db.commit();print(json.dumps(dict(school=sid,classes=classes,students=students,waves=waves)))
`));fixtures.push(data);return data;}
function cleanup(f){python(`
from sqlalchemy import select,delete
from app.db import SessionLocal
from app.models import School,ClassRoom,Student,InterventionCase,CaseEvent,InterventionGroup,InterventionGroupEvent,InterventionEvaluation,Wave,Assessment
with SessionLocal() as db:
 sid='${f.school}';students=list(db.scalars(select(Student.id).where(Student.school_id==sid)));classes=list(db.scalars(select(ClassRoom.id).where(ClassRoom.school_id==sid)));cases=list(db.scalars(select(InterventionCase.id).where(InterventionCase.student_id.in_(students))));targets=[sid]+students+classes;groups=list(db.scalars(select(InterventionGroup.id).where(InterventionGroup.target_id.in_(targets))))
 db.execute(delete(InterventionEvaluation).where(InterventionEvaluation.target_id.in_(targets)));db.execute(delete(InterventionGroupEvent).where(InterventionGroupEvent.group_id.in_(groups)));db.execute(delete(InterventionGroup).where(InterventionGroup.id.in_(groups)));db.execute(delete(CaseEvent).where(CaseEvent.case_id.in_(cases)));db.execute(delete(InterventionCase).where(InterventionCase.id.in_(cases)));db.execute(delete(Assessment).where(Assessment.student_id.in_(students)));db.execute(delete(Student).where(Student.id.in_(students)));db.execute(delete(ClassRoom).where(ClassRoom.id.in_(classes)));db.execute(delete(School).where(School.id==sid));db.execute(delete(Wave).where(Wave.id.in_(${JSON.stringify(f.waves)})));db.commit()
`);}
async function capture(page,name){await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});await page.screenshot({path:`${evidence}/${name}.png`,fullPage:true,animations:'disabled'});}
async function download(page,name,file){const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name,exact:true}).click()]);await d.saveAs(`${evidence}/${file}`);return readFileSync(`${evidence}/${file}`,'utf8');}
try{
 for(const mode of ['prototype','live']){
  const f=seed();const {context,csrf}=await session();const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/503|409/.test(m.text()))errors.push(m.text());});
  const get=async path=>(await context.request.get(base+'/api/v1/intervention'+path)).json();
  const post=(path,data)=>context.request.post(base+'/api/v1/intervention'+path,{headers:{'X-CSRF-Token':csrf},data});
  await page.goto(`${base}/${mode==='live'?'?mode=live':''}#bureau/intervention`);
  await page.getByRole('heading',{name:'区域干预反馈闭环管理',exact:true}).waitFor();
  assert.equal(await page.title(),'学生核心素养发展监测平台');
  await page.getByLabel('学校',{exact:true}).selectOption(f.school);
  await page.getByRole('button',{name:'查询',exact:true}).click();
  await page.locator('.if-roster td').getByText('七年级（1）班',{exact:true}).waitFor();
  await page.getByRole('button',{name:'七年级（1）班',exact:true}).click();
  await page.getByLabel('监测波次').selectOption(f.waves[1]);
  await page.locator('.if-effect p').getByText(/干预验收前次 → 干预验收本次/).waitFor();
  const paired=(await get(`/targets/class/${f.classes[0]}?waveId=${f.waves[1]}`)).comparison;assert.deepEqual(paired.metrics[0],{name:'思想品德',current:62,count:5,pairs:5,before:52,after:62,delta:10});
  for(const [width,height] of [[1672,941],[1366,900]]){
   await page.setViewportSize({width,height});await capture(page,`${mode}-${width}`);
   const dims=await page.evaluate(()=>({docWidth:document.documentElement.scrollWidth,width:innerWidth,brokenImages:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,charts:document.querySelectorAll('.if-trend,.if-effect-chart').length,rows:[...document.querySelectorAll('.if-roster tr')].map(e=>e.getBoundingClientRect().height),cellStyles:['.if-roster td','.if-roster td button','.if-roster td input'].map(s=>{const e=document.querySelector(s),c=getComputedStyle(e);return {s,h:e.getBoundingClientRect().height,padding:c.padding,minHeight:c.minHeight,lineHeight:c.lineHeight}})}));assert(dims.docWidth<=width,JSON.stringify(dims));assert.equal(dims.brokenImages,0);assert.equal(dims.charts,2);checks.push({mode,viewport:[width,height],dims});
  }
  if(process.env.INTERVENTION_CAPTURE_ONLY==='1'){await context.close();continue;}
  await page.setViewportSize({width:1672,height:941});
  await page.getByRole('button',{name:'下一页',exact:true}).click();await page.getByText('第 2 / 2 页',{exact:false}).waitFor();await page.getByRole('button',{name:'上一页',exact:true}).click();await page.getByRole('button',{name:'七年级（1）班',exact:true}).waitFor();
  await page.getByLabel('勾选七年级（1）班',{exact:true}).check();const csv=await download(page,'导出勾选(1)',`${mode}-selected.csv`);assert(csv.includes('七年级（1）班'));assert(!csv.includes('七年级（2）班'));
  const html=await download(page,'导出报告',`${mode}-report.html`);assert(html.includes('七年级（9）班'));
  async function action(name,expected){await page.getByRole('button',{name,exact:true}).click();const d=page.getByRole('dialog');await d.waitFor();if(name==='制定方案'){await d.getByLabel('方案负责人').fill('验收负责人');await d.getByLabel('方案截止日期').fill('2026-12-31');await d.getByLabel('支持方案').fill('每周学习支持与课堂观察，记录进展并安排复核。');}if(name==='效果评估')await d.getByLabel('人工评估结论').selectOption('有效');await d.getByLabel('处理说明').fill('独立测试记录：完成支持与复核，证据存档。');await d.getByRole('button',{name:`确认${name}`,exact:true}).click();await d.waitFor({state:'hidden'});if(expected)await page.locator('.if-object .if-tag').getByText(expected,{exact:true}).waitFor();}
  await action('制定方案','方案已制定');assert.equal(await page.getByLabel('监测波次').inputValue(),f.waves[1]);await action('开始跟踪','跟踪中');
  // Stale UI must retain input and reject the write after another actor's update.
  await page.getByRole('button',{name:'记录行动',exact:true}).click();await page.getByRole('dialog').getByLabel('处理说明').fill('保留的未提交记录');
  const current=await get(`/targets/class/${f.classes[0]}`);assert.equal((await post(`/targets/class/${f.classes[0]}/transition`,{expectedVersion:current.plan.version,action:'记录行动',note:'另一个会话的记录'})).status(),200);
  await page.getByRole('button',{name:'确认记录行动',exact:true}).click();await page.getByRole('dialog').getByRole('alert').waitFor();assert.equal(await page.getByLabel('处理说明').inputValue(),'保留的未提交记录');await capture(page,`${mode}-conflict`);await page.getByRole('button',{name:'取消',exact:true}).click();await page.getByRole('button',{name:'刷新详情',exact:true}).click();await page.getByRole('button',{name:'提交复核',exact:true}).waitFor();
  await action('记录行动','跟踪中');await action('提交复核','待复核');await action('退回跟踪','跟踪中');await action('提交复核','待复核');await action('复核通过','待结案');await action('结案','已结案');
  await page.getByLabel('监测波次').selectOption(f.waves[1]);await page.locator('.if-effect p').getByText(/干预验收前次 → 干预验收本次/).waitFor();
  await page.getByRole('button',{name:'填写效果评估',exact:true}).click();await page.getByLabel('人工评估结论').selectOption('有效');await page.getByLabel('处理说明').fill('测试人工结论：课堂观察记录完整，支持目标达成。');await page.getByRole('button',{name:'确认效果评估',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});await page.locator('.if-conclusion').getByText('有效',{exact:true}).waitFor();
  const closed=await get(`/targets/class/${f.classes[0]}`);assert.equal(closed.plan.status,'已结案');assert.equal(closed.evaluations[0].snapshot.wave.id,f.waves[1]);assert.deepEqual(closed.events.map(e=>e.action),['制定方案','开始跟踪','记录行动','记录行动','提交复核','退回跟踪','提交复核','复核通过','结案']);assert((await get('/examples')).items.some(r=>r.id===f.classes[0]));
  await page.getByLabel('监测波次').selectOption(f.waves[1]);await page.locator('.if-effect p').getByText(/干预验收前次 → 干预验收本次/).waitFor();await capture(page,`${mode}-closed`);
  for(const [container,button,content] of [['.if-current','查看全部','配对数'],['.if-plan','查看详情','相关学生个案'],['.if-actions','查看全部 9 条','另一个会话的记录'],['.if-conclusion','历史','课堂观察记录完整'],['.if-examples','查看全部','七年级（1）班']]){await page.locator(container).getByRole('button',{name:button,exact:true}).click();await page.getByRole('dialog').waitFor();assert((await page.getByRole('dialog').innerText()).includes(content));await page.keyboard.press('Escape');}
  await page.locator('.if-plan').getByRole('button',{name:'查看详情',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:/验收学生0-0/}).click();await page.locator('.if-object strong').getByText(/验收学生0-0/).waitFor();await action('制定方案','方案已制定');
  await page.getByRole('tab',{name:/学校预警/}).click();await page.getByRole('button',{name:'干预闭环验收学校',exact:true}).waitFor();await action('制定方案','方案已制定');
  await page.getByRole('tab',{name:/学生预警/}).click();await page.getByRole('button',{name:'验收学生0-0',exact:true}).waitFor();await page.getByLabel('班级',{exact:true}).selectOption(f.classes[0]);await page.getByLabel('预警级别').selectOption('中风险');await page.getByLabel('预警主题').selectOption('学习支持');await page.getByRole('button',{name:'查询',exact:true}).click();await page.locator('.if-roster tbody tr').first().waitFor();assert.equal(await page.locator('.if-roster tbody tr').count(),5);
  await page.getByLabel('状态',{exact:true}).selectOption('已结案');await page.getByRole('button',{name:'查询',exact:true}).click();await page.getByText('暂无符合条件的预警对象',{exact:true}).waitFor();await capture(page,`${mode}-empty`);
  await page.route('**/api/v1/intervention?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'干预服务暂不可用，请重试'})}));await page.getByRole('button',{name:'重置',exact:true}).click();await page.getByRole('alert').filter({hasText:'干预服务暂不可用'}).waitFor();await capture(page,`${mode}-error`);await page.unroute('**/api/v1/intervention?*');await page.getByRole('button',{name:'重试',exact:true}).click();await page.locator('.if-roster tbody tr').first().waitFor();
  const search=page.getByRole('textbox',{name:'全局搜索预警对象'});await search.fill('不存在的干预对象xyz');await search.press('Enter');await page.getByText('暂无符合条件的预警对象',{exact:true}).waitFor();await page.getByRole('button',{name:'重置',exact:true}).click();await page.locator('.if-roster tbody tr').first().waitFor();
  // MySQL concurrent creation/update: one winner, one conflict, one event per accepted write.
  const endpoint=`/targets/class/${f.classes[8]}/transition`;
  const create={action:'制定方案',expectedVersion:0,owner:'并发测试',dueDate:'2026-12-31',plan:'并发测试方案',note:'并发创建'};
  assert.deepEqual((await Promise.all([post(endpoint,create),post(endpoint,create)])).map(r=>r.status()).sort(),[200,409]);
  const change={action:'记录行动',expectedVersion:1,note:'并发行动'};assert.deepEqual((await Promise.all([post(endpoint,change),post(endpoint,change)])).map(r=>r.status()).sort(),[200,409]);
  const concurrent=await get(`/targets/class/${f.classes[8]}`);assert.equal(concurrent.plan.version,2);assert.equal(concurrent.events.length,2);
  assert.deepEqual(errors,[]);checks.push({mode,interactions:['三层列表/筛选/分页','勾选CSV/报告HTML','班级完整状态机/退回','行动/409保留输入/刷新','人工评估/历史快照/典型案例','学生和学校方案','空态/503重试','MySQL并发创建/行动冲突'],passed:true});await context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('intervention feedback QA passed',JSON.stringify(checks));
}finally{await browser.close();for(const f of fixtures)cleanup(f);}
