import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const evidence='docs/product-design/evidence/school-overview';mkdirSync(evidence,{recursive:true});
// Browser plugin not available. Repository Playwright, isolated context and owned MySQL region.
const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const checks=[],captchas=[];
const f=JSON.parse(python(`
import json
from datetime import datetime,date
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,Student,Wave,WaveSchool,Assessment,CollectionTask,Task,Submission,InterventionCase,IndicatorVersion,DynamicAssessment
from app.security import new_id
with SessionLocal() as db:
 rid=new_id();sid=new_id();uid=new_id();account='schoolqa_'+uid[:12]
 db.add(Region(id=rid,name='学校总览验收区'));db.flush()
 db.add(School(id=sid,region_id=rid,code=sid,name='学校总览验收学校',stage='九年一贯制'));db.flush()
 demo=db.scalar(select(User).where(User.account=='school_demo'))
 db.add(User(id=uid,region_id=rid,school_id=sid,account=account,password_hash=demo.password_hash,name='总览验收员',role='school'));db.flush()
 waves=[];students=[];classes=[];tasks=[]
 for i in range(4):
  wid=new_id();waves.append(wid)
  db.add(Wave(id=wid,region_id=rid,code=wid,name=['2024年春季','2024年秋季','2025年春季','2025年秋季'][i],starts_at=datetime(2024+i//2,3 if i%2==0 else 9,1),ends_at=date(2026,12,31),legacy=False));db.flush()
  db.add(WaveSchool(wave_id=wid,school_id=sid))
 for i,grade in enumerate(['一年级','二年级','三年级','四年级','五年级','六年级','七年级','空班年级']):
  cid=new_id();classes.append(cid);db.add(ClassRoom(id=cid,school_id=sid,code=str(i),name=grade+'一班',stage='小学' if i<6 else '初中',grade=grade));db.flush()
  for k in range(6 if i<6 else 2 if i==6 else 0):
   pid=new_id();students.append(pid);db.add(Student(id=pid,school_id=sid,class_id=cid,student_no=str(i*10+k),name='验收学生'+str(i)+str(k),risk='重点关注' if k<2 else '正常'));db.flush()
   for n,wid in enumerate(waves):
    score=0 if i==0 and k==0 else 60+i+k+n*4
    db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=score,dimensions=[min(100,score+d*2) for d in range(6)],subjects=[score]*6))
   if k==0:db.add(InterventionCase(id=new_id(),student_id=pid,status='待复核',due_date='2020-01-01',owner='验收责任人',plan='每周跟踪学习支持情况并复核',kind='学业支持'))
 for i in range(7):
  tid=new_id();parent=new_id();tasks.append(tid);db.add(CollectionTask(id=parent,region_id=rid,owner_id=uid,wave_id=waves[-1],name='学校监测填报任务'+str(i+1),note='学校验收采集任务',starts_at=date(2025,9,1),ends_at=date(2026,12,31),status='已发布',published_at=datetime(2025,9,1),config={'stages':['小学','初中'],'schoolIds':[sid],'schoolNames':{},'requiredFields':[]}));db.flush();db.add(Task(id=tid,region_id=rid,school_id=sid,collection_id=parent,wave_id=waves[-1],kind='report',name='学校监测填报任务'+str(i+1),note='请学校核验班级说明后审核汇总。',due_date='2026-12-31',owner_id=uid));db.flush()
  db.add(Submission(id=new_id(),task_id=tid,class_id=classes[i],target_key=classes[i],status='已通过' if i==0 else '待审核'))
 vid=new_id();dwid=new_id();themes=[dict(id='t'+str(i),name='主题'+str(i+1)) for i in range(8)]
 db.add(IndicatorVersion(id=vid,region_id=rid,code=vid,name='学校八主题',revision=1,snapshot={'themes':themes},actor_id=uid));db.flush()
 db.add(Wave(id=dwid,region_id=rid,code=dwid,name='2023年动态主题',starts_at=datetime(2023,1,1),legacy=False,assessment_mode='indicators',indicator_version_id=vid));db.flush();db.add(WaveSchool(wave_id=dwid,school_id=sid))
 for pid in students:db.add(DynamicAssessment(student_id=pid,wave_id=dwid,indicator_version_id=vid,valid=True,raw={},calculated={'score':70,'themes':[dict(id=t['id'],score=70+i) for i,t in enumerate(themes)]}))
 db.commit();print(json.dumps(dict(region=rid,school=sid,user=uid,account=account,waves=waves,students=students,classes=classes,tasks=tasks,dynamic=dwid)))
`));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
async function login(){const context=await browser.newContext({viewport:{width:1672,height:941}});const id=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import token_hash,new_id;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');captchas.push(id);const r=await context.request.post(base+'/api/v1/auth/login',{data:{account:f.account,password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(r.status(),200,await r.text());return context;}
async function capture(page,name,fullPage=true){await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});await page.screenshot({path:`${evidence}/${name}.png`,fullPage,animations:'disabled'});}
try{
 for(const mode of ['prototype','live']){
  const context=await login(),page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);
  page.on('response',r=>{if(r.status()>=400&&r.status()!==503)console.log('HTTP error',r.status(),r.url());});
  page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('503'))errors.push(m.text());});
  const url=base+'/'+(mode==='live'?'?mode=live':'')+'#school/overview';
  const ready=async()=>{await page.locator('.school-overview>.metrics .metric').first().waitFor();await page.locator('.so-todo tbody tr').first().waitFor();};
  await page.goto(url);await ready();
  assert.equal(await page.title(),'学生核心素养发展监测平台');assert.equal(await page.getByRole('heading',{name:'学校发展总览',exact:true}).count(),1);
  const response=await context.request.get(base+'/api/v1/school-overview');assert.equal(response.status(),200);const truth=await response.json();assert.equal(truth.summary.students,38);assert.equal(truth.summary.classes,8);assert.equal(truth.summary.completed,38);assert.equal(truth.trend.length,4);
  for(const [width,height] of [[1672,941],[1366,900]]){
   await page.setViewportSize({width,height});await capture(page,`${mode}-${width}`);
   const dims=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,overlay:!!document.querySelector('vite-error-overlay'),metrics:document.querySelectorAll('.school-overview>.metrics>.metric').length,panels:document.querySelectorAll('.so-top>.panel,.so-middle>.panel,.so-bottom>.panel').length,top:[...document.querySelectorAll('.so-top>.panel')].map(p=>p.getBoundingClientRect().y),middle:[...document.querySelectorAll('.so-middle>.panel')].map(p=>p.getBoundingClientRect().y)}));
   assert(dims.scroll<=width,JSON.stringify(dims));assert.equal(dims.broken,0);assert.equal(dims.overlay,false);assert.equal(dims.metrics,5);assert.equal(dims.panels,9);assert.equal(new Set(dims.top).size,1);assert.equal(new Set(dims.middle).size,1);
   assert(await page.locator('.so-risk').evaluate(el=>el.querySelector('.bd-chart-pager').getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom),'Risk pager not clipped');checks.push({mode,width,dims});
   await page.locator('.so-grade-chart [role=button]').first().press('Enter');await page.getByRole('dialog').waitFor();const bounds=await page.getByRole('dialog').boundingBox();assert(bounds.y>=0&&bounds.y+bounds.height<=height);await capture(page,`${mode}-grade-${width}`,false);await page.keyboard.press('Escape');
  }
  if(process.env.SCHOOL_CAPTURE_ONLY==='1'){await context.close();continue;}
  await page.getByLabel('趋势范围').selectOption('2');assert.equal(await page.locator('.bd-trend circle').count(),12);await page.getByLabel('趋势范围').selectOption('4');assert.equal(await page.locator('.bd-trend circle').count(),24);
  await page.getByLabel('年级图下一页').click();assert.equal(await page.locator('.so-grade-chart [role=button]').count(),2);await page.getByLabel('年级图上一页').click();
  await page.getByLabel('关注下一页').click();assert.equal(await page.locator('.so-risk tbody tr').count(),2);await page.getByRole('tab',{name:/^关注学生/}).click();await page.locator('.so-risk tbody button').first().click();await page.getByRole('heading',{name:'关注学生详情'}).waitFor();await capture(page,`${mode}-student`,false);await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'查看真实分数分布',exact:false}).click();assert.equal(await page.locator('.bd-score-distribution progress').count(),4);
  await page.locator('.so-heat-scroll').evaluate(el=>el.scrollLeft=el.scrollWidth);await capture(page,`${mode}-distribution`);
  await page.locator('.so-todo').getByRole('tab',{name:/^需审核/}).click();await page.locator('.so-todo tbody tr').nth(3).waitFor();await page.locator('.so-todo').getByRole('button',{name:'下一页',exact:true}).click();await page.locator('.so-todo').getByText(/第 2/).waitFor();assert.equal(await page.locator('.so-todo tbody tr').count(),2);
  await page.locator('.so-todo tbody button').first().click();await page.getByRole('heading',{name:'待办事项详情'}).waitFor();await capture(page,`${mode}-todo`,false);await page.getByRole('link',{name:'进入业务页面处理'}).click();await page.waitForURL('**mode=live#school/collection?record=*');await page.getByRole('heading',{name:'数据填报',exact:true}).waitFor();await page.goto(url);await ready();
  await page.locator('.so-activity').getByRole('tab',{name:/^监测安排/}).click();await page.locator('.so-activity tbody button').first().click();await page.getByRole('heading',{name:'任务安排详情'}).waitFor();await page.keyboard.press('Escape');
  await page.getByLabel('学段',{exact:true}).selectOption('初中');await page.getByRole('button',{name:'查询',exact:true}).click();await ready();assert.match(await page.locator('.metrics>.metric').first().innerText(),/2/);await page.getByLabel('分布视图').selectOption('scores');await page.getByText('有效样本不足5人，不展示分布',{exact:true}).waitFor();await capture(page,`${mode}-low-sample`);
  await page.getByRole('button',{name:'重置',exact:true}).click();await ready();await page.getByLabel('全局搜索班级',{exact:true}).fill('不存在的班级');await page.getByLabel('全局搜索班级',{exact:true}).press('Enter');await ready();assert.match(await page.locator('.metrics>.metric').first().innerText(),/0/);await capture(page,`${mode}-empty`);
  await page.getByRole('button',{name:'重置',exact:true}).click();await ready();assert.equal(await page.getByLabel('全局搜索班级').inputValue(),'');
  await page.getByLabel('学年',{exact:true}).selectOption('2022-2023');await page.getByRole('button',{name:'查询',exact:true}).click();await ready();assert.equal(await page.locator('.bd-trend circle').count(),6);await page.getByRole('button',{name:'主题 1/2',exact:true}).click();assert.equal(await page.locator('.bd-trend circle').count(),2);await page.getByText('至少3个维度才构成雷达',{exact:true}).waitFor();await capture(page,`${mode}-dynamic`);
  await page.getByLabel('指标主题',{exact:true}).selectOption('t7');await page.getByRole('button',{name:'查询',exact:true}).click();await ready();assert.equal(await page.locator('.bd-trend circle').count(),1);
  await page.route('**/api/v1/school-overview?*',route=>route.fulfill({status:503,json:{detail:'学校总览暂不可用，请重试'}}));await page.getByRole('button',{name:'重置',exact:true}).click();await page.getByRole('alert').filter({hasText:'学校总览暂不可用，请重试'}).waitFor();await capture(page,`${mode}-error`);await page.unroute('**/api/v1/school-overview?*');await page.getByRole('button',{name:'重试',exact:true}).click();await ready();
  assert.equal(await page.locator('.so-quick button:disabled').count(),0);assert.deepEqual(errors,[]);checks.push({mode,passed:true,interactions:['趋势2/4次','年级图分页/键盘详情','关注班级学生分页','真实分布/热力滚动','待办分页/详情/真实采集跳转','任务分类/详情','低样本/空筛选/重置','学年/动态8主题/单主题','503重试'],console:errors});await context.close();
 }
 if(process.env.SCHOOL_CAPTURE_ONLY!=='1'){
  python(`from app.db import SessionLocal;from app.models import ClassRoom,Task,Wave;db=SessionLocal();db.get(ClassRoom,'${f.classes[0]}').name='一年级综合素养监测与成长支持联合实验班（长名称验收）';db.get(Task,'${f.tasks[0]}').name='学校学生发展监测数据核验与成长支持跟踪填报任务（长名称验收，请核实后汇总）';db.get(Wave,'${f.waves[3]}').name='2025年秋季学生发展综合素养与学业表现联合监测（长名称验收）';db.commit()`);
  const longContext=await login(),longPage=await longContext.newPage();await longPage.setViewportSize({width:1366,height:900});await longPage.goto(base+'/?mode=live#school/overview');await longPage.locator('.school-overview>.metrics').waitFor();await longPage.locator('.so-todo tbody tr').first().waitFor();
  assert(await longPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await capture(longPage,'long-names-1366');checks.push({longNames:true,width:1366});await longContext.close();
  f.blankSchool=python(`from app.db import SessionLocal;from app.models import School,User;from app.security import new_id;db=SessionLocal();sid=new_id();db.add(School(id=sid,region_id='${f.region}',code=sid,name='空学校验收'));db.flush();db.get(User,'${f.user}').school_id=sid;db.commit();print(sid)`);
  const context=await login(),page=await context.newPage();await page.goto(base+'/?mode=live#school/overview');await page.locator('.school-overview>.metrics').waitFor();
  const response=await context.request.get(base+'/api/v1/school-overview');const data=await response.json();assert.equal(data.wave,null);assert.equal(data.summary.students,0);assert.equal(data.summary.classes,0);assert.equal(data.summary.completionRate,null);
  await page.getByText('暂无待办事项',{exact:true}).waitFor();await capture(page,'initial-empty');checks.push({initialEmpty:true,noWave:true,noRoster:true});await context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('School overview QA passed',JSON.stringify(checks));
}finally{
 await browser.close();python(`
from sqlalchemy import delete,select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,Student,Wave,WaveSchool,Assessment,CollectionTask,Task,Submission,InterventionCase,IndicatorVersion,DynamicAssessment,AuditLog,SessionToken,LoginAttempt,Captcha
with SessionLocal() as db:
 db.execute(delete(Submission).where(Submission.task_id.in_(${JSON.stringify(f.tasks)})))
 db.execute(delete(Task).where(Task.region_id=='${f.region}'))
 db.execute(delete(CollectionTask).where(CollectionTask.region_id=='${f.region}'))
 db.execute(delete(InterventionCase).where(InterventionCase.student_id.in_(${JSON.stringify(f.students)})))
 for model in [DynamicAssessment,Assessment]:db.execute(delete(model).where(model.student_id.in_(${JSON.stringify(f.students)})))
 db.execute(delete(WaveSchool).where(WaveSchool.school_id=='${f.school}'))
 db.execute(delete(Wave).where(Wave.region_id=='${f.region}'))
 db.execute(delete(IndicatorVersion).where(IndicatorVersion.region_id=='${f.region}'))
 db.execute(delete(Student).where(Student.school_id=='${f.school}'));db.execute(delete(ClassRoom).where(ClassRoom.school_id=='${f.school}'))
 db.execute(delete(AuditLog).where(AuditLog.actor_id=='${f.user}'));db.execute(delete(SessionToken).where(SessionToken.user_id=='${f.user}'));db.execute(delete(LoginAttempt).where(LoginAttempt.account=='${f.account}'));db.execute(delete(User).where(User.id=='${f.user}'));db.execute(delete(School).where(School.region_id=='${f.region}'));db.execute(delete(Region).where(Region.id=='${f.region}'))
 db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()
 `);
}
