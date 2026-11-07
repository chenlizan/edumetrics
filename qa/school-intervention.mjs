import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw Error('前端调测只能使用5173端口');
// Browser plugin not available. Test real MySQL/API in isolated Chrome contexts.
const dir='docs/product-design/evidence/school-intervention';mkdirSync(dir,{recursive:true});
const py=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const f=JSON.parse(py(`
import json
from datetime import datetime
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,School,ClassRoom,Student,User,TeacherClass,Wave,WaveSchool,Assessment,InterventionCase,CaseEvent
from app.security import new_id
with SessionLocal() as db:
 rid,sid,other,uid,tid=[new_id() for _ in range(5)];account='schoolcaseqa_'+uid[:10]
 db.add(Region(id=rid,name='学校干预验收区'));db.flush()
 for ident,name in [(sid,'学校干预验收学校'),(other,'外校隔离学校')]:db.add(School(id=ident,region_id=rid,code=ident,name=name))
 db.flush();password=db.scalar(select(User.password_hash).where(User.account=='school_demo'))
 db.add_all([User(id=uid,region_id=rid,school_id=sid,account=account,password_hash=password,name='学校复核员',role='school'),User(id=tid,region_id=rid,school_id=sid,account=account+'_teacher',password_hash=password,name='支持教师',role='teacher')]);db.flush()
 classes=[];students=[];cases=[];waves=[]
 for i in range(3):
  cid=new_id();classes.append(cid);db.add(ClassRoom(id=cid,school_id=sid if i<2 else other,code=str(i),name=['一班','二班','外校班'][i],stage='初中' if i==0 else '高中',grade='七年级' if i==0 else '高一'));db.flush()
  if i<2:db.add(TeacherClass(user_id=tid,class_id=cid))
 for i in range(3):
  wid=new_id();waves.append(wid);db.add(Wave(id=wid,region_id=rid,code=wid,name=['2025年秋季监测','2026年春季监测','外校专属波次'][i],starts_at=datetime(2025+i,9 if i==0 else 3,1),legacy=False));db.flush();db.add(WaveSchool(wave_id=wid,school_id=sid if i<2 else other))
 for i in range(13):
  pid,caseid=new_id(),new_id();students.append(pid);cases.append(caseid);cls=classes[0 if i<6 else 1 if i<12 else 2]
  db.add(Student(id=pid,school_id=sid if i<12 else other,class_id=cls,student_no=f'SI{i:02}',name=f'支持学生{i:02}' if i<12 else '外校学生',risk='重点关注'));db.flush()
  status='待复核' if i<11 else '未制定';version=4 if i<11 else 1
  db.add(InterventionCase(id=caseid,student_id=pid,risk='高风险' if i%3==0 else '重点关注',kind='学习支持' if i%2==0 else '成长关怀',status=status,version=version,plan='每周面谈并核对课堂参与记录，结合教师观察持续跟踪。' if i<11 else '',owner='支持教师' if i<11 else '',due_date='2026-12-01' if i<11 else ''));db.flush()
  if i<11:
   for v,a in enumerate(['制定方案','开始跟踪','提交复核'],2):db.add(CaseEvent(id=new_id(),case_id=caseid,actor_id=tid,version=v,action=a,note='教师已留存支持过程与观察记录。'))
  for j,wid in enumerate(waves[:2]):
   value=0 if i==0 else None if i==1 else 62+i+j*4
   db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=value,dimensions=[value]*6,subjects=[value]*6))
 db.commit();print(json.dumps(dict(region=rid,school=sid,other=other,user=uid,teacher=tid,account=account,classes=classes,students=students,cases=cases,waves=waves)))
`));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}),captchas=[],checks=[];
async function login(account,width=1672){
 const ctx=await browser.newContext({viewport:{width,height:width===1672?941:900},acceptDownloads:true});
 const id=py('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import token_hash,new_id;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');captchas.push(id);
 const r=await ctx.request.post(base+'/api/v1/auth/login',{data:{account,password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(r.status(),200,await r.text());return {ctx,csrf:(await r.json()).csrfToken};
}
async function capture(p,name){await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});await p.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});}
async function get(ctx,path){const r=await ctx.request.get(base+'/api/v1'+path);assert.equal(r.status(),200,await r.text());return r.json();}
async function transition(session,path,action,version,note='已核对支持记录'){return session.ctx.request.post(base+'/api/v1'+path,{headers:{'X-CSRF-Token':session.csrf},data:{action,expectedVersion:version,note}});}
async function download(p,name,file){const [d]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name,exact:true}).click()]);await d.saveAs(`${dir}/${file}`);return readFileSync(`${dir}/${file}`,'utf8');}
try{
 const teacher=await login(f.account+'_teacher');let run=0;
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const session=await login(f.account,width),{ctx}=session,p=await ctx.newPage(),errors=[],id=f.cases[run++],route='/'+(mode==='live'?'?mode=live':'')+'#school/intervention';p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type())&&!/\b(404|409|503)\b/.test(m.text()))errors.push(m.text());});
  if(run===1){await p.goto(base+'/#school/overview');await p.locator('.so-todo tbody button').first().click();await p.getByRole('heading',{name:'待办事项详情',exact:true}).waitFor();const link=p.getByRole('link',{name:'进入业务页面处理'}),href=await link.getAttribute('href'),caseId=new URLSearchParams(href.split('#')[1].split('?')[1]).get('record');assert(f.cases.includes(caseId));await link.click();await p.locator('.if-object strong').waitFor();const linked=await get(ctx,'/school-intervention/cases/'+caseId);assert((await p.locator('.if-object strong').innerText()).includes(linked.case.name));}
  await p.goto(base+route+'?record='+id);await p.locator('.if-object strong').waitFor();
  assert.equal(await p.title(),'学生核心素养发展监测平台');assert.equal(await p.getByRole('heading',{name:'学校干预反馈闭环管理',exact:true}).count(),1);
  assert.match(await p.locator('.if-object strong').innerText(),new RegExp('支持学生0'+(run-1)));
  const opts=await get(ctx,'/school-intervention/options');assert.equal(opts.classes.length,2);assert.equal(opts.waves.length,2);
  const truth=await get(ctx,'/school-intervention');assert.equal(truth.total,12);assert.equal(truth.summary.classes,2);
  for(const path of ['/school-intervention/cases/'+f.cases[12],'/school-intervention?classId='+f.classes[2],'/school-intervention/cases/'+id+'?waveId='+f.waves[2],'/school-intervention/export.csv?selected='+f.cases[12]])assert.equal((await ctx.request.get(base+'/api/v1'+path)).status(),404);
  const initial=await get(ctx,'/school-intervention/cases/'+id);assert(initial.comparison.trend.every(r=>!('region' in r)&&r.school.count<=6),JSON.stringify(initial.comparison));
  const dims=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,metrics:document.querySelectorAll('.school-intervention>.metrics .metric').length,charts:document.querySelectorAll('.school-intervention svg.if-trend,.school-intervention svg.if-effect-chart').length,overlay:!!document.querySelector('vite-error-overlay'),broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length}));assert(dims.scroll<=width);assert.equal(dims.metrics,5);assert.equal(dims.charts,2);assert.equal(dims.overlay,false);assert.equal(dims.broken,0);
  await capture(p,`${mode}-${width}`);
  assert.equal(await p.getByRole('button',{name:'制定方案',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'填写效果评估',exact:true}).count(),0);
  await p.getByRole('button',{name:'查看详情',exact:true}).click();await p.getByRole('dialog').waitFor();assert.match(await p.getByRole('dialog').innerText(),/每周面谈/);await p.keyboard.press('Escape');
  await p.getByRole('button',{name:'完整数据',exact:true}).click();await p.getByRole('dialog').waitFor();assert.equal(await p.getByRole('dialog').locator('tbody tr').count(),6);await p.keyboard.press('Escape');
  await p.getByLabel('监测波次',{exact:true}).selectOption(f.waves[0]);await p.locator('.if-object strong').waitFor();await p.getByLabel('监测波次',{exact:true}).selectOption(f.waves[1]);await p.locator('.if-object strong').waitFor();
  // Real race against the legacy endpoint must not overwrite the newer version.
  await p.getByRole('button',{name:'记录行动',exact:true}).click();await p.getByLabel('处理说明',{exact:true}).fill('学校输入应保留');
  const v=(await get(ctx,'/school-intervention/cases/'+id)).case.version;
  assert.equal((await transition(teacher,'/cases/'+id+'/transition','记录行动',v,'教师补充了新观察')).status(),200);
  await p.getByRole('button',{name:'确认记录行动',exact:true}).click();await p.getByRole('alert').filter({hasText:'状态已变化'}).waitFor();assert.equal(await p.getByLabel('处理说明',{exact:true}).inputValue(),'学校输入应保留');await p.getByRole('button',{name:'刷新最新状态',exact:true}).click();await p.getByRole('status').filter({hasText:'已刷新最新状态'}).waitFor();assert.equal(await p.getByLabel('处理说明',{exact:true}).inputValue(),'学校输入应保留');await capture(p,`${mode}-${width}-conflict`);await p.getByRole('button',{name:'确认记录行动',exact:true}).click();await p.getByRole('dialog').waitFor({state:'hidden'});await p.locator('.if-object strong').waitFor();
  async function act(action){await p.getByRole('button',{name:action,exact:true}).click();await p.getByLabel('处理说明',{exact:true}).fill('学校已核对教师执行记录与学生反馈：'+action);await p.getByRole('button',{name:'确认'+action,exact:true}).click();await p.getByRole('dialog').waitFor({state:'hidden'});await p.locator('.if-object strong').waitFor();}
  await act('退回跟踪');let detail=await get(ctx,'/school-intervention/cases/'+id);assert.equal(detail.case.status,'跟踪中');
  assert.equal((await transition(teacher,'/cases/'+id+'/transition','提交复核',detail.case.version,'补充材料后再次提交')).status(),200);
  await p.getByRole('button',{name:'刷新详情',exact:true}).click();await p.getByRole('button',{name:'复核通过',exact:true}).waitFor();await act('复核通过');await act('结案');
  assert(await p.getByRole('button',{name:'记录行动',exact:true}).isDisabled());assert.match(await p.locator('.if-conclusion').innerText(),/学校已核对/);await capture(p,`${mode}-${width}-closed`);await p.locator('.si-guide').scrollIntoViewIfNeeded();await capture(p,`${mode}-${width}-bottom`);await p.evaluate(()=>window.scrollTo(0,0));
  // Two school requests with the same version: one commit, one conflict.
  if(run===1){const raceId=f.cases[8],version=(await get(ctx,'/school-intervention/cases/'+raceId)).case.version;const outcomes=await Promise.all([transition(session,'/school-intervention/cases/'+raceId+'/transition','记录行动',version),transition(session,'/school-intervention/cases/'+raceId+'/transition','记录行动',version)]);assert.deepEqual(outcomes.map(r=>r.status()).sort(),[200,409]);}
  await p.getByRole('button',{name:'下一页',exact:true}).click();await p.waitForFunction(()=>document.querySelectorAll('.if-roster tbody tr').length===4);await p.getByRole('button',{name:'上一页',exact:true}).click();await p.waitForFunction(()=>document.querySelectorAll('.if-roster tbody tr').length===8);
  await p.locator('.if-roster tbody input').first().check();const csv=await download(p,'导出勾选(1)',`${mode}-${width}.csv`);assert.equal(csv.trim().split('\n').length,2);assert(!csv.includes('外校学生'));
  const html=await download(p,'导出报告',`${mode}-${width}.html`);assert(html.includes('个案12项')&&!html.includes('外校学生'));
  async function query(){await Promise.all([p.waitForResponse(r=>r.url().includes('/school-intervention?')&&r.status()===200),p.getByRole('button',{name:'查询',exact:true}).click()]);await p.locator('.if-roster').waitFor();}
  await p.getByLabel('学段',{exact:true}).selectOption('初中');await p.getByLabel('年级',{exact:true}).selectOption('七年级');await p.getByLabel('班级',{exact:true}).selectOption(f.classes[0]);await query();assert.equal(await p.locator('.if-roster tbody tr').count(),6);
  await p.getByLabel('学段',{exact:true}).selectOption('高中');assert.equal(await p.getByLabel('年级',{exact:true}).inputValue(),'');assert.equal(await p.getByLabel('班级',{exact:true}).inputValue(),'');
  await p.getByRole('button',{name:'重置',exact:true}).click();await p.locator('.if-roster tbody tr').first().waitFor();
  await p.getByLabel('全局搜索预警对象',{exact:true}).fill('SI11');await p.getByLabel('全局搜索预警对象',{exact:true}).press('Enter');await p.waitForFunction(()=>document.querySelectorAll('.if-roster tbody tr').length===1);await p.getByText('教师尚未制定支持方案；学校可查看记录，待提交复核后处理。',{exact:true}).waitFor();await capture(p,`${mode}-${width}-unplanned`);
  await p.getByLabel('搜索姓名或学号',{exact:true}).fill('不存在的学生');await p.getByRole('button',{name:'搜索',exact:true}).click();await p.getByText('暂无符合条件的本校干预个案',{exact:true}).waitFor();await capture(p,`${mode}-${width}-empty`);
  await p.route('**/api/v1/school-intervention?*',r=>r.fulfill({status:503,json:{detail:'学校干预暂不可用，请重试'}}));await p.getByRole('button',{name:'重置',exact:true}).click();await p.getByRole('alert').filter({hasText:'学校干预暂不可用'}).waitFor();await capture(p,`${mode}-${width}-error`);await p.unroute('**/api/v1/school-intervention?*');await p.getByRole('button',{name:'重试',exact:true}).click();await p.locator('.if-roster tbody tr').first().waitFor();assert.equal(await p.getByLabel('全局搜索预警对象',{exact:true}).inputValue(),'');
  await p.goto(base+route+'?record='+f.cases[12]);await p.getByRole('alert').filter({hasText:'个案不存在或无权访问'}).waitFor();assert.equal(await p.locator('.if-object strong').count(),0);await p.locator('.if-roster tbody tr').first().getByRole('button',{name:'查看',exact:true}).click();await p.locator('.if-object strong').waitFor();
  assert.deepEqual(errors,[]);checks.push({mode,width,dims,passed:true,interactions:['本校范围/越权/有效及无效深链接','筛选联动/姓名学号搜索/分页/重置','详情/波次/方案/完整测评','409保留输入/旧接口版本互通','退回/教师再次提交/通过/结案','真实并发版本保护','勾选CSV/全范围HTML','未制定/空态/503重试'],console:errors});await ctx.close();
 }
 writeFileSync(`${dir}/checks.json`,JSON.stringify(checks,null,2));console.log('School intervention QA passed',JSON.stringify(checks));
}finally{
 await browser.close();py(`
from sqlalchemy import delete,select
from app.db import SessionLocal
from app.models import Region,School,ClassRoom,Student,User,TeacherClass,Wave,WaveSchool,Assessment,InterventionCase,CaseEvent,AuditLog,SessionToken,LoginAttempt,Captcha
with SessionLocal() as db:
 db.execute(delete(CaseEvent).where(CaseEvent.case_id.in_(${JSON.stringify(f.cases)})));db.execute(delete(InterventionCase).where(InterventionCase.id.in_(${JSON.stringify(f.cases)})));db.execute(delete(Assessment).where(Assessment.student_id.in_(${JSON.stringify(f.students)})));db.execute(delete(TeacherClass).where(TeacherClass.user_id=='${f.teacher}'));db.execute(delete(Student).where(Student.id.in_(${JSON.stringify(f.students)})));db.execute(delete(ClassRoom).where(ClassRoom.id.in_(${JSON.stringify(f.classes)})));db.execute(delete(WaveSchool).where(WaveSchool.wave_id.in_(${JSON.stringify(f.waves)})));db.execute(delete(Wave).where(Wave.id.in_(${JSON.stringify(f.waves)})));db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(['${f.user}','${f.teacher}'])));db.execute(delete(SessionToken).where(SessionToken.user_id.in_(['${f.user}','${f.teacher}'])));db.execute(delete(LoginAttempt).where(LoginAttempt.account.in_(['${f.account}','${f.account}_teacher'])));db.execute(delete(User).where(User.id.in_(['${f.user}','${f.teacher}'])));db.execute(delete(School).where(School.region_id=='${f.region}'));db.execute(delete(Region).where(Region.id=='${f.region}'));db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()
 `);
}
