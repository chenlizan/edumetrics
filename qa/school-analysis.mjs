import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
// Browser plugin not available. Isolated Chrome contexts and owned MySQL fixtures.
const evidence='docs/product-design/evidence/school-analysis';mkdirSync(evidence,{recursive:true});
const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const f=JSON.parse(python(`
import json
from datetime import datetime
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,Student,Wave,WaveSchool,Assessment
from app.security import new_id
with SessionLocal() as db:
 rid,sid,uid,other,buid=new_id(),new_id(),new_id(),new_id(),new_id();account='analysisqa_'+uid[:12]
 db.add(Region(id=rid,name='学校分析验收区'));db.flush()
 db.add_all([School(id=sid,region_id=rid,code=sid,name='学校分析验收学校'),School(id=other,region_id=rid,code=other,name='隔离学校')]);db.flush()
 demo=db.scalar(select(User).where(User.account=='school_demo'));db.add(User(id=uid,region_id=rid,school_id=sid,account=account,password_hash=demo.password_hash,name='分析验收员',role='school'));db.add(User(id=buid,region_id=rid,account=account+'_bureau',password_hash=demo.password_hash,name='区域隔离验收员',role='bureau'));db.flush()
 waves=[];classes=[];students=[]
 for i in range(2):
  wid=new_id();waves.append(wid);db.add(Wave(id=wid,region_id=rid,code=wid,name=['2025年秋季监测','2026年春季监测'][i],starts_at=datetime(2025+i,3 if i else 9,1),legacy=False));db.flush();db.add(WaveSchool(wave_id=wid,school_id=sid))
 for i in range(13):
  cid=new_id();classes.append(cid);db.add(ClassRoom(id=cid,school_id=sid,code=str(i),name='空班' if i==12 else '低样本班' if i==11 else f'{i+1:02}班',stage='初中' if i<8 else '高中',grade='七年级' if i<8 else '高一'));db.flush()
  for k in range(0 if i==12 else 2 if i==11 else 6):
   pid=new_id();students.append(pid);db.add(Student(id=pid,school_id=sid,class_id=cid,student_no=f'S{i}-{k}',name=f'验收学生{i}-{k}',risk='重点关注' if k==0 else '正常'));db.flush()
   for n,wid in enumerate(waves):
    value=0 if i==0 and k==0 else None if i==1 and k==0 else 62+i*2+k+n*3
    db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=value,dimensions=[value]*6,subjects=[value]*6))
 oc,ow=new_id(),new_id();db.add(ClassRoom(id=oc,school_id=other,code='other',name='外校班级',stage='初中',grade='七年级'));db.add(Wave(id=ow,region_id=rid,code=ow,name='外校专属波次',starts_at=datetime(2030,1,1),legacy=False));db.flush();db.add(WaveSchool(wave_id=ow,school_id=other))
 db.commit();print(json.dumps(dict(region=rid,school=sid,user=uid,bureau=buid,account=account,classes=classes,students=students,waves=waves,otherClass=oc,otherWave=ow)))
`));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[],captchas=[];
async function login(width,account=f.account){const context=await browser.newContext({viewport:{width,height:width===1672?941:900},acceptDownloads:true});const id=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import token_hash,new_id;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');captchas.push(id);const r=await context.request.post(base+'/api/v1/auth/login',{data:{account,password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(r.status(),200,await r.text());return context;}
async function capture(p,name){await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});await p.screenshot({path:`${evidence}/${name}.png`,animations:'disabled',fullPage:false});}
async function download(p,button,name){const [file]=await Promise.all([p.waitForEvent('download'),button.click()]);await file.saveAs(`${evidence}/${name}`);return readFileSync(`${evidence}/${name}`,'utf8');}
try{
 const bureau=await login(1672,f.account+'_bureau');
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const context=await login(width),p=await context.newPage(),errors=[];p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type())&&!m.text().includes('503'))errors.push(m.text());});
  await p.goto(base+'/'+(mode==='live'?'?mode=live':'')+'#school/analysis');
  const ready=()=>p.locator('.ae-school-table tbody tr').first().waitFor();await ready();
  assert.equal(await p.title(),'学生核心素养发展监测平台');assert.equal(await p.getByRole('heading',{name:'分析评价中心',exact:true}).count(),1);
  const truth=await(await context.request.get(base+'/api/v1/school-analysis')).json();assert.equal(truth.summary.classes,13);assert.equal(truth.summary.students,68);assert.equal(truth.summary.count,67);assert.equal(truth.summary.pairs,67);assert.equal(truth.previousWave.id,f.waves[0]);
  assert.equal((await context.request.get(base+'/api/v1/school-analysis?classId='+f.otherClass)).status(),404);assert.equal((await context.request.get(base+'/api/v1/school-analysis?waveId='+f.otherWave)).status(),404);
  await capture(p,`${mode}-${width}`);
  const dims=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,charts:document.querySelectorAll('.ae-charts svg.ae-chart').length,metrics:document.querySelectorAll('.school-analysis>.metrics .metric').length,overlay:!!document.querySelector('vite-error-overlay'),broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length}));assert.equal(dims.metrics,5);assert.equal(dims.charts,3);assert(dims.scroll<=width);assert.equal(dims.overlay,false);assert.equal(dims.broken,0);
  await p.getByRole('button',{name:'下一页',exact:true}).click();assert.equal(await p.locator('.ae-school-table tbody tr').count(),3);await p.getByRole('button',{name:'上一页',exact:true}).click();
  await p.getByRole('button',{name:'查看更多',exact:true}).click();await p.getByRole('dialog').waitFor();assert.equal(await p.getByRole('dialog').locator('tbody tr').count(),13);await p.keyboard.press('Escape');
  await p.getByRole('button',{name:'查看报告',exact:true}).first().click();await p.getByRole('dialog').waitFor();assert.match(await p.getByRole('dialog').innerText(),/尚未保存/);await p.keyboard.press('Escape');
  await p.getByRole('tab',{name:'班级对比分析',exact:true}).click();await p.getByLabel('添加对比班级').selectOption(f.classes[0]);await p.getByLabel('添加对比班级').selectOption(f.classes[1]);assert.equal(await p.locator('.ae-bottom tbody tr').count(),2);await capture(p,`${mode}-${width}-compare`);
  await p.getByRole('tab',{name:'群体差异分析',exact:true}).click();await p.getByLabel('分布分组').selectOption('stage');assert.equal(await p.locator('.ae-bottom tbody tr').count(),3);
  await p.getByRole('tab',{name:'配对变化',exact:true}).click();await p.getByText(/正式增值模型尚未配置/).waitFor();
  await p.getByRole('tab',{name:'学校分析报告',exact:true}).click();await p.getByLabel('全局搜索班级',{exact:true}).fill('低样本班');await p.getByLabel('全局搜索班级',{exact:true}).press('Enter');assert.equal(await p.locator('.ae-school-table tbody tr').count(),1);assert.match(await p.locator('.ae-school-table tbody tr').innerText(),/—/);
  await p.getByLabel('搜索班级名称',{exact:true}).fill('不存在的班级');await p.getByText('没有符合条件的班级',{exact:true}).waitFor();await p.getByLabel('搜索班级名称',{exact:true}).fill('');
  const csv=await download(p,p.getByRole('button',{name:'导出分析',exact:true}),`${mode}-${width}.csv`);assert.equal(csv.trim().split('\n').length,14);assert(csv.includes('空班')&&!csv.includes('外校班级'));
  const svg=await download(p,p.getByRole('button',{name:'下载图表',exact:true}),`${mode}-${width}.svg`);assert(svg.includes('学校分析验收学校')&&svg.includes('配对变化'));
  await p.getByRole('button',{name:'一键生成报告',exact:true}).click();await p.getByRole('heading',{name:'已保存的学校分析报告',exact:true}).waitFor();await capture(p,`${mode}-${width}-report`);
  if(mode==='prototype'&&width===1672){const reports=await(await context.request.get(base+'/api/v1/school-analysis/reports')).json();const id=reports.items[0].id;const feed=await(await bureau.request.get(base+'/api/v1/bureau-dashboard/activity?category=评价报告')).json();assert.equal(feed.total,0);assert.equal((await bureau.request.get(base+'/api/v1/bureau-dashboard/activity/report/'+id)).status(),404);assert.equal((await bureau.request.get(base+'/api/v1/analysis/reports/'+id+'/export.html')).status(),404);}
  const html=await download(p,p.getByRole('button',{name:'下载报告 HTML',exact:true}),`${mode}-${width}.html`);assert(html.includes('学校分析验收学校')&&html.includes('非正式签发报告')&&!html.includes('外校班级'));
  await p.getByRole('button',{name:'返回报告历史',exact:true}).click();await p.locator('.ae-report-list>button').first().click();await p.getByRole('heading',{name:'已保存的学校分析报告',exact:true}).waitFor();await p.keyboard.press('Escape');
  const query=async()=>{await Promise.all([p.waitForResponse(r=>r.url().includes('/school-analysis?')&&r.status()===200),p.getByRole('button',{name:'查询',exact:true}).click()]);await ready();};
  await p.getByLabel('学段',{exact:true}).selectOption('初中');await p.getByLabel('年级',{exact:true}).selectOption('七年级');await query();assert.equal(await p.locator('.ae-school-table tbody tr').count(),8);
  await p.getByLabel('班级范围',{exact:true}).selectOption(f.classes[0]);await p.getByLabel('指标主题',{exact:true}).selectOption('dimension-0');await query();assert.equal(await p.locator('.ae-school-table tbody tr').count(),1);
  await p.getByLabel('学段',{exact:true}).selectOption('高中');assert.equal(await p.getByLabel('年级',{exact:true}).inputValue(),'');assert.equal(await p.getByLabel('班级范围',{exact:true}).inputValue(),'');await p.getByLabel('班级范围',{exact:true}).selectOption(f.classes[12]);await query();assert(await p.getByRole('button',{name:'一键生成报告',exact:true}).isDisabled());await capture(p,`${mode}-${width}-empty-class`);
  await p.route('**/api/v1/school-analysis?*',r=>r.fulfill({status:503,json:{detail:'学校分析暂不可用，请重试'}}));await p.getByRole('button',{name:'重置',exact:true}).click();await p.getByRole('alert').filter({hasText:'学校分析暂不可用'}).waitFor();await capture(p,`${mode}-${width}-error`);await p.unroute('**/api/v1/school-analysis?*');await p.getByRole('button',{name:'重试',exact:true}).click();await ready();
  assert.equal(await p.getByLabel('全局搜索班级',{exact:true}).inputValue(),'');assert.deepEqual(errors,[]);
  checks.push({mode,width,dims,passed:true,interactions:['学校班级波次隔离/学校报告不混入教育局动态','分页/排名/详情','四标签/两班比较/学段年级分组','全局搜索/低样本/空搜索','CSV/SVG/生成报告/HTML/历史','筛选联动/主题/空班级','503重试/重置'],console:errors});await context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('School analysis QA passed',JSON.stringify(checks));
}finally{await browser.close();python(`
from sqlalchemy import delete,select
from app.db import SessionLocal
from app.models import AnalysisReport,Assessment,WaveSchool,Wave,Student,ClassRoom,AuditLog,SessionToken,LoginAttempt,User,School,Region,Captcha
with SessionLocal() as db:
 db.execute(delete(AnalysisReport).where(AnalysisReport.region_id=='${f.region}'));db.execute(delete(Assessment).where(Assessment.student_id.in_(${JSON.stringify(f.students)})));db.execute(delete(WaveSchool).where(WaveSchool.wave_id.in_(select(Wave.id).where(Wave.region_id=='${f.region}'))));db.execute(delete(Wave).where(Wave.region_id=='${f.region}'));db.execute(delete(Student).where(Student.school_id=='${f.school}'));db.execute(delete(ClassRoom).where(ClassRoom.school_id.in_(select(School.id).where(School.region_id=='${f.region}'))));db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(['${f.user}','${f.bureau}'])));db.execute(delete(SessionToken).where(SessionToken.user_id.in_(['${f.user}','${f.bureau}'])));db.execute(delete(LoginAttempt).where(LoginAttempt.account.in_(['${f.account}','${f.account}_bureau'])));db.execute(delete(User).where(User.id.in_(['${f.user}','${f.bureau}'])));db.execute(delete(School).where(School.region_id=='${f.region}'));db.execute(delete(Region).where(Region.id=='${f.region}'));db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()
`)}
