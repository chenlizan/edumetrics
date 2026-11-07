import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw Error('前端仅5173');
// Existing project E2E workflow: isolated Chrome contexts, owned MySQL fixtures.
// In-app preview is available but unauthenticated; E2E uses test-owned captcha challenges.
const evidence='docs/product-design/evidence/teacher-workbench';mkdirSync(evidence,{recursive:true});
const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const f=JSON.parse(python(`
import json
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,TeacherClass,Student,Assessment,Wave,WaveSchool,WaveStudent,Task,Submission,InterventionCase,CaseEvent,Thread,Message
from app.security import new_id
with SessionLocal() as db:
 rid,sid,uid,other,tid,suid=new_id(),new_id(),new_id(),new_id(),new_id(),new_id();account='teacherqa_'+uid[:12]
 db.add(Region(id=rid,name='教师工作台验收区'));db.flush();db.add_all([School(id=sid,region_id=rid,code=sid,name='教师工作台验收学校'),School(id=other,region_id=rid,code=other,name='隔离学校')]);db.flush()
 hashed=db.scalar(select(User.password_hash).where(User.account=='teacher_demo'))
 db.add_all([User(id=uid,region_id=rid,school_id=sid,account=account,password_hash=hashed,name='王老师',role='teacher'),User(id=tid,region_id=rid,school_id=sid,account=account+'_other',password_hash=hashed,name='另一位教师',role='teacher')]);db.flush()
 classes=[];students=[];own=[];waves=[];tasks=[];caseids=[]
 for i,count in enumerate([12,6,2,0,6]):
  cid=new_id();classes.append(cid);db.add(ClassRoom(id=cid,school_id=sid,code=str(i),name=['一班','二班','低样本班','空班','同校未授权班'][i],stage='高中',grade='高一'));db.flush()
  db.add(TeacherClass(user_id=uid if i<4 else tid,class_id=cid))
  for k in range(count):
   pid=new_id();students.append(pid)
   if i<4:own.append(pid)
   db.add(Student(id=pid,school_id=sid,class_id=cid,student_no=f'S{i}-{k:02}',name=f'学生{i}-{k:02}',gender='男' if k%2 else '女',risk='重点关注' if i==0 else '正常'))
 db.flush();db.add(User(id=suid,region_id=rid,school_id=sid,student_id=own[0],account=account+'_student',password_hash=hashed,name='学生0-00',role='student'));db.flush()
 for i in range(4):
  wid=new_id();waves.append(wid);db.add(Wave(id=wid,region_id=rid,code=wid,name=['2024年春季监测','2024年秋季监测','2025年春季监测','2026年秋季监测'][i],starts_at=datetime(2024 if i<2 else 2025 if i==2 else 2026,3 if i%2==0 else 9,1),legacy=False));db.flush();db.add(WaveSchool(wave_id=wid,school_id=sid))
  for k,pid in enumerate(students):
   db.add(WaveStudent(wave_id=wid,student_id=pid,school_id=sid,stage='高中'))
   score=0 if k==0 else None if k==1 else 55+k%10+i*5
   db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=score,dimensions=[None if score is None else max(0,min(100,score+(j-2)*3)) for j in range(6)],subjects=[score]*6))
 today=datetime.now(ZoneInfo('Asia/Shanghai')).date()
 for i in range(8):
  ident=new_id();caseids.append(ident);db.add(InterventionCase(id=ident,student_id=own[i],kind=['学业预警','心理关怀','行为表现','家庭支持'][i%4],note=f'真实跟进原因{i}，需要持续关注学生学习与生活状态。',status=['跟踪中','未制定','待复核'][i%3],owner='王老师',plan='已记录支持方案' if i%3!=1 else '',due_date=(today+timedelta(days=i-2)).isoformat()));db.flush();db.add(CaseEvent(id=new_id(),case_id=ident,actor_id=uid,action='记录行动',note='本次跟进记录',version=1))
 for i in range(8):
  ident=new_id();tasks.append(ident);db.add(Task(id=ident,region_id=rid,school_id=sid,class_id=classes[0],owner_id=uid,kind='work',name=f'班级工作事项{i+1}',note='工作说明：核对班级活动安排与执行记录。',status='待开始',due_date=(today+timedelta(days=i-3)).isoformat()))
 foreign_task=new_id();tasks.append(foreign_task);db.add(Task(id=foreign_task,region_id=rid,school_id=sid,class_id=classes[4],owner_id=tid,kind='work',name='同校未授权任务',due_date=today.isoformat()))
 thread,other_thread=new_id(),new_id();db.add_all([Thread(id=thread,student_id=own[0],teacher_id=uid),Thread(id=other_thread,student_id=own[1],teacher_id=tid)]);db.flush()
 for i in range(7):db.add(Message(id=new_id(),thread_id=thread,sender_id=suid,recipient_id=uid,body=f'学习反馈第{i+1}条：老师您好，希望一起讨论本周学习计划。',read_at=datetime.now() if i==6 else None))
 db.add(Message(id=new_id(),thread_id=other_thread,sender_id=suid,recipient_id=uid,body='其他教师会话不可见'))
 outside_class=new_id();db.add(ClassRoom(id=outside_class,school_id=other,code='other',name='外校班级',stage='高中',grade='高一'))
 otherwave=new_id();db.add(Wave(id=otherwave,region_id=rid,code=otherwave,name='未授权波次',starts_at=datetime(2030,1,1),legacy=False));db.flush();db.add(WaveSchool(wave_id=otherwave,school_id=other));db.commit()
 print(json.dumps(dict(region=rid,school=sid,user=uid,otherTeacher=tid,studentUser=suid,account=account,classes=classes,students=students,own=own,waves=waves,tasks=tasks,cases=caseids,threads=[thread,other_thread],outsideClass=outside_class,otherWave=otherwave)))
`));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}),captchas=[],checks=[];
async function login(width){const context=await browser.newContext({viewport:{width,height:width===1672?941:900}});const id=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');captchas.push(id);const r=await context.request.post(base+'/api/v1/auth/login',{data:{account:f.account,password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(r.status(),200,await r.text());return context;}
async function capture(p,name){await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});await p.screenshot({path:`${evidence}/${name}.png`,animations:'disabled',fullPage:false});}
try{
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const context=await login(width),p=await context.newPage(),errors=[];p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type())&&!m.text().includes('503'))errors.push(m.text());});
  const home=base+'/'+(mode==='live'?'?mode=live':'')+'#teacher/workbench';await p.goto(home);const ready=()=>p.locator('.teacher-workbench>.metrics').waitFor();await ready();
  assert.equal(await p.title(),'学生核心素养发展监测平台');assert.equal(await p.getByRole('heading',{name:'我的工作台',exact:true}).count(),1);
  const truth=await(await context.request.get(base+'/api/v1/teacher-workbench')).json();assert.equal(truth.summary.students,20);assert.equal(truth.summary.count,19);assert.equal(truth.summary.attention,12);assert.equal(truth.summary.unread,6);assert.equal(truth.cases.length,8);assert.equal(truth.trend.length,4);assert(!JSON.stringify(truth).includes('同校未授权'));assert(!JSON.stringify(truth).includes('其他教师会话不可见'));
  assert.equal((await context.request.get(base+'/api/v1/teacher-workbench?classId='+f.classes[4])).status(),404);assert.equal((await context.request.get(base+'/api/v1/teacher-workbench?classId='+f.outsideClass)).status(),404);assert.equal((await context.request.get(base+'/api/v1/teacher-workbench?waveId='+f.otherWave)).status(),404);
  await capture(p,`${mode}-${width}`);
  const dims=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,overlay:!!document.querySelector('vite-error-overlay'),metrics:document.querySelectorAll('.teacher-workbench>.metrics .metric').length,panels:document.querySelectorAll('.tw-top>.panel,.tw-bottom>.panel').length,quickBottom:document.querySelector('.tw-quick').getBoundingClientRect().bottom,paginationClipped:[...document.querySelectorAll('.tw-pager')].some(e=>e.getBoundingClientRect().bottom>e.closest('.panel').getBoundingClientRect().bottom-1)}));assert(dims.scroll<=width);assert(await p.locator('.bd-trend text[y="188"]').evaluateAll(es=>es.every(e=>{const r=e.getBoundingClientRect(),s=e.closest("svg").getBoundingClientRect();return r.left>=s.left&&r.right<=s.right;})));assert.equal(dims.broken,0);assert.equal(dims.overlay,false);assert.equal(dims.metrics,5);assert.equal(dims.panels,6);assert.equal(dims.paginationClipped,false,JSON.stringify(await p.locator('.tw-pager').evaluateAll(es=>es.map(e=>({panel:e.closest('.panel').className,bottom:e.getBoundingClientRect().bottom,panelBottom:e.closest('.panel').getBoundingClientRect().bottom})))));assert(dims.quickBottom<=(width===1672?941:900));
  await p.getByLabel('趋势范围',{exact:true}).selectOption('2');await p.getByRole('button',{name:'切换趋势主题',exact:true}).click();await p.getByLabel('趋势范围',{exact:true}).selectOption('4');await p.getByRole('button',{name:'切换趋势主题',exact:true}).click();
  await p.getByRole('button',{name:'关注下一页',exact:true}).click();assert.equal(await p.locator('.tw-attention tbody tr').count(),6);await p.getByRole('button',{name:'关注上一页',exact:true}).click();
  await p.getByRole('tablist',{name:'关注类型'}).getByRole('tab').nth(1).click();assert.equal(await p.locator('.tw-attention tbody tr').count(),2);await p.getByRole('tablist',{name:'关注类型'}).getByRole('tab').first().click();
  await p.getByLabel('全局搜索关注学生',{exact:true}).fill('S0-00');await p.getByLabel('全局搜索关注学生',{exact:true}).press('Enter');assert.equal(await p.locator('.tw-attention tbody tr').count(),1);await p.locator('.tw-attention tbody button').click();await p.getByRole('dialog').waitFor();assert.match(await p.getByRole('dialog').innerText(),/真实跟进原因0/);await capture(p,`${mode}-${width}-student`);await p.keyboard.press('Escape');await p.getByLabel('搜索关注学生',{exact:true}).fill('');
  await p.getByRole('button',{name:'个案下一页',exact:true}).click();assert.equal(await p.locator('.tw-cases tbody tr').count(),3);await p.locator('.tw-cases tbody button').first().click();await p.getByRole('dialog').waitFor();await p.keyboard.press('Escape');
  await p.getByRole('button',{name:'任务下一页',exact:true}).click();await p.locator('.tw-work-list>button').first().click();await p.getByRole('dialog').waitFor();await capture(p,`${mode}-${width}-task`);await p.keyboard.press('Escape');await p.getByRole('tablist',{name:'任务分类'}).getByRole('tab').nth(1).click();assert(await p.locator('.tw-work-list>button').count()>0);await p.getByRole('tab',{name:'通知',exact:true}).click();await p.getByText('正式通知尚未接入',{exact:false}).waitFor();await p.getByRole('tab',{name:'本周安排',exact:true}).click();
  await p.getByRole('button',{name:'消息下一页',exact:true}).click();assert.equal(await p.locator('.tw-message-list>button').count(),1);await p.locator('.tw-message-list>button').click();await p.getByRole('dialog').waitFor();assert.match(await p.getByRole('dialog').innerText(),/预览不会标记已读/);await p.keyboard.press('Escape');assert.equal((await(await context.request.get(base+'/api/v1/teacher-workbench')).json()).summary.unread,6);
  await p.getByRole('tablist',{name:'消息分类'}).getByRole('tab').last().click();await p.getByRole('button',{name:'消息下一页',exact:true}).click();assert.equal(await p.locator('.tw-message-list>button').count(),2);
  const query=async()=>{await Promise.all([p.waitForResponse(r=>r.url().includes('/teacher-workbench?')&&r.status()===200),p.getByRole('button',{name:'查询',exact:true}).click()]);await ready();};
  await p.getByLabel('班级范围',{exact:true}).selectOption(f.classes[2]);await query();await capture(p,`${mode}-${width}-low-sample`);assert.match(await p.locator('.metric').filter({hasText:'平均发展指数'}).innerText(),/—/);
  await p.getByLabel('班级范围',{exact:true}).selectOption(f.classes[3]);await query();assert.match(await p.locator('.metric').filter({hasText:'班级学生数'}).innerText(),/0/);await capture(p,`${mode}-${width}-empty`);
  await p.getByLabel('学年',{exact:true}).selectOption('2023-2024');assert.equal(await p.getByLabel('发展波次',{exact:true}).inputValue(),f.waves[0]);await query();
  await p.route('**/api/v1/teacher-workbench?*',r=>r.fulfill({status:503,json:{detail:'教师工作台暂不可用'}}));await p.getByRole('button',{name:'重置',exact:true}).click();await p.getByRole('alert').filter({hasText:'教师工作台暂不可用'}).waitFor();await capture(p,`${mode}-${width}-error`);await p.unroute('**/api/v1/teacher-workbench?*');await p.getByRole('button',{name:'重试',exact:true}).click();await ready();
  await p.getByRole('button',{name:'查看统计口径',exact:true}).click();await p.getByRole('dialog').waitFor();await p.keyboard.press('Escape');
  await p.locator('.tw-quick a').filter({hasText:'班级学生名单'}).click();await p.locator('.teacher-classes .tc-roster').waitFor();assert(p.url().endsWith('#teacher/classes'));await p.goto(home);await ready();
  await p.locator('.tw-quick a').filter({hasText:'班级数据填报'}).click();await p.getByRole('heading',{name:'数据填报',exact:true}).waitFor();await p.goto(home);await ready();assert.equal(await p.locator('.tw-quick button:disabled').count(),0);await p.locator('.tw-quick a').filter({hasText:'学生发展评价'}).click();await p.locator('.ae-school-table').waitFor();assert(p.url().endsWith('#teacher/analysis'));assert.equal(new URL(p.url()).search,mode==='live'?'?mode=live':'');
  assert.deepEqual(errors,[]);checks.push({mode,width,dims,passed:true,console:errors,interactions:['教师/班级/波次/会话隔离','五卡/六面板/快捷入口首屏','趋势2/4次/主题分页','关注主题/搜索/分页/详情','任务分类/分页/详情/通知边界','消息分页/完整预览不标已读','空班/低样本/学年联动/503重试','真实班级及填报入口']});await context.close();
 }
 const emptyContext=await login(1366),emptyPage=await emptyContext.newPage();
 python(`from app.db import SessionLocal;from app.models import TeacherClass;from sqlalchemy import delete;db=SessionLocal();db.execute(delete(TeacherClass).where(TeacherClass.user_id=='${f.user}'));db.commit()`);
 await emptyPage.goto(base+'/?mode=live#teacher/workbench');await emptyPage.locator('.teacher-workbench>.metrics').waitFor();assert.equal(await emptyPage.getByLabel('发展波次',{exact:true}).inputValue(),'');assert.equal(await emptyPage.locator('.tw-work-list>button').count(),0);assert.equal(await emptyPage.locator('.tw-message-list>button').count(),0);await capture(emptyPage,'no-assigned-class');
 const emptyTruth=await(await emptyContext.request.get(base+'/api/v1/teacher-workbench')).json();assert.equal(emptyTruth.summary.students,0);assert.equal(emptyTruth.summary.unread,0);assert.equal((await emptyContext.request.get(base+'/api/v1/teacher-workbench?classId='+f.classes[0])).status(),404);await emptyContext.close();checks.push({noAssignedClass:true,noWave:true,revocationClearsWorkAndMessages:true});
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('Teacher workbench QA passed',JSON.stringify(checks));
}finally{await browser.close();python(`
from sqlalchemy import delete,select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,TeacherClass,Student,Assessment,Wave,WaveSchool,WaveStudent,Task,Submission,InterventionCase,CaseEvent,Thread,Message,AuditLog,SessionToken,LoginAttempt,Captcha
with SessionLocal() as db:
 users=select(User.id).where(User.region_id=='${f.region}')
 db.execute(delete(Message).where(Message.thread_id.in_(${JSON.stringify(f.threads)})));db.execute(delete(Thread).where(Thread.id.in_(${JSON.stringify(f.threads)})));db.execute(delete(CaseEvent).where(CaseEvent.case_id.in_(${JSON.stringify(f.cases)})));db.execute(delete(InterventionCase).where(InterventionCase.id.in_(${JSON.stringify(f.cases)})));db.execute(delete(Submission).where(Submission.task_id.in_(${JSON.stringify(f.tasks)})));db.execute(delete(Task).where(Task.region_id=='${f.region}'));db.execute(delete(Assessment).where(Assessment.student_id.in_(${JSON.stringify(f.students)})));db.execute(delete(WaveStudent).where(WaveStudent.school_id=='${f.school}'));db.execute(delete(WaveSchool).where(WaveSchool.wave_id.in_(select(Wave.id).where(Wave.region_id=='${f.region}'))));db.execute(delete(Wave).where(Wave.region_id=='${f.region}'));db.execute(delete(TeacherClass).where(TeacherClass.user_id.in_(users)));db.execute(delete(SessionToken).where(SessionToken.user_id.in_(users)));db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(users)));db.execute(delete(LoginAttempt).where(LoginAttempt.account.like('${f.account}%')));db.execute(delete(User).where(User.region_id=='${f.region}'));db.execute(delete(Student).where(Student.school_id=='${f.school}'));db.execute(delete(ClassRoom).where(ClassRoom.school_id.in_(select(School.id).where(School.region_id=='${f.region}'))));db.execute(delete(School).where(School.region_id=='${f.region}'));db.execute(delete(Region).where(Region.id=='${f.region}'));db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()
`);}
