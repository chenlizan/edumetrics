import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import * as XLSX from 'xlsx';

const base = process.env.E2E_URL || 'http://localhost:5173';
if (new URL(base).port !== '5173') throw Error('前端调测只能使用 5173 端口');
// Browser plugin not available; project Playwright / desktop Chrome.
// Flow: download school template -> preview/commit types -> list/detail -> type totals and drilldown.
const dir = 'docs/product-design/evidence/school-types';
mkdirSync(dir,{recursive:true});
const python = code => execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const fixture = JSON.parse(python(`
import json
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,Student
from app.security import new_id
with SessionLocal() as db:
 rid,sid=new_id(),new_id(); account='typeqa_'+rid[:12];code='ST-'+sid
 db.add(Region(id=rid,name='学校类型验收区'));db.flush()
 db.add(School(id=sid,region_id=rid,code=code,name='E2E-学校类型样例',stage='初中'))
 private=[]
 for i in range(22):
  ident=new_id();private.append(ident);db.add(School(id=ident,region_id=rid,code='ST-'+ident,name='E2E-民办学校'+str(i).zfill(2),stage='高中',school_type='民办'))
 for label,kind in [('其他','其他'),('未录入',None)]:
  ident=new_id();db.add(School(id=ident,region_id=rid,code='ST-'+ident,name='E2E-'+label+'学校',stage='小学',school_type=kind))
 db.flush()
 hashed=db.scalar(select(User.password_hash).where(User.account=='bureau_demo'))
 db.add_all([User(id=new_id(),account=account,password_hash=hashed,name='类型验收管理员',role='bureau',region_id=rid),User(id=new_id(),account=account+'_school',password_hash=hashed,name='类型验收校长',role='school',region_id=rid,school_id=sid)])
 for school_id,count in [(sid,2),(private[0],1)]:
  cid=new_id();db.add(ClassRoom(id=cid,school_id=school_id,code='C1',name='验收班级',stage='初中'));db.flush()
  for i in range(count):db.add(Student(id=new_id(),school_id=school_id,class_id=cid,student_no='S'+str(i),name='类型验收学生'+str(i)))
 db.commit();print(json.dumps(dict(region=rid,school=sid,code=code,account=account)))
`));
const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const captchas = [], results = [];
async function session(role,mode,width) {
  const context = await browser.newContext({viewport:{width,height:width === 1672 ? 941 : 900},acceptDownloads:true});
  const id = python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');
  captchas.push(id);
  const login = await context.request.post(base+'/api/v1/auth/login',{data:{account:fixture.account+(role === 'school' ? '_school' : ''),password:'DemoPass123!',challengeId:id,code:'ABCDE'}});
  assert.equal(login.status(),200,await login.text());
  await context.setExtraHTTPHeaders({'X-CSRF-Token':(await login.json()).csrfToken});
  const page = await context.newPage(),errors=[];page.setDefaultTimeout(15000);
  page.on('pageerror',e => errors.push(e.message));page.on('console',m => {if(m.type() === 'error')errors.push(m.text());});
  const url = `${base}/${mode === 'live' ? '?mode=live' : ''}#${role}/settings?tab=schools`;
  await page.goto(url);assert.equal(await page.title(),'学生核心素养发展监测平台');assert.match(page.url(),new RegExp(`#${role}/settings`));
  await page.getByRole('heading',{name:'系统设置',exact:true}).waitFor();
  const panel = page.getByRole('tabpanel'), tabs = page.getByRole('tablist',{name:'学校管理分类'});
  const ready = () => page.waitForFunction(() => {const p=document.querySelector('#school-section-panel');return p && !p.querySelector('[role="status"],[role="alert"]') && p.querySelector('tbody tr,.settings-empty');});
  const select = async name => {await tabs.getByRole('tab',{name,exact:true}).click();await ready();};
  const capture = async name => {
    await page.evaluate(async () => {await document.fonts.ready;await Promise.all([...document.images].map(i => i.decode().catch(() => {})));});
    assert.equal(await page.locator('vite-error-overlay').count(),0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    const path=`${dir}/${role}-${mode}-${width}-${name}.png`;await page.screenshot({path,animations:'disabled'});return path;
  };
  await ready();return {context,page,panel,tabs,ready,select,capture,errors,url};
}
async function school(context) {
  const r=await context.request.get(base+'/api/v1/schools/'+fixture.school);assert.equal(r.status(),200);return r.json();
}
async function upload(s,name,buffer,valid=true) {
  await s.page.getByRole('button',{name:'导入学校',exact:true}).click();
  const dialog=s.page.getByRole('dialog',{name:'导入学校',exact:true});await dialog.waitFor();
  await dialog.getByLabel('CSV / XLSX 文件',{exact:true}).setInputFiles({name,mimeType:name.endsWith('.xlsx')?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'text/csv',buffer});
  await dialog.getByRole('button',{name:'预览校验',exact:true}).click();
  if(valid) await dialog.getByRole('button',{name:'确认导入',exact:true}).waitFor();
  else await dialog.getByRole('cell',{name:/须为公办/}).waitFor();
  return dialog;
}
async function confirm(s,dialog) {
  await dialog.getByRole('button',{name:'确认导入',exact:true}).click();await dialog.waitFor({state:'hidden'});await s.ready();
}
try {
  for(const mode of ['prototype','live']) for(const width of [1672,1366]) {
    const s=await session('bureau',mode,width),{page,panel}=s;
    await s.select('学校类型');
    await page.getByRole('button',{name:'导入学校',exact:true}).click();
    const modal=page.getByRole('dialog',{name:'导入学校',exact:true});
    assert.match(await modal.innerText(),/school_type（学校类型）/);
    const downloading=page.waitForEvent('download');await modal.getByRole('button',{name:'下载模板',exact:true}).click();
    const downloaded=await downloading;await downloaded.saveAs(`${dir}/schools-template.csv`);
    assert.equal(readFileSync(`${dir}/schools-template.csv`,'utf8').replace(/^\uFEFF/,'').trim(),'school_code,name,stage,school_type');
    await modal.getByRole('button',{name:'取消',exact:true}).click();
    const invalid=await upload(s,'invalid.csv',Buffer.from(`school_code,name,stage,school_type\n${fixture.code},E2E-学校类型样例,初中,公立\n`),false);
    assert.equal(await invalid.getByRole('button',{name:'确认导入',exact:true}).count(),0);
    await invalid.getByRole('button',{name:'取消',exact:true}).click();
    const newCode=`ST-${mode}-${width}-${fixture.region.slice(0,8)}`;
    const dialog=await upload(s,'schools.csv',Buffer.from(`school_code,name,stage,school_type\n${fixture.code},E2E-学校类型样例,初中,公办\n${newCode},E2E-新增类型学校,小学,其他\n`));
    await dialog.getByRole('columnheader',{name:'学校类型',exact:true}).waitFor();
    const screenshots=[await s.capture('import-preview')];await confirm(s,dialog);
    assert.equal((await school(s.context)).type,'公办');
    await s.select('学校列表');await page.getByLabel('搜索学校名称',{exact:true}).fill(fixture.code);
    await page.getByRole('button',{name:'查询',exact:true}).click();await page.waitForFunction(() => document.querySelectorAll('.school-management-table tbody tr').length === 1);
    await panel.getByRole('cell',{name:'公办',exact:true}).waitFor();
    await panel.getByRole('button',{name:'查看',exact:true}).click();
    const detail=page.getByRole('dialog',{name:'学校详情',exact:true});await detail.getByText('公办',{exact:true}).waitFor();
    await detail.getByRole('button',{name:'关闭',exact:true}).click();
    await s.select('学校类型');
    const catalog=await (await s.context.request.get(base+'/api/v1/settings/school-catalog')).json();
    assert.deepEqual(catalog.schoolTypes.items.find(r=>r.name==='公办'),{name:'公办',schools:1,students:2});
    assert.equal(catalog.schoolTypes.items.reduce((sum,r)=>sum+r.schools,0),catalog.totalSchools);
    screenshots.push(await s.capture('types'));
    const privateRow=panel.locator('tbody tr').filter({has:page.getByRole('cell',{name:'民办',exact:true})});
    await privateRow.getByRole('button',{name:'查看学校',exact:true}).click();await s.ready();
    assert.equal(await page.getByLabel('搜索学校名称',{exact:true}).inputValue(),'');
    assert.equal(await page.getByLabel('筛选学校类型',{exact:true}).inputValue(),'民办');
    await panel.getByRole('button',{name:'下一页',exact:true}).click();
    await panel.getByText('第 2 / 2 页',{exact:false}).waitFor();assert.equal(await panel.locator('tbody tr').count(),2);
    await page.getByLabel('筛选学校类型',{exact:true}).selectOption('其他');await s.ready();
    await panel.getByText('第 1 / 1 页',{exact:false}).waitFor();
    await page.getByLabel('筛选学校类型',{exact:true}).selectOption('未录入');await s.ready();
    assert.equal(await panel.locator('tbody tr').count(),1);
    await s.select('学校类型');const unknown=panel.locator('tbody tr').filter({has:page.getByRole('cell',{name:'未录入',exact:true})});
    await unknown.getByRole('button',{name:'查看学校',exact:true}).click();await s.ready();
    assert.equal(await page.getByLabel('筛选学校类型',{exact:true}).inputValue(),'未录入');
    await page.reload();await s.ready();assert.equal((await school(s.context)).type,'公办');
    if(mode==='live' && width===1366) {
      await page.goto(base+'/?mode=live#bureau/imports');await page.getByRole('heading',{name:'数据导入',level:1,exact:true}).waitFor();
      assert.match(await page.locator('.live-import-count').innerText(),/school_type（学校类型）/);
      screenshots.push(await s.capture('generic-import'));
    }
    assert.deepEqual(s.errors,[]);results.push({case:`bureau/${mode}/${width}`,status:'passed',screenshots,checks:['template-download','guide','invalid-type','csv-preview-commit','list-detail','full-counts','private-pagination','filter-reset','unclassified-drilldown','reload','identity','console','no-overlay','no-overflow']});
    await s.context.close();
  }
  const extra=await session('bureau','prototype',1672);
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['school_code','name','stage','school_type'],[fixture.code,'E2E-学校类型样例','初中','民办']]),'学校');
  await confirm(extra,await upload(extra,'schools.xlsx',XLSX.write(book,{type:'buffer',bookType:'xlsx'})));
  assert.equal((await school(extra.context)).type,'民办');
  for(const [name,text,expected] of [
    ['old.csv',`school_code,name,stage\n${fixture.code},E2E-学校类型样例,初中\n`,'民办'],
    ['blank.csv',`school_code,name,stage,school_type\n${fixture.code},E2E-学校类型样例,初中,\n`,'民办'],
    ['clear.csv',`school_code,name,stage,school_type\n${fixture.code},E2E-学校类型样例,初中,未录入\n`,null],
    ['restore.csv',`school_code,name,stage,school_type\n${fixture.code},E2E-学校类型样例,初中,公办\n`,'公办'],
  ]) {
    await confirm(extra,await upload(extra,name,Buffer.from(text)));assert.equal((await school(extra.context)).type,expected);
  }
  assert.deepEqual(extra.errors,[]);results.push({case:'xlsx-legacy-blank-explicit-clear',status:'passed'});await extra.context.close();
  for(const mode of ['prototype','live']) for(const width of [1672,1366]) {
    const s=await session('school',mode,width);await s.select('学校类型');
    assert.equal(await s.page.getByRole('button',{name:'导入学校',exact:true}).count(),0);
    const catalog=await (await s.context.request.get(base+'/api/v1/settings/school-catalog')).json();
    assert.equal(catalog.totalSchools,1);assert.deepEqual(catalog.schoolTypes.items,[{name:'公办',schools:1,students:2}]);
    const screenshot=await s.capture('types');await s.panel.getByRole('button',{name:'查看学校',exact:true}).click();await s.ready();
    assert.equal(await s.panel.locator('tbody tr').count(),1);await s.panel.getByRole('cell',{name:'公办',exact:true}).waitFor();
    await s.page.getByLabel('筛选学校类型',{exact:true}).selectOption('民办');await s.panel.getByText('暂无学校记录',{exact:true}).waitFor();
    assert.deepEqual(s.errors,[]);results.push({case:`school/${mode}/${width}`,status:'passed',screenshots:[screenshot],checks:['school-scope','read-only','type-drilldown','empty-filter','console','no-overlay','no-overflow']});await s.context.close();
  }
  writeFileSync(dir+'/acceptance.json',JSON.stringify({date:'2026-10-27',base,browser:'Playwright / Chrome',reason:'Browser plugin not available',results},null,2)+'\n');
  rmSync(dir+'/failure.txt',{force:true});
  console.log(`School types QA passed: ${results.length} cases; actual template, CSV/XLSX, legacy preservation, explicit clear, and 8 desktop role/mode combinations.`);
} catch(error) {
  writeFileSync(dir+'/failure.txt',error.stack || String(error));throw error;
} finally {
  await browser.close();
  python(`
from sqlalchemy import delete,select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,Student,ImportBatch,AuditLog,SessionToken,LoginAttempt,Captcha
with SessionLocal() as db:
 rid='${fixture.region}';users=select(User.id).where(User.region_id==rid);schools=select(School.id).where(School.region_id==rid)
 db.execute(delete(ImportBatch).where(ImportBatch.actor_id.in_(users)))
 db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(users)))
 db.execute(delete(SessionToken).where(SessionToken.user_id.in_(users)))
 db.execute(delete(LoginAttempt).where(LoginAttempt.account.like('${fixture.account}%')))
 db.execute(delete(User).where(User.region_id==rid))
 db.execute(delete(Student).where(Student.school_id.in_(schools)))
 db.execute(delete(ClassRoom).where(ClassRoom.school_id.in_(schools)))
 db.execute(delete(School).where(School.region_id==rid));db.execute(delete(Region).where(Region.id==rid))
 db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()
 print('School type test fixture cleaned up.')
`);
}
