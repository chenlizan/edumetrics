import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';

const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const evidence='docs/product-design/evidence/school-student-archives';mkdirSync(evidence,{recursive:true});
const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const fixture=JSON.parse(python(`
from datetime import datetime
import json
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,Student,Wave,Assessment
from app.security import new_id
with SessionLocal() as db:
 rid,sid,other_sid,uid=new_id(),new_id(),new_id(),new_id();account='archiveqa_'+uid[:12]
 db.add(Region(id=rid,name='学生档案验收区'));db.flush()
 db.add_all([School(id=sid,region_id=rid,code=sid,name='学生档案验收学校',stage='九年一贯制'),School(id=other_sid,region_id=rid,code=other_sid,name='档案范围外学校',stage='高中')]);db.flush()
 demo=db.scalar(select(User).where(User.account=='school_demo'));db.add(User(id=uid,region_id=rid,school_id=sid,account=account,password_hash=demo.password_hash,name='档案验收员',role='school'));db.flush()
 waves=[]
 for n,starts in enumerate([datetime(2025,9,1),datetime(2026,3,1)]):
  wid=new_id();waves.append(wid);db.add(Wave(id=wid,region_id=rid,code=wid,name=['2025年秋季监测','2026年春季监测'][n],starts_at=starts,legacy=False));db.flush()
 cls=[];students=[]
 for i,(name,grade) in enumerate([('七年级一班','七年级'),('七年级二班','七年级'),('八年级一班','八年级')]):
  cid=new_id();cls.append(cid);db.add(ClassRoom(id=cid,school_id=sid,code=str(i),name=name,grade=grade,stage='初中'));db.flush()
  for k in range(2):
   pid=new_id();students.append(pid);risk='重点关注' if i==0 and k==0 else '正常';db.add(Student(id=pid,school_id=sid,class_id=cid,student_no=f'SA{i}{k}',name=f'档案学生{i}{k}',risk=risk));db.flush()
   for n,wid in enumerate(waves):
    score=70+i*5+k+n*3;db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=score,dimensions=[score+d for d in range(6)],subjects=[score]*6))
 db.add(ClassRoom(id='outside-archive-class',school_id=other_sid,code='O1',name='外校一班',grade='高一',stage='高中'));db.flush();db.add(Student(id='outside-archive-student',school_id=other_sid,class_id='outside-archive-class',student_no='OUT-SA',name='外校学生'))
 db.commit();print(json.dumps(dict(region=rid,school=sid,otherSchool=other_sid,user=uid,account=account,students=students,waves=waves)))
`));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[],captchas=[];
function challenge(){const id=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import token_hash,new_id;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');captchas.push(id);return id;}
async function login(mode,width){
 const context=await browser.newContext({viewport:{width,height:width===1672?941:900}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))errors.push(m.text())});
 const id=challenge();await page.route('**/api/v1/auth/captcha',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({challengeId:id,image:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="146" height="48"><text x="17" y="34" font-size="27">ABCDE</text></svg>'})}));
 await page.goto(base+(mode==='live'?'/?mode=live':'/')+'#login');await page.getByLabel('账号/手机号').fill(fixture.account);await page.getByLabel('密码',{exact:true}).fill('DemoPass123!');await page.getByLabel('验证码',{exact:true}).fill('ABCDE');await page.getByRole('button',{name:'登录系统'}).click();await page.locator('.app-header').waitFor();return {context,page,errors};
}
try{
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const s=await login(mode,width),p=s.page;p.setDefaultTimeout(12000);await p.goto(base+(mode==='live'?'/?mode=live':'')+'#school/students');
  await p.getByRole('heading',{name:'学校学生成长档案',exact:true}).waitFor();await p.locator('.archive-roster tbody tr').first().waitFor();
  const api=await s.context.request.get(base+'/api/v1/student-archives');assert.equal(api.status(),200);const truth=await api.json();assert.equal(truth.total,6);assert.equal(truth.summary.attention,1);
  const options=await s.context.request.get(base+'/api/v1/student-archives/options');assert.deepEqual((await options.json()).schools,[{id:fixture.school,name:'学生档案验收学校'}]);
  assert.equal((await s.context.request.get(base+'/api/v1/student-archives/outside-archive-student')).status(),404);
  await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.complete?Promise.resolve():new Promise(resolve=>{i.onload=i.onerror=()=>resolve(null)})));});
  const dims=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,metrics:document.querySelectorAll('.student-archives>.metrics .metric').length,rows:document.querySelectorAll('.archive-roster tbody tr').length,overlay:!!document.querySelector('vite-error-overlay'),broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length}));assert(dims.scroll<=width,JSON.stringify(dims));assert.equal(dims.metrics,5);assert.equal(dims.overlay,false);assert.equal(dims.broken,0);await p.screenshot({path:`${evidence}/${mode}-${width}.png`,fullPage:false});
  await p.locator('.archive-roster tbody tr').first().click();await p.getByRole('heading',{name:'学生档案详情',exact:true}).waitFor();await p.getByText('学校平均',{exact:true}).waitFor();await p.screenshot({path:`${evidence}/${mode}-${width}-detail.png`,fullPage:false});
  await p.getByRole('button',{name:'查看完整档案',exact:true}).click();await p.getByRole('heading',{name:/完整成长档案/}).waitFor();await p.getByText('监测历史',{exact:true}).waitFor();await p.keyboard.press('Escape');
  await p.getByLabel('年级',{exact:true}).selectOption('七年级');await p.getByRole('button',{name:'查询',exact:true}).click();await p.locator('.archive-roster tbody tr').first().waitFor();assert.equal(await p.locator('.archive-roster tbody tr').count(),4);await p.getByRole('button',{name:'重置',exact:true}).click();await p.locator('.archive-roster tbody tr').first().waitFor();
  await p.getByLabel('全局搜索学生',{exact:true}).fill('档案学生1');await p.getByLabel('全局搜索学生',{exact:true}).press('Enter');await p.locator('.archive-roster tbody tr').first().waitFor();assert.equal(await p.locator('.archive-roster tbody tr').count(),2);await p.getByRole('button',{name:'重置',exact:true}).click();await p.locator('.archive-roster tbody tr').first().waitFor();assert.deepEqual(s.errors,[]);checks.push({mode,width,dims,interactions:['学校范围与越权','学生详情与学校平均','完整档案弹窗','年级筛选','全局搜索','重置']});await s.context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('School student archives QA passed',JSON.stringify(checks));
}finally{await browser.close();python(`
from sqlalchemy import delete
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,Student,Wave,Assessment,AuditLog,SessionToken,LoginAttempt,Captcha
with SessionLocal() as db:
 db.execute(delete(Assessment).where(Assessment.student_id.in_(${JSON.stringify(fixture.students)})));db.execute(delete(Student).where(Student.school_id.in_(['${fixture.school}','${fixture.otherSchool}'])));db.execute(delete(ClassRoom).where(ClassRoom.school_id.in_(['${fixture.school}','${fixture.otherSchool}'])));db.execute(delete(Wave).where(Wave.region_id=='${fixture.region}'));db.execute(delete(AuditLog).where(AuditLog.actor_id=='${fixture.user}'));db.execute(delete(SessionToken).where(SessionToken.user_id=='${fixture.user}'));db.execute(delete(LoginAttempt).where(LoginAttempt.account=='${fixture.account}'));db.execute(delete(User).where(User.id=='${fixture.user}'));db.execute(delete(School).where(School.region_id=='${fixture.region}'));db.execute(delete(Region).where(Region.id=='${fixture.region}'));db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()
`) }
