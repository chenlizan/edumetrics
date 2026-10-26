import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const evidence='docs/product-design/evidence/data-governance';mkdirSync(evidence,{recursive:true});
// Browser plugin is unavailable in this session. Reuse repository Playwright with isolated contexts.
// Real MySQL fixtures own an entire test region, so scanning/repair never touches business records.
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[],fixtures=[],captchas=[];
function python(code){return execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();}
function seed(){const f=JSON.parse(python(`
import json
from datetime import datetime
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,User,School,ClassRoom,Student,Wave,Assessment
from app.security import new_id
with SessionLocal() as db:
 rid=new_id();uid=new_id();sid=new_id();cid=new_id();wid=new_id();account='govqa_'+uid[:12]
 db.add(Region(id=rid,name='数据治理验收区'));db.flush()
 demo=db.scalar(select(User).where(User.account=='bureau_demo'))
 db.add(User(id=uid,account=account,password_hash=demo.password_hash,name='治理验收员',role='bureau',region_id=rid));db.flush()
 db.add(School(id=sid,region_id=rid,code=sid,name='治理验收学校',stage='初中'));db.flush()
 db.add(ClassRoom(id=cid,school_id=sid,code='C1',name='七年级一班',grade='七年级',stage='初中'))
 db.add(Wave(id=wid,region_id=rid,code=wid,name='2026年秋季验收波次',starts_at=datetime(2026,10,1)));db.flush()
 students=[]
 for i in range(12):
  pid=new_id();students.append(pid);db.add(Student(id=pid,school_id=sid,class_id=cid,student_no='S'+str(i),name=' 治理学生'+str(i)+' ' if i<9 else '治理学生'+str(i),gender='男',phone=None));db.flush()
  db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=0 if i==0 else 80,dimensions=[None,0,101 if i==0 else 80,70,80,90],subjects=[]))
 db.commit();print(json.dumps(dict(region=rid,user=uid,account=account,school=sid,cls=cid,wave=wid,students=students)))
`));fixtures.push(f);return f;}
async function session(account){const context=await browser.newContext({viewport:{width:1672,height:941},acceptDownloads:true});const id=python('from datetime import timedelta; from app.db import SessionLocal; from app.models import Captcha,utcnow; from app.security import token_hash,new_id; db=SessionLocal(); ident=new_id(); db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5))); db.commit(); print(ident)');captchas.push(id);const res=await context.request.post(base+'/api/v1/auth/login',{data:{account,password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(res.status(),200,await res.text());return {context,csrf:(await res.json()).csrfToken};}
function cleanup(f){python(`
from sqlalchemy import delete
from app.db import SessionLocal
from app.models import Region,User,School,ClassRoom,Student,Wave,Assessment,GovernanceRule,GovernanceRun,GovernanceIssue,GovernanceEvent,GovernanceRepair,AuditLog,SessionToken,LoginAttempt
with SessionLocal() as db:
 for m in [GovernanceRepair,GovernanceEvent,GovernanceIssue,GovernanceRun,GovernanceRule]:db.execute(delete(m).where(m.region_id=='${f.region}'))
 db.execute(delete(AuditLog).where(AuditLog.actor_id=='${f.user}'));db.execute(delete(SessionToken).where(SessionToken.user_id=='${f.user}'));db.execute(delete(LoginAttempt).where(LoginAttempt.account=='${f.account}'));db.execute(delete(User).where(User.id=='${f.user}'));db.execute(delete(Assessment).where(Assessment.student_id.in_(${JSON.stringify(f.students)})));db.execute(delete(Student).where(Student.school_id=='${f.school}'));db.execute(delete(ClassRoom).where(ClassRoom.id=='${f.cls}'));db.execute(delete(School).where(School.id=='${f.school}'));db.execute(delete(Wave).where(Wave.id=='${f.wave}'));db.execute(delete(Region).where(Region.id=='${f.region}'));db.commit()
`);}
async function capture(page,name){await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});await page.screenshot({path:`${evidence}/${name}.png`,fullPage:true,animations:'disabled'});}
async function download(page,name,file){const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name,exact:true}).click()]);await d.saveAs(`${evidence}/${file}`);return readFileSync(`${evidence}/${file}`,'utf8');}
try{for(const mode of ['prototype','live']){
 const f=seed(),{context,csrf}=await session(f.account);const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/409|503/.test(m.text()))errors.push(m.text());});
 const get=async path=>{const r=await context.request.get(base+'/api/v1/governance'+path);assert.equal(r.status(),200,await r.text());return r.json();};
 const post=(path,data)=>context.request.post(base+'/api/v1/governance'+path,{headers:{'X-CSRF-Token':csrf},data});
 const ready=()=>page.locator('.dg-metadata tbody tr').first().waitFor();
 const refresh=async()=>{await page.getByLabel('刷新治理数据',{exact:true}).click();await ready();};
 await page.goto(`${base}/${mode==='live'?'?mode=live':''}#bureau/governance`);await ready();assert.equal(await page.locator('.sidebar a.active').innerText(),'数据治理');
 await page.getByText('尚未保存检查记录',{exact:true}).waitFor();await capture(page,`${mode}-initial`);
 await page.getByRole('button',{name:'开始检查',exact:true}).click();await page.getByRole('button',{name:'重新检查',exact:true}).waitFor();assert.equal((await get('/overview')).runs[0].snapshot.issueCount,10);
 // Populate real successive snapshots, including no-op checks; never invent dates or rates.
 for(let i=0;i<3;i++){const d=await get('/overview');assert.equal((await post('/scans',{expectedRevision:d.revision})).status(),201);}
 await refresh();await page.getByLabel('关闭操作提示').click();
 for(const [width,height] of [[1672,941],[1366,900]]){await page.setViewportSize({width,height});await capture(page,`${mode}-${width}`);const dims=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,metrics:document.querySelectorAll('.data-governance>.metrics .metric').length,rows:document.querySelectorAll('.dg-metadata tbody tr').length,trend:document.querySelectorAll('.dg-trend g[role=button]').length}));assert(dims.scroll<=width,JSON.stringify(dims));assert.equal(dims.broken,0);assert.equal(dims.metrics,5);assert.equal(dims.rows,8);assert.equal(dims.trend,4);checks.push({mode,viewport:[width,height],dims});}
 if(process.env.GOVERNANCE_CAPTURE_ONLY==='1'){await context.close();continue;}
 await page.setViewportSize({width:1672,height:941});
 await page.locator('.dg-metadata').getByRole('button',{name:'下一页',exact:true}).click();await page.locator('.dg-metadata').getByText(/第 2/).waitFor();await page.locator('.dg-metadata').getByRole('button',{name:'详情',exact:true}).first().click();await page.getByRole('dialog').getByText('适用规则',{exact:true}).waitFor();await capture(page,`${mode}-metadata`);await page.keyboard.press('Escape');
 await page.getByLabel('搜索元数据',{exact:true}).fill('student.name');await page.locator('.dg-metadata tbody tr').first().waitFor();assert.equal(await page.locator('.dg-metadata tbody tr').count(),1);await page.getByLabel('搜索元数据',{exact:true}).fill('');
 await page.locator('.dg-issues').getByRole('button',{name:'下一页',exact:true}).click();await page.locator('.dg-issues').getByText(/第 2/).waitFor();await page.locator('.dg-issues').getByRole('button',{name:'上一页',exact:true}).click();
 await page.getByRole('button',{name:'新建规则',exact:true}).click();await page.getByLabel('规则名称').fill('联系电话完整性（验收）');await page.getByLabel('检查字段').selectOption('student.phone');await page.getByRole('button',{name:'确认保存',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});await ready();
 await page.getByRole('tab',{name:'口径管理',exact:true}).click();await page.getByRole('button',{name:'查看与管理质量规则',exact:true}).click();await page.getByLabel('搜索规则',{exact:true}).fill('联系电话完整性');await page.getByRole('dialog').getByRole('button',{name:'停用',exact:true}).click();await page.getByLabel('规则变更依据').fill('验收规则暂不启用');await page.getByRole('button',{name:'确认停用',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});await ready();
 assert.equal((await get('/rules')).items.find(r=>r.name==='联系电话完整性（验收）').enabled,false);
 await page.getByRole('tab',{name:'ID映射',exact:true}).click();await page.locator('.dg-map-line').first().getByRole('button',{name:'查看',exact:true}).click();await page.getByRole('dialog').getByLabel('搜索映射名称或标识').fill('治理学生0');await page.getByRole('dialog').locator('tbody tr').first().waitFor();assert.equal(await page.getByRole('dialog').locator('tbody tr').count(),1);await page.keyboard.press('Escape');
 await page.locator('.dg-audit tbody').getByRole('button',{name:'查看',exact:true}).first().click();await page.getByRole('dialog').getByText(/停用规则/).waitFor();await page.getByRole('dialog').getByRole('button',{name:'返回日志列表',exact:true}).click();await page.getByRole('dialog').locator('tbody tr').first().waitFor();await page.keyboard.press('Escape');
 await page.locator('.dg-quality').getByRole('button',{name:'查看详情',exact:false}).click();await page.getByRole('dialog').getByText('本次检查的规则快照',{exact:true}).waitFor();await page.keyboard.press('Escape');
 await page.getByLabel('搜索质量问题',{exact:true}).fill('治理学生0');await page.getByLabel('查询质量问题',{exact:true}).click();await page.locator('.dg-issues tbody tr').first().waitFor();
 let item=(await get('/issues?q=治理学生0')).items.find(r=>r.fieldKey==='student.name');
 const row=page.locator('.dg-issues tbody tr').filter({has:page.getByLabel('勾选问题'+item.id,{exact:true})});await row.getByRole('button',{name:'处理',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'开始处理',exact:true}).click();await page.getByLabel('处理依据').fill('联系学校核对姓名格式');await page.getByRole('button',{name:'确认开始处理',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});await ready();
 item=(await get('/issues/'+item.id)).issue;assert.equal(item.status,'处理中');
 // Competing update: failed write preserves typed explanation.
 await row.getByRole('button',{name:'处理',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'记录说明',exact:true}).click();await page.getByLabel('处理依据').fill('本窗口保留的处理说明');assert.equal((await post('/issues/'+item.id+'/actions',{expectedVersion:item.version,action:'记录说明',note:'另一个会话先保存'})).status(),200);await page.getByRole('button',{name:'确认记录说明',exact:true}).click();await page.getByRole('dialog').getByRole('alert').waitFor();assert.equal(await page.getByLabel('处理依据').inputValue(),'本窗口保留的处理说明');await capture(page,`${mode}-conflict`);await page.keyboard.press('Escape');await page.getByRole('dialog').getByRole('heading',{name:'质量问题详情',exact:true}).waitFor();await page.keyboard.press('Escape');await refresh();
 await page.getByLabel('勾选问题'+item.id,{exact:true}).check();const csv=await download(page,'导出勾选(1)',`${mode}-selected.csv`);assert(csv.includes('student.name'));assert(!csv.includes('dimension_3'));
 await page.getByRole('button',{name:'批量修复',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'确认批量修复',exact:true}).waitFor();await capture(page,`${mode}-repair`);await page.getByRole('button',{name:'确认批量修复',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});await ready();assert.equal((await get('/issues/'+item.id)).issue.status,'已解决');
 const source=python(`from app.db import SessionLocal;from app.models import Student;db=SessionLocal();print(db.get(Student,'${f.students[0]}').name)`);assert.equal(source,'治理学生0');
 const html=await download(page,'导出页面',`${mode}-report.html`);assert(html.includes('已解决')&&html.includes('治理学生0'));
 await page.getByRole('button',{name:'重置',exact:true}).click();await ready();await page.getByLabel('数据域',{exact:true}).selectOption('assessment');await page.getByLabel('波次',{exact:true}).selectOption(f.wave);await page.getByRole('button',{name:'查询',exact:true}).click();await ready();assert.equal(await page.locator('.dg-issues tbody tr').count(),1);await page.getByRole('button',{name:'开始检查',exact:true}).click();await page.getByRole('button',{name:'重新检查',exact:true}).waitFor();assert.equal((await get('/overview?domain=assessment&waveId='+f.wave)).runs[0].snapshot.records,12);
 await page.getByLabel('列表严重程度',{exact:true}).selectOption('低');await page.getByText('当前筛选没有质量问题',{exact:true}).waitFor();await capture(page,`${mode}-empty`);
 await page.route('**/api/v1/governance/overview?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'治理服务暂不可用，请重试'})}));await page.getByLabel('刷新治理数据',{exact:true}).click();await page.getByRole('alert').filter({hasText:'治理服务暂不可用'}).waitFor();await capture(page,`${mode}-error`);await page.unroute('**/api/v1/governance/overview?*');await page.getByRole('button',{name:'重试',exact:true}).click();await ready();
 await page.getByRole('button',{name:'重置',exact:true}).click();await ready();await page.getByLabel('全局搜索质量问题',{exact:true}).fill('不存在的对象xyz');await page.getByLabel('全局搜索质量问题',{exact:true}).press('Enter');await page.getByText('当前筛选没有质量问题',{exact:true}).waitFor();
 const nextIssue=(await get('/issues?status=待处理')).items[0];const actionBody={expectedVersion:nextIssue.version,action:'记录说明',note:'并发处理验收'};assert.deepEqual((await Promise.all([post('/issues/'+nextIssue.id+'/actions',actionBody),post('/issues/'+nextIssue.id+'/actions',actionBody)])).map(r=>r.status()).sort(),[200,409]);
 const rule=(await get('/rules')).items.find(r=>!r.builtin);const ruleBody={expectedVersion:rule.version,enabled:false,note:'并发规则验收'};assert.deepEqual((await Promise.all([post('/rules/'+rule.id+'/status',ruleBody),post('/rules/'+rule.id+'/status',ruleBody)])).map(r=>r.status()).sort(),[200,409]);
 const before=await get('/overview');assert.deepEqual((await Promise.all([post('/scans',{expectedRevision:before.revision}),post('/scans',{expectedRevision:before.revision})])).map(r=>r.status()).sort(),[201,409]);
 const p=await post('/repairs/preview',{});assert.equal(p.status(),201);const preview=await p.json();assert.equal(preview.changes.length,8);
 const results=await Promise.all([post('/repairs/'+preview.id+'/commit'),post('/repairs/'+preview.id+'/commit')]);assert.deepEqual(results.map(r=>r.status()),[200,200]);assert.deepEqual(await results[0].json(),await results[1].json());
 assert.equal((await get('/issues?status=已解决&size=100')).total,9);assert.deepEqual(errors,[]);checks.push({mode,passed:true,interactions:['真实四次检查快照/null与0','元数据搜索/分页/详情','问题分页/关键词/严重程度/域/波次','自定义规则创建/停用','内部映射/审计事件详情/质量快照','问题处理/409保留输入','选择CSV/修复预览/原子提交/HTML','初始空态/筛选空态/503重试','MySQL并发扫描/问题/规则409及修复幂等']});await context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('data governance QA passed',JSON.stringify(checks));
}finally{await browser.close();for(const f of fixtures)cleanup(f);if(captchas.length)python(`from sqlalchemy import delete;from app.db import SessionLocal;from app.models import Captcha;db=SessionLocal();db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()`);}
