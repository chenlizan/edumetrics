import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const evidence='docs/product-design/evidence/student-archives';mkdirSync(evidence,{recursive:true});
// Browser plugin not available. Use repository Playwright workflow with isolated test contexts.
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[];
async function session(){
 const context=await browser.newContext({viewport:{width:1672,height:941},acceptDownloads:true});
 const code='from datetime import timedelta; from app.db import SessionLocal; from app.models import Captcha,utcnow; from app.security import token_hash,new_id; db=SessionLocal(); ident=new_id(); db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5))); db.commit(); print(ident)';
 const id=execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
 const response=await context.request.post(base+'/api/v1/auth/login',{data:{account:'bureau_demo',password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(response.status(),200);
 return context;
}
try{
 for(const mode of ['prototype','live']){
  const context=await session();const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(`${base}/${mode==='live'?'?mode=live':''}#bureau/students`);
  await page.getByRole('heading',{name:'区域学生成长档案',exact:true}).waitFor();
  await page.locator('.archive-roster tbody tr').first().waitFor();
  assert.equal(await page.title(),'学生核心素养发展监测平台');
  const options=await(await context.request.get(base+'/api/v1/student-archives/options')).json();
  const wave=options.waves.find(w=>w.mode==='fixed'&&w.name.includes('2024年秋季'))||options.waves.find(w=>w.mode==='fixed');
  if(wave){await page.getByLabel('波次',{exact:true}).selectOption(wave.id);await page.getByRole('button',{name:'查询',exact:true}).click();}
  await page.locator('.archive-profile').waitFor();
  // Locate the measured fixture with the real search; accumulated E2E rows must not impose a page-count limit.
  await page.getByLabel('搜索姓名或学号',{exact:true}).fill('李梓涵');
  await page.getByRole('button',{name:'查询',exact:true}).click();
  await page.getByText('共 1 条',{exact:true}).waitFor();
  await page.getByRole('button',{name:'李梓涵',exact:true}).click();await page.locator('.archive-identity h2').filter({hasText:'李梓涵'}).waitFor();
  for(const width of [1672,1366]){
   await page.setViewportSize({width,height:width===1672?941:900});
   await page.screenshot({path:`${evidence}/${mode}-${width}.png`,fullPage:true});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'no horizontal page overflow');
   const profile=await page.locator('.archive-profile').boundingBox();assert(profile.width>500);
  }
  await page.getByLabel('搜索姓名或学号',{exact:true}).fill('李梓涵');await page.getByRole('button',{name:'查询',exact:true}).click();
  await page.getByText('共 1 条',{exact:true}).waitFor();await page.locator('.archive-identity h2').filter({hasText:'李梓涵'}).waitFor();
  const expected=await(await context.request.get(base+'/api/v1/student-archives?q='+encodeURIComponent('李梓涵')+'&waveId='+wave.id)).json();
  assert.equal(await page.locator('.archive-profile-score>b').innerText(),expected.items[0].score==null?'—':expected.items[0].score.toLocaleString('zh-CN',{maximumFractionDigits:1}));
  await page.getByRole('button',{name:'查看完整档案',exact:true}).click();await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/监测历史/);
  await page.screenshot({path:`${evidence}/${mode}-profile-dialog.png`,fullPage:false});await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.getByRole('button',{name:'查看详情',exact:true}).click();await page.getByRole('dialog').waitFor();await page.getByRole('button',{name:'关闭',exact:true}).click();
  for(const name of ['学科能力对比','素养维度对比','风险学生分布','发展指数对比']){await page.getByRole('tab',{name,exact:true}).click();assert.equal(await page.getByRole('tab',{name,exact:true}).getAttribute('aria-selected'),'true');}
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出报告',exact:true}).click();const file=await download;const csv=readFileSync(await file.path(),'utf8');assert(csv.includes('李梓涵'));assert.equal(csv.trim().split('\n').length,2);
  await page.getByLabel('搜索姓名或学号',{exact:true}).fill('不存在的学生XYZ');await page.getByRole('button',{name:'查询',exact:true}).click();await page.getByText('暂无符合筛选条件的学生').waitFor();assert.equal(await page.locator('.archive-profile').count(),0);await page.screenshot({path:`${evidence}/${mode}-empty.png`});
  await page.getByRole('button',{name:'重置',exact:true}).click();await page.locator('.archive-roster tbody tr').first().waitFor();
  const pagingAvailable=await page.getByRole('button',{name:'下一页',exact:true}).isEnabled();
  if(pagingAvailable){const first=await page.locator('.archive-roster tbody tr').first().innerText();await page.getByRole('button',{name:'下一页',exact:true}).click();await page.waitForFunction(previous=>document.querySelector('.archive-roster tbody tr')?.innerText!==previous,first);}
  await page.getByRole('button',{name:'仅看关注学生',exact:true}).click();await page.getByRole('button',{name:'仅看关注学生',exact:true}).getAttribute('aria-pressed').then(v=>assert.equal(v,'true'));
  await page.getByLabel('全局搜索学生',{exact:true}).fill('张子轩');await page.getByRole('button',{name:'全局搜索',exact:true}).click();await page.locator('.archive-identity h2').filter({hasText:'张子轩'}).waitFor();
  await page.getByRole('button',{name:'查看详情',exact:true}).click();await page.getByRole('dialog').waitFor();await page.screenshot({path:`${evidence}/${mode}-risk-dialog.png`});await page.keyboard.press('Escape');
  await page.route('**/api/v1/student-archives?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'档案服务暂不可用（验收）'})}));await page.getByRole('button',{name:'刷新档案数据'}).click();await page.getByText('档案服务暂不可用（验收）').waitFor();await page.screenshot({path:`${evidence}/${mode}-error.png`});await page.unroute('**/api/v1/student-archives?*');await page.getByRole('button',{name:'重试',exact:true}).click();await page.locator('.archive-roster tbody tr').first().waitFor();
  assert.equal(await page.locator('vite-error-overlay').count(),0);assert.deepEqual(errors.filter(e=>!e.includes('503')),[]);
  checks.push({mode,viewports:[1672,1366],query:true,profile:true,risk:true,comparison:true,export:true,empty:true,paging:pagingAvailable,globalSearch:true,errorRetry:true,consoleErrors:errors.filter(e=>!e.includes('503'))});await context.close();
 }
 // A controlled browser fixture exercises a full roster and page changes without adding production records.
 const fixtureContext=await session();const fixturePage=await fixtureContext.newPage();const fixtureErrors=[];fixturePage.on('pageerror',e=>fixtureErrors.push(e.message));
 const opt=await(await fixtureContext.request.get(base+'/api/v1/student-archives/options')).json();
 const fixed=opt.waves.find(w=>w.mode==='fixed'&&w.name.includes('2024年秋季'));
 const raw=await(await fixtureContext.request.get(base+'/api/v1/student-archives?q='+encodeURIComponent('李梓涵')+'&waveId='+fixed.id)).json();
 const template=await(await fixtureContext.request.get(base+'/api/v1/student-archives/'+raw.items[0].id+'?waveId='+fixed.id)).json();
 const fixtureRows=Array.from({length:18},(_,i)=>({...raw.items[0],id:'fixture-'+i,name:'验收学生'+String(i+1).padStart(2,'0'),sid:'20231'+String(i+1).padStart(3,'0'),risk:i%3?'低风险':'中风险'}));
 await fixturePage.route('**/api/v1/student-archives/options',route=>route.fulfill({json:{...opt,defaultWaveId:fixed.id}}));
 await fixturePage.route('**/api/v1/student-archives?*',async route=>{const pageNo=Number(new URL(route.request().url()).searchParams.get('page')||1);await route.fulfill({json:{...raw,total:18,page:pageNo,size:15,items:fixtureRows.slice((pageNo-1)*15,pageNo*15),summary:{...raw.summary,students:18,attention:6,attentionRate:33.3,scoreCount:18,average:template.current.score}}});});
 await fixturePage.route('**/api/v1/student-archives/fixture-*',async route=>{const id=new URL(route.request().url()).pathname.split('/').at(-1);await route.fulfill({json:{...template,student:fixtureRows.find(r=>r.id===id)}});});
 await fixturePage.goto(base+'/#bureau/students');await fixturePage.locator('.archive-roster tbody tr').nth(14).waitFor();await fixturePage.locator('.archive-profile').waitFor();
 for(const width of [1672,1366]){await fixturePage.setViewportSize({width,height:width===1672?941:900});await fixturePage.screenshot({path:evidence+'/fixture-roster-'+width+'.png'});assert.equal(await fixturePage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);}
 await fixturePage.getByRole('button',{name:'下一页',exact:true}).click();await fixturePage.locator('.archive-identity h2').filter({hasText:'验收学生16'}).waitFor();assert.equal(await fixturePage.locator('.archive-roster tbody tr').count(),3);
 await fixturePage.getByRole('button',{name:'验收学生18',exact:true}).click();await fixturePage.locator('.archive-identity h2').filter({hasText:'验收学生18'}).waitFor();
 await fixturePage.getByRole('button',{name:'上一页',exact:true}).click();await fixturePage.locator('.archive-identity h2').filter({hasText:'验收学生01'}).waitFor();assert.deepEqual(fixtureErrors,[]);
 checks.push({mode:'controlled-fixture',fullRoster:true,paging:true,selection:true,viewports:[1672,1366],consoleErrors:fixtureErrors});await fixtureContext.close();
 writeFileSync(evidence+'/checks.json',JSON.stringify(checks,null,2));console.log('Student archives browser checks passed',checks);
}finally{await browser.close();}
