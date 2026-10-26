import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {base,python,createTeacherFixture,teacherContext,cleanupTeacherFixture} from './helpers/teacher-fixture.mjs';

const dir='docs/product-design/evidence/task-attachments';mkdirSync(dir,{recursive:true});
const f=createTeacherFixture(),checks=[],browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const pdf=Buffer.from('%PDF-1.4\nEduMetrics task material\n%%EOF');
try{
 const teacher=await teacherContext(browser,f,1366);
 const created=await teacher.request.post(base+'/api/v1/tasks',{data:{name:'附件任务验收',note:'请阅读附件并记录收获',kind:'growth',classId:f.classes[0],dueDate:'2099-11-20'}});assert.equal(created.status(),201);const task=await created.json();
 const first=await teacher.request.post(base+`/api/v1/tasks/${task.id}/attachments`,{multipart:{id:crypto.randomUUID(),expectedVersion:String(task.version),file:{name:'阅读材料.pdf',mimeType:'application/pdf',buffer:pdf}}});assert.equal(first.status(),201,await first.text());const state=await first.json();assert.equal(state.items.length,1);assert.equal(state.taskVersion,2);checks.push('教师上传任务附件、版本递增与元数据');
 const student=await teacherContext(browser,f,1366,f.account+'_student');const listing=await student.request.get(base+`/api/v1/tasks/${task.id}/attachments`);assert.equal(listing.status(),200);const item=(await listing.json()).items[0];const download=await student.request.get(base+`/api/v1/tasks/${task.id}/attachments/${item.id}/download`);assert.equal(download.status(),200);assert.equal((await download.body()).toString(),pdf.toString());checks.push('学生按成长任务授权下载附件');
 assert.equal((await student.request.post(base+`/api/v1/tasks/${task.id}/attachments`,{multipart:{id:crypto.randomUUID(),expectedVersion:'2',file:{name:'x.pdf',mimeType:'application/pdf',buffer:pdf}}})).status(),403);assert.equal((await teacher.request.delete(base+`/api/v1/tasks/${task.id}/attachments/${item.id}?expectedVersion=1`)).status(),409);checks.push('学生写入拒绝与过期版本保护');
 for(const [mode,width] of [['prototype',1672],['live',1366]]){
  const context=await teacherContext(browser,f,width),p=await context.newPage();p.setDefaultTimeout(15000);await p.goto(`${base}/${mode==='live'?'?mode=live':''}#teacher/tasks`);await p.getByLabel('搜索任务名称').fill('附件任务验收');await p.getByRole('button',{name:'查询',exact:true}).click();const row=p.locator('tr').filter({hasText:'附件任务验收'});await row.getByRole('button',{name:'查看详情'}).waitFor();await row.getByRole('button',{name:'查看详情'}).click();await p.locator('.to-attachments').waitFor();assert.match(await p.locator('.to-attachments').innerText(),/阅读材料\.pdf/);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);checks.push(`${mode}/${width}: 教师任务附件列表与桌面布局`);await context.close();
 }
 writeFileSync(dir+'/checks.json',JSON.stringify({at:new Date().toISOString(),checks},null,2));console.log('Task attachments QA passed',checks.length,'checks');
}finally{await browser.close();cleanupTeacherFixture(f);}
