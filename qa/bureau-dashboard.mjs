import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const evidence=process.env.BUREAU_FINAL_ACCEPTANCE==='1'?'docs/product-design/evidence/bureau-final-acceptance/dashboard':'docs/product-design/evidence/bureau-dashboard';mkdirSync(evidence,{recursive:true});
// Browser plugin not available. Repository Playwright + isolated contexts + owned test region.
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[],fixtures=[],captchas=[];
function python(code){return execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();}
function seed(){const f=JSON.parse(python(`
import json
from datetime import datetime,date,timedelta,timezone
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,User,School,ClassRoom,Student,Wave,Assessment,CollectionTask,WaveEvent,InterventionGroup,InterventionGroupEvent,IndicatorVersion,DynamicAssessment
from app.security import new_id
with SessionLocal() as db:
 rid=new_id();uid=new_id();account='dashqa_'+uid[:12]
 db.add(Region(id=rid,name='驾驶舱验收区'));db.flush();demo=db.scalar(select(User).where(User.account=='bureau_demo'))
 db.add(User(id=uid,account=account,password_hash=demo.password_hash,name='驾驶舱验收员',role='bureau',region_id=rid));db.flush()
 schools=[];students=[];waves=[];collections=[];groups=[]
 for i in range(4):
  wid=new_id();waves.append(wid);db.add(Wave(id=wid,region_id=rid,code=wid,name=['2024年春季','2024年秋季','2025年春季','2025年秋季'][i],starts_at=datetime(2024+i//2,3 if i%2==0 else 9,1),ends_at=date(2025,12,1)));db.flush()
  db.add(WaveEvent(id=new_id(),wave_id=wid,actor_id=uid,version=1,action='发布监测波次',changes={}))
 for i in range(8):
  sid=new_id();schools.append(sid);db.add(School(id=sid,region_id=rid,code=sid,name=['文新中学','学军中学','之江一中','西溪小学','留下中学','西湖初中','翠苑学校','小样本校'][i],stage='九年一贯制'));db.flush()
  for j in range(2):
   cid=new_id();db.add(ClassRoom(id=cid,school_id=sid,code='C'+str(j),name=['五年级一班','七年级一班'][j],grade=['五年级','七年级'][j],stage=['小学','初中'][j]));db.flush()
   for k in range(6 if i<7 else 1):
    pid=new_id();students.append(pid);db.add(Student(id=pid,school_id=sid,class_id=cid,student_no=str(j*10+k),name='验收学生'+str(i)+str(j)+str(k),risk='重点关注' if k<2 else '正常'));db.flush()
    for w,wid in enumerate(waves):
     score=0 if i==0 and j==0 and k==0 else 55+w*5+i+j+k
     db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=score,dimensions=[min(100,score+d*2) if not(i==0 and k==0 and d==0) else None for d in range(6)],subjects=[min(100,score+d) for d in range(6)]))
  gid=new_id();groups.append(gid);db.add(InterventionGroup(id=gid,region_id=rid,kind='school',target_id=sid,status='待跟进',owner='验收负责人',due_date='2025-01-01',plan='核实并跟踪支持情况',version=1));db.flush()
  db.add(InterventionGroupEvent(id=new_id(),group_id=gid,actor_id=uid,action='记录行动',note='已核实学校支持计划，继续跟进。',version=1))
 for i in range(12):
  tid=new_id();collections.append(tid);db.add(CollectionTask(id=tid,region_id=rid,owner_id=uid,wave_id=waves[-1],name='学生发展监测采集任务'+str(i+1),note='请学校核实学生监测数据并上报。',starts_at=date(2025,9,1),ends_at=date(2025,10,1),config={},status='已发布',published_at=datetime.now(timezone.utc).replace(tzinfo=None)))
 vid=new_id();dwid=new_id();themes=[dict(id='t'+str(i),name='发布主题'+str(i+1)) for i in range(8)]
 db.add(IndicatorVersion(id=vid,region_id=rid,code=vid,name='驾驶舱八主题',revision=1,snapshot={'themes':themes},actor_id=uid));db.flush()
 db.add(Wave(id=dwid,region_id=rid,code=dwid,name='2019年动态主题验收',starts_at=datetime(2019,1,1),assessment_mode='indicators',indicator_version_id=vid));db.flush()
 for pid in students:db.add(DynamicAssessment(student_id=pid,wave_id=dwid,indicator_version_id=vid,valid=True,raw={},calculated={'score':70,'themes':[dict(id=t['id'],score=70+i) for i,t in enumerate(themes)]}))
 db.commit();print(json.dumps(dict(region=rid,user=uid,account=account,schools=schools,students=students,waves=waves+[dwid],collections=collections,groups=groups)))
`));fixtures.push(f);return f;}
async function session(account){const context=await browser.newContext({viewport:{width:1672,height:941},acceptDownloads:true});const id=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import token_hash,new_id;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');captchas.push(id);const r=await context.request.post(base+'/api/v1/auth/login',{data:{account,password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(r.status(),200,await r.text());return {context,csrf:(await r.json()).csrfToken};}
function cleanup(f){python(`
from sqlalchemy import delete
from app.db import SessionLocal
from app.models import Region,User,School,ClassRoom,Student,Wave,Assessment,CollectionTask,WaveEvent,InterventionGroup,InterventionGroupEvent,IndicatorVersion,DynamicAssessment,AnalysisReport,AuditLog,SessionToken,LoginAttempt
with SessionLocal() as db:
 db.execute(delete(InterventionGroupEvent).where(InterventionGroupEvent.group_id.in_(${JSON.stringify(f.groups)})))
 for m in [InterventionGroup,AnalysisReport,CollectionTask]:db.execute(delete(m).where(m.region_id=='${f.region}'))
 db.execute(delete(DynamicAssessment).where(DynamicAssessment.wave_id.in_(${JSON.stringify(f.waves)})))
 db.execute(delete(WaveEvent).where(WaveEvent.wave_id.in_(${JSON.stringify(f.waves)})));db.execute(delete(Assessment).where(Assessment.student_id.in_(${JSON.stringify(f.students)})));db.execute(delete(Student).where(Student.school_id.in_(${JSON.stringify(f.schools)})));db.execute(delete(ClassRoom).where(ClassRoom.school_id.in_(${JSON.stringify(f.schools)})));db.execute(delete(School).where(School.region_id=='${f.region}'));db.execute(delete(Wave).where(Wave.region_id=='${f.region}'))
 db.execute(delete(IndicatorVersion).where(IndicatorVersion.region_id=='${f.region}'))
 db.execute(delete(AuditLog).where(AuditLog.actor_id=='${f.user}'));db.execute(delete(SessionToken).where(SessionToken.user_id=='${f.user}'));db.execute(delete(LoginAttempt).where(LoginAttempt.account=='${f.account}'));db.execute(delete(User).where(User.id=='${f.user}'));db.execute(delete(Region).where(Region.id=='${f.region}'));db.commit()
`);}
async function capture(page,name){await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});await page.screenshot({path:`${evidence}/${name}.png`,fullPage:true,animations:'disabled'});}
async function download(page,name,file){const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name,exact:true}).click()]);await d.saveAs(`${evidence}/${file}`);return readFileSync(`${evidence}/${file}`,'utf8');}
try{for(const mode of ['prototype','live']){
 const f=seed(),{context,csrf}=await session(f.account),page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/503/.test(m.text()))errors.push(m.text());});
 const get=async path=>{const r=await context.request.get(base+'/api/v1/bureau-dashboard'+path);assert.equal(r.status(),200,await r.text());return r.json();};
 const report=await context.request.post(base+'/api/v1/analysis/reports',{headers:{'X-CSRF-Token':csrf},data:{waveId:f.waves[3]}});assert.equal(report.status(),201,await report.text());
 const url=`${base}/${mode==='live'?'?mode=live':''}#bureau/dashboard`;
 const ready=()=>page.locator('.bureau-dashboard>.metrics .metric').first().waitFor();
 const refresh=async()=>{await page.getByLabel('刷新驾驶舱',{exact:true}).click();await ready();};
 await page.goto(url);await ready();await page.locator('.bd-activity tbody tr').first().waitFor();await page.locator('.bd-reminder-list button').first().waitFor();
 assert.equal(await page.title(),'学生核心素养发展监测平台');assert.equal(await page.locator('.sidebar a.active').innerText(),'首页驾驶舱');
 const truth=await get('');assert.equal(truth.summary.students,86);assert.equal(truth.summary.schools,8);assert.equal(truth.trend.length,4);assert.equal(truth.summary.completed,86);
 for(const [width,height] of [[1672,941],[1366,900]]){await page.setViewportSize({width,height});await capture(page,`${mode}-${width}`);const dims=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,metrics:document.querySelectorAll('.bureau-dashboard>.metrics .metric').length,panels:document.querySelectorAll('.bd-grid>.panel').length,bars:document.querySelectorAll('.bd-bars g[role=button]').length,overlay:!!document.querySelector('vite-error-overlay')}));assert(dims.scroll<=width,JSON.stringify(dims));assert.equal(dims.broken,0);assert.equal(dims.metrics,5);assert.equal(dims.panels,6);assert.equal(dims.bars,6);assert.equal(dims.overlay,false);checks.push({mode,viewport:[width,height],dims});}
 if(process.env.BUREAU_FINAL_ACCEPTANCE==='1'){const {verifyDenseBureau}=await import('./bureau-final-acceptance.mjs');await verifyDenseBureau({page,context,base,mode,fixture:f});assert.deepEqual(errors,[]);await context.close();continue;}
 if(process.env.DASHBOARD_CAPTURE_ONLY==='1'){await context.close();continue;}
 await page.setViewportSize({width:1672,height:941});
 await page.getByLabel('趋势范围',{exact:true}).selectOption('2');assert.equal(await page.locator('.bd-trend circle').count(),12);await page.getByLabel('趋势范围',{exact:true}).selectOption('4');assert.equal(await page.locator('.bd-trend circle').count(),24);
 await page.getByLabel('学校图下一页',{exact:true}).click();assert.equal(await page.locator('.bd-bars g[role=button]').count(),1);await page.locator('.bd-bars g[role=button]').first().press('Enter');await page.getByRole('dialog').getByText('当前名册',{exact:true}).waitFor();await capture(page,`${mode}-school`);await page.keyboard.press('Escape');
 await page.getByLabel('学校对比学段',{exact:true}).selectOption('小学');assert.equal(await page.locator('.bd-bars g[role=button]').count(),6);await page.getByLabel('学校对比学段',{exact:true}).selectOption('');
 await page.getByLabel('雷达对照',{exact:true}).selectOption('previous');assert.equal(await page.locator('.bd-radar polygon').count(),7);await page.getByLabel('热力图学段',{exact:true}).selectOption('初中');assert.equal(await page.locator('.bd-heat thead th').count(),2);await page.getByLabel('热力图学段',{exact:true}).selectOption('');
 await page.getByLabel('关注下一页',{exact:true}).click();assert.equal(await page.locator('.bd-risk-table tbody tr').count(),3);await page.getByRole('tab',{name:'班级预警',exact:true}).click();await page.getByLabel('关注排序',{exact:true}).selectOption('count');await page.locator('.bd-risk-table tbody button').first().click();await page.getByRole('dialog').getByRole('link',{name:'进入干预反馈模块'}).waitFor();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'查看当前范围分数分布',exact:false}).click();assert.equal(await page.locator('.bd-score-distribution progress').count(),4);await capture(page,`${mode}-distribution`);
 await page.locator('.bd-schools').getByRole('button',{name:'全部',exact:true}).click();assert.equal(await page.getByRole('dialog').locator('tbody tr').count(),8);const csv=await download(page,'导出学校CSV',`${mode}-schools.csv`);assert(csv.includes('小样本校'));assert.equal(csv.trim().split('\n').length,9);await page.keyboard.press('Escape');
 const html=await download(page,'导出报告',`${mode}-report.html`);assert(html.includes('当前名册86人')&&html.includes('小样本校'));
 await page.locator('.bd-activity').getByRole('button',{name:'下一页',exact:true}).click();await page.locator('.bd-activity').getByText(/第 2/).waitFor();
 for(const category of ['数据采集','评价报告','预警干预','系统动态']){await page.getByRole('tab',{name:new RegExp('^'+category+'\\(')}).click();await page.locator('.bd-activity tbody tr').first().waitFor();await page.locator('.bd-activity tbody').getByRole('button',{name:'查看',exact:true}).first().click();await page.getByRole('dialog').locator('.bd-detail-note').waitFor();assert((await page.getByRole('dialog').locator('.bd-detail-note').innerText()).length>0);if(category==='评价报告'){assert((await download(page,'下载报告',`${mode}-analysis.html`)).includes('分析'));}if(category==='系统动态'){await page.getByRole('dialog').getByRole('link',{name:'进入波次管理'}).click();await page.getByRole('heading',{name:'波次管理',exact:true}).waitFor();await page.goto(url);await ready();}else{await page.keyboard.press('Escape');}}
 await page.locator('.bd-reminders').getByRole('button',{name:'查看全部',exact:false}).click();await page.getByRole('dialog').getByRole('button',{name:'下一页',exact:true}).click();await page.getByRole('dialog').getByText(/第 2/).waitFor();await page.getByRole('dialog').locator('.bd-reminder-list button').first().click();await page.getByRole('dialog').getByRole('heading',{name:'业务提醒详情',exact:true}).waitFor();await page.getByRole('dialog').locator('.bd-detail-note').waitFor();assert.equal(await page.getByRole('dialog').count(),1);await capture(page,`${mode}-reminder`);await page.keyboard.press('Escape');
 await page.getByLabel('学段',{exact:true}).selectOption('初中');await page.getByLabel('年级',{exact:true}).selectOption('七年级');await page.getByLabel('学校',{exact:true}).selectOption(f.schools[0]);await page.getByLabel('波次',{exact:true}).selectOption(f.waves[1]);await page.getByLabel('指标主题',{exact:true}).selectOption({index:1});await page.getByRole('button',{name:'查询',exact:true}).click();await ready();assert.match(await page.locator('.metric').first().innerText(),/6/);assert.equal(await page.locator('.bd-trend circle').count(),2);await capture(page,`${mode}-filtered`);
 await page.getByRole('button',{name:'重置',exact:true}).click();await ready();await page.getByLabel('学校',{exact:true}).selectOption(f.schools[7]);await page.getByRole('button',{name:'查询',exact:true}).click();await ready();await page.getByText('暂无足够样本的学校',{exact:true}).waitFor();await capture(page,`${mode}-low-sample`);
 await page.getByRole('button',{name:'重置',exact:true}).click();await ready();await page.getByLabel('全局搜索学校',{exact:true}).fill('不存在的学校xyz');await page.getByLabel('全局搜索学校',{exact:true}).press('Enter');await ready();assert.match(await page.locator('.metric').first().innerText(),/0/);await capture(page,`${mode}-empty`);
 await page.getByRole('button',{name:'重置',exact:true}).click();await ready();assert.equal(await page.getByLabel('全局搜索学校',{exact:true}).inputValue(),'');await page.route('**/api/v1/bureau-dashboard?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'驾驶舱服务暂不可用，请重试'})}));await page.getByLabel('刷新驾驶舱',{exact:true}).click();await page.getByRole('alert').filter({hasText:'驾驶舱服务暂不可用'}).waitFor();await capture(page,`${mode}-error`);await page.unroute('**/api/v1/bureau-dashboard?*');await page.getByRole('button',{name:'重试',exact:true}).click();await ready();
 await page.getByLabel('波次',{exact:true}).selectOption(f.waves[4]);await page.getByRole('button',{name:'查询',exact:true}).click();await ready();assert.equal(await page.locator('.bd-trend circle').count(),6);await page.getByRole('button',{name:'主题 1/2',exact:true}).click();assert.equal(await page.locator('.bd-trend circle').count(),2);assert.equal(await page.locator('.bd-heat tbody tr').count(),2);await page.getByText('至少3个维度才构成雷达',{exact:true}).waitFor();await capture(page,`${mode}-dynamic-themes`);
 await page.getByLabel('指标主题',{exact:true}).selectOption('t7');await page.getByRole('button',{name:'查询',exact:true}).click();await ready();assert.equal(await page.locator('.bd-trend circle').count(),1);await page.getByRole('button',{name:'主题 1/2',exact:true}).click();assert.equal(await page.locator('.bd-trend circle').count(),1);
 assert.deepEqual(errors,[]);checks.push({mode,passed:true,interactions:['五筛选/重置/学校搜索/刷新','近2和4次趋势/学校分页键盘详情/学段重算/雷达对照/热力图','风险学校班级/排序/分页/详情','地图未接入/真实分布','CSV/HTML/既有报告下载','四类动态/分页/详情/波次跳转','全区提醒分页/详情单弹窗','低样本/无结果/503重试','动态八主题分页/单主题趋势/不足三轴提示']});await context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('bureau dashboard QA passed',JSON.stringify(checks));
}finally{await browser.close();for(const f of fixtures)cleanup(f);if(captchas.length)python(`from sqlalchemy import delete;from app.db import SessionLocal;from app.models import Captcha;db=SessionLocal();db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()`);}
