import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
// Browser plugin not available. Isolated Chrome contexts and owned MySQL fixtures.
const evidence='docs/product-design/evidence/school-reports';mkdirSync(evidence,{recursive:true});
const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const f=JSON.parse(python(`
import json
from datetime import datetime
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,Student,Wave,WaveSchool,Assessment,InterventionCase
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
 for pid in students[:12]:db.add(InterventionCase(id=new_id(),student_id=pid,owner='验收班主任'))
 oc,ow=new_id(),new_id();db.add(ClassRoom(id=oc,school_id=other,code='other',name='外校班级',stage='初中',grade='七年级'));db.add(Wave(id=ow,region_id=rid,code=ow,name='外校专属波次',starts_at=datetime(2030,1,1),legacy=False));db.flush();db.add(WaveSchool(wave_id=ow,school_id=other))
 db.commit();print(json.dumps(dict(region=rid,school=sid,user=uid,bureau=buid,account=account,classes=classes,students=students,waves=waves,otherClass=oc,otherWave=ow)))
`));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[],captchas=[];
async function login(width,account=f.account){const context=await browser.newContext({viewport:{width,height:width===1672?941:900},acceptDownloads:true});const id=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import token_hash,new_id;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');captchas.push(id);const r=await context.request.post(base+'/api/v1/auth/login',{data:{account,password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(r.status(),200,await r.text());context.csrf=(await r.json()).csrfToken;return context;}
async function capture(p,name){await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});await p.screenshot({path:`${evidence}/${name}.png`,animations:'disabled',fullPage:false});}
async function download(p,button,name){const [file]=await Promise.all([p.waitForEvent('download'),button.click()]);await file.saveAs(`${evidence}/${name}`);return readFileSync(`${evidence}/${name}`,'utf8');}
try{
 const bureau=await login(1672,f.account+'_bureau');
 const setup=await login(1672);let oldId;
 for(let i=0;i<11;i++){
  const r=await setup.request.post(base+'/api/v1/school-analysis/reports',{headers:{'X-CSRF-Token':setup.csrf},data:{waveId:f.waves[1]}});assert.equal(r.status(),201,await r.text());oldId=(await r.json()).id;
 }
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const context=await login(width),p=await context.newPage(),errors=[];p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type())&&!/503|422/.test(m.text()))errors.push(m.text());});
  await p.goto(base+'/'+(mode==='live'?'?mode=live':'')+'#school/reports');
  const ready=()=>p.locator('.sr-paper').waitFor();await ready();
  assert.equal(await p.title(),'学生核心素养发展监测平台');assert.equal(await p.getByRole('heading',{name:'报表中心',exact:true}).count(),1);
  assert.equal((await context.request.get(base+'/api/v1/school-reports/'+oldId)).status(),200);
  const dims=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,overlay:!!document.querySelector('vite-error-overlay'),broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length}));assert(dims.scroll<=width);assert.equal(dims.overlay,false);assert.equal(dims.broken,0);
  await capture(p,`${mode}-${width}`);
  await p.getByRole('button',{name:'下一页',exact:true}).click();await ready();assert(await p.locator('.sr-report-list tbody tr').count()>0);await p.getByRole('button',{name:'上一页',exact:true}).click();await ready();
  await p.getByRole('button',{name:'生成报告',exact:true}).click();await p.getByLabel('学段',{exact:true}).waitFor();await capture(p,`${mode}-${width}-generate`);
  await p.getByLabel('学段',{exact:true}).selectOption('高中');await p.getByLabel('年级',{exact:true}).selectOption('高一');await p.getByLabel('班级范围',{exact:true}).selectOption(f.classes[12]);
  await p.getByRole('button',{name:'生成并保存',exact:true}).click();await p.getByRole('alert').filter({hasText:'没有有效成绩'}).waitFor();assert.equal(await p.getByLabel('班级范围',{exact:true}).inputValue(),f.classes[12]);
  await p.getByLabel('学段',{exact:true}).selectOption('');assert.equal(await p.getByLabel('年级',{exact:true}).inputValue(),'');assert.equal(await p.getByLabel('班级范围',{exact:true}).inputValue(),'');
  await p.getByLabel('班级范围',{exact:true}).selectOption(f.classes[11]);await p.getByRole('button',{name:'生成并保存',exact:true}).click();await p.getByRole('dialog').waitFor({state:'hidden'});await ready();assert.match(await p.locator('.sr-paper').innerText(),/低样本班/);assert.match(await p.locator('.sr-stats').innerText(),/—/);
  await p.getByRole('button',{name:'生成报告',exact:true}).click();await p.getByLabel('报告模板',{exact:true}).selectOption('school-intervention-report');await p.getByRole('button',{name:'生成并保存',exact:true}).click();await p.getByRole('dialog').waitFor({state:'hidden'});await ready();await p.locator('.sr-paper h2').filter({hasText:'学生干预跟进报告'}).waitFor();
  await capture(p,`${mode}-${width}-intervention`);
  const list=await(await context.request.get(base+'/api/v1/school-reports?kind=school-intervention-report')).json(),id=list.items[0].id;
  const saved=await(await context.request.get(base+'/api/v1/school-reports/'+id)).json();assert.equal(saved.snapshot.cases.length,12);
  const html=await download(p,p.getByRole('button',{name:'下载 HTML',exact:true}),`${mode}-${width}.html`);assert(html.includes('验收班主任')&&!html.includes('外校班级'));
  const csv=await download(p,p.getByRole('button',{name:'下载 CSV',exact:true}),`${mode}-${width}.csv`);assert.equal(csv.trim().split('\n').length,13);
  await p.evaluate(()=>{window.print=()=>{window.__printed=true;};});await p.getByRole('button',{name:'打印',exact:true}).click();assert.equal(await p.evaluate(()=>window.__printed),true);
  await p.emulateMedia({media:'print'});assert.equal(await p.locator('.app-header').isVisible(),false);assert.equal(await p.locator('.sr-library').isVisible(),false);assert.equal(await p.locator('.sr-paper').isVisible(),true);await capture(p,`${mode}-${width}-print`);await p.pdf({path:`${evidence}/${mode}-${width}-print.pdf`,format:'A4',printBackground:true});await p.emulateMedia({media:'screen'});
  await p.getByLabel('报告类型',{exact:true}).selectOption('school-intervention-report');await p.getByRole('button',{name:'查询',exact:true}).click();await ready();assert.equal(await p.locator('.sr-report-list tbody tr').count(),mode==='prototype'?(width===1672?1:2):(width===1672?3:4));
  await p.getByLabel('搜索报告标题',{exact:true}).fill('不存在');await p.getByRole('button',{name:'查询',exact:true}).click();await p.getByText('暂无符合条件的报告，请调整查询或生成报告。',{exact:true}).waitFor();await capture(p,`${mode}-${width}-empty`);
  await p.route('**/api/v1/school-reports?*',r=>r.fulfill({status:503,json:{detail:'报告服务暂不可用'}}));await p.getByRole('button',{name:'重置',exact:true}).click();await p.getByRole('alert').filter({hasText:'报告服务暂不可用'}).waitFor();await capture(p,`${mode}-${width}-error`);await p.unroute('**/api/v1/school-reports?*');await p.getByRole('button',{name:'重试',exact:true}).click();await ready();
  if(mode==='prototype'&&width===1672){
   python(`from app.db import SessionLocal;from app.models import InterventionCase;from sqlalchemy import select;db=SessionLocal();r=db.scalar(select(InterventionCase).where(InterventionCase.student_id=='${f.students[0]}'));r.owner='变更负责人';db.commit()`);
   assert.deepEqual(await(await context.request.get(base+'/api/v1/school-reports/'+id)).json(),saved);
   assert.equal((await bureau.request.get(base+'/api/v1/analysis/reports/'+id+'/export.html')).status(),404);
   const feed=await(await bureau.request.get(base+'/api/v1/bureau-dashboard/activity?category=评价报告')).json();assert.equal(feed.total,0);
   assert.equal((await context.request.post(base+'/api/v1/school-reports',{headers:{'X-CSRF-Token':context.csrf},data:{kind:'school-intervention-report',intervention:{classId:f.otherClass}}})).status(),404);
  }
  await p.route('**/api/v1/school-reports/options',r=>r.fulfill({status:503,json:{detail:'报告选项暂不可用'}}));await p.getByRole('button',{name:'生成报告',exact:true}).click();await p.getByRole('alert').filter({hasText:'报告选项暂不可用'}).waitFor();await p.unroute('**/api/v1/school-reports/options');await p.getByRole('button',{name:'重试',exact:true}).click();await p.getByLabel('报告模板',{exact:true}).waitFor();await p.keyboard.press('Escape');await p.getByRole('dialog').waitFor({state:'hidden'});
  const second=p.locator('.sr-report-list tbody tr').nth(1).getByRole('button');await p.route(/\/api\/v1\/school-reports\/[^/?]+$/,r=>r.fulfill({status:503,json:{detail:'报告预览暂不可用'}}));await second.click();await p.getByRole('alert').filter({hasText:'报告预览暂不可用'}).waitFor();assert.equal(await p.locator('.sr-paper').count(),0);await p.unroute(/\/api\/v1\/school-reports\/[^/?]+$/);const previewResponse=p.waitForResponse(r=>/\/api\/v1\/school-reports\/[^/?]+$/.test(r.url())&&r.status()===200);await p.locator('.sr-preview').getByRole('button',{name:'重试',exact:true}).click();await previewResponse;await ready();
  assert.deepEqual(errors,[]);checks.push({mode,width,dims,passed:true,console:errors,interactions:['旧分析历史互通/双模板生成/低样本/422保留表单','分页/类型/标题/空态','HTML/CSV/打印正文及PDF证据','503重试','快照不变/本校班级和教育局隔离']});await context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('School reports QA passed',JSON.stringify(checks));
}finally{await browser.close();python(`
from sqlalchemy import delete,select
from app.db import SessionLocal
from app.models import InterventionCase,AnalysisReport,Assessment,WaveSchool,Wave,Student,ClassRoom,AuditLog,SessionToken,LoginAttempt,User,School,Region,Captcha
with SessionLocal() as db:
 db.execute(delete(InterventionCase).where(InterventionCase.student_id.in_(${JSON.stringify(f.students)})));db.execute(delete(AnalysisReport).where(AnalysisReport.region_id=='${f.region}'));db.execute(delete(Assessment).where(Assessment.student_id.in_(${JSON.stringify(f.students)})));db.execute(delete(WaveSchool).where(WaveSchool.wave_id.in_(select(Wave.id).where(Wave.region_id=='${f.region}'))));db.execute(delete(Wave).where(Wave.region_id=='${f.region}'));db.execute(delete(Student).where(Student.school_id=='${f.school}'));db.execute(delete(ClassRoom).where(ClassRoom.school_id.in_(select(School.id).where(School.region_id=='${f.region}'))));db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(['${f.user}','${f.bureau}'])));db.execute(delete(SessionToken).where(SessionToken.user_id.in_(['${f.user}','${f.bureau}'])));db.execute(delete(LoginAttempt).where(LoginAttempt.account.in_(['${f.account}','${f.account}_bureau'])));db.execute(delete(User).where(User.id.in_(['${f.user}','${f.bureau}'])));db.execute(delete(School).where(School.region_id=='${f.region}'));db.execute(delete(Region).where(Region.id=='${f.region}'));db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()
`)}
