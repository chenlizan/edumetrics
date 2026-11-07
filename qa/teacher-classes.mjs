import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';

// Browser plugin not available; use the project's isolated Playwright workflow.
const evidence='docs/product-design/evidence/teacher-classes';mkdirSync(evidence,{recursive:true});
const f=createTeacherFixture(),checks=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
async function capture(p,name){await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});await p.screenshot({path:`${evidence}/${name}.png`,animations:'disabled'});}
try{
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const context=await teacherContext(browser,f,width),p=await context.newPage(),errors=[];
  p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'&&!/503/.test(m.text()))errors.push(m.text());});
  await p.goto(`${base}/${mode==='live'?'?mode=live':''}#teacher/classes`);
  const ready=()=>p.locator('.tc-roster tbody tr').first().waitFor();await ready();
  assert.equal(await p.title(),'学生核心素养发展监测平台');
  assert.equal(await p.getByRole('heading',{name:'班级管理',exact:true}).count(),1);
  assert.equal(await p.locator('.teacher-classes>.metrics .metric').count(),5);
  const truth=await(await context.request.get(base+'/api/v1/teacher-classes?classId='+f.classes[0])).json();
  assert.equal(truth.summary.students,12);assert.equal(truth.summary.count,11);
  assert.equal(await p.locator('.tc-roster tbody tr').count(),8);
  await capture(p,`${mode}-${width}`);
  const dims=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,overlay:!!document.querySelector('vite-error-overlay'),pagerBottom:document.querySelector('.tc-pagination').getBoundingClientRect().bottom,panelBottom:document.querySelector('.tc-roster').getBoundingClientRect().bottom,bottom:document.querySelector('.tc-bottom').getBoundingClientRect().bottom}));
  assert(dims.scroll<=width);assert.equal(dims.broken,0);assert(!dims.overlay);assert(dims.pagerBottom<=dims.panelBottom);
  await p.getByRole('button',{name:'下一页',exact:true}).click();await p.getByRole('button',{name:'查看学生0-08',exact:true}).waitFor();assert.equal(await p.locator('.tc-roster tbody tr').count(),4);
  await p.getByLabel('每页条数',{exact:true}).selectOption('20');await p.getByRole('button',{name:'查看学生0-00',exact:true}).waitFor();assert.equal(await p.locator('.tc-roster tbody tr').count(),12);
  await p.getByRole('button',{name:'查看学生0-00',exact:true}).click();await p.locator('.tc-detail').waitFor();assert.match(await p.getByRole('dialog').innerText(),/发展指数\s+0/);await capture(p,`${mode}-${width}-detail`);await p.keyboard.press('Escape');
  await p.getByLabel('搜索学生姓名或学号',{exact:true}).fill('S0-01');await p.waitForFunction(()=>document.querySelectorAll('.tc-roster tbody tr').length===1);assert.match(await p.locator('.teacher-classes>.metrics').innerText(),/12/);
  const [download]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:/导出名单/}).click()]);await download.saveAs(`${evidence}/${mode}-${width}.csv`);
  const csv=await(await context.request.get(base+'/api/v1/teacher-classes/export.csv?classId='+f.classes[0]+'&q=S0-01')).text();assert(csv.includes('学生0-01'));assert(!csv.includes('学生0-02'));
  await p.getByRole('button',{name:'重置',exact:true}).click();await ready();
  await p.getByLabel('班级',{exact:true}).selectOption(f.classes[2]);await ready();await capture(p,`${mode}-${width}-low-sample`);assert.match(await p.locator('.metric').filter({hasText:'班级平均发展指数'}).innerText(),/—/);
  await p.getByLabel('班级',{exact:true}).selectOption(f.classes[3]);await p.getByText('暂无符合条件的学生',{exact:true}).waitFor();await capture(p,`${mode}-${width}-empty`);
  await p.route('**/api/v1/teacher-classes?*',r=>r.fulfill({status:503,json:{detail:'班级数据暂不可用'}}));await p.getByLabel('班级',{exact:true}).selectOption(f.classes[0]);await p.getByRole('alert').filter({hasText:'班级数据暂不可用'}).waitFor();await capture(p,`${mode}-${width}-error`);await p.unroute('**/api/v1/teacher-classes?*');await p.getByRole('button',{name:'重试',exact:true}).click();await ready();
  for(const classId of [f.classes[4],f.outsideClass])assert.equal((await context.request.get(base+'/api/v1/teacher-classes/students?classId='+classId)).status(),404);
  assert.equal((await context.request.get(base+'/api/v1/teacher-classes/students/'+f.students.at(-1)+'?classId='+f.classes[0])).status(),404);
  assert.deepEqual(errors,[]);checks.push({mode,width,dims,passed:true,interactions:['分页及页大小','零分详情','搜索与完整筛选导出','全班统计不随搜索变化','低样本与空班','503重试','同校未授权及跨校隔离']});await context.close();
 }
 python(`from app.db import SessionLocal;from app.models import TeacherClass;from sqlalchemy import delete;db=SessionLocal();db.execute(delete(TeacherClass).where(TeacherClass.user_id=='${f.user}'));db.commit()`);
 const context=await teacherContext(browser,f,1366),p=await context.newPage();await p.goto(base+'/#teacher/classes');await p.getByText('当前尚未分配负责班级，请联系学校管理员配置。').waitFor();await capture(p,'revoked');assert.equal((await context.request.get(base+'/api/v1/teacher-classes?classId='+f.classes[0])).status(),404);await context.close();
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('Teacher classes QA passed',JSON.stringify(checks));
}finally{await browser.close();cleanupTeacherFixture(f);}
