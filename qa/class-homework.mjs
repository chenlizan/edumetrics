import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';

const dir='docs/product-design/evidence/class-homework';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
try{
 const task=JSON.parse(python(`import json;from datetime import datetime;from app.db import SessionLocal;from app.models import Task,Submission;from app.security import new_id
with SessionLocal() as db:
 t=Task(id=new_id(),region_id='${f.region}',school_id='${f.school}',class_id='${f.classes[0]}',kind='growth',name='本周阅读作业',note='提交阅读记录',due_date=datetime.now().date().isoformat(),owner_id='${f.user}',status='已发布');db.add(t);db.flush()
 for i,sid in enumerate(${JSON.stringify(f.own.slice(0,12))}):db.add(Submission(id=new_id(),task_id=t.id,class_id='${f.classes[0]}',student_id=sid,target_key=sid,status='待审核' if i<2 else '待开始'))
 db.commit();print(json.dumps(dict(id=t.id)))`));
 const context=await teacherContext(browser,f),response=await context.request.get(base+`/api/v1/teacher-classes?classId=${f.classes[0]}`),data=await response.json();assert.equal(response.status(),200);assert.deepEqual(data.homework,{taskCount:1,targetCount:12,submittedCount:2,completionRate:16.7});checks.push('班级成长任务提交率按当前名册目标计算，待审核计入提交');
 for(const mode of ['prototype','live'])for(const width of [1672,1366]){
  const c=await teacherContext(browser,f,width),p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource.*(?:503|409)/.test(m.text()))errors.push(m.text())});await p.goto(`${base}/${mode==='live'?'?mode=live':''}#teacher/classes`);await p.locator('.tc-behavior').getByText('作业提交率',{exact:true}).waitFor();assert.match(await p.locator('.tc-behavior').innerText(),/16\.7%/);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);checks.push(`${mode}/${width}: 作业提交率展示和桌面布局`);await c.close();
 }
 assert.deepEqual(errors,[]);writeFileSync(dir+'/checks.json',JSON.stringify({at:new Date().toISOString(),checks},null,2));console.log('Class homework QA passed',checks.length,'checks');
}finally{await browser.close();cleanupTeacherFixture(f);}
