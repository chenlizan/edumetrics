import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';

const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const output='docs/product-design/evidence/bureau-ui-refinement';
mkdirSync(output,{recursive:true});
const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const routes=['waves','indicators','collection','dashboard'];
const rows=[],captchas=[];
const settle=page=>page.waitForFunction(()=>!document.querySelector('main')?.innerText.includes('正在加载'));
async function verifyFlow(page,route,mode,width){
 const layout=await page.evaluate(route=>{
  const rect=selector=>{const r=document.querySelector(selector)?.getBoundingClientRect();return r?{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom}:null;};
  const data={bottom:rect('.wave-bottom'),filters:rect('.indicator-filters'),indicatorBottom:rect('.indicator-real-bottom')};
  if(route==='waves'){
   const box=document.querySelector('.wave-list .table-scroll').getBoundingClientRect();
   data.visibleRows=[...document.querySelectorAll('.wave-list tbody tr')].filter(el=>{const r=el.getBoundingClientRect();return r.top>=box.top&&r.bottom<=box.bottom+1;}).length;
   data.panels=[...document.querySelectorAll('.wave-bottom>.panel')].map(el=>({x:el.getBoundingClientRect().x,y:el.getBoundingClientRect().y}));
  }
  if(route==='collection')data.flow=[...document.querySelectorAll('.collection-flow > div')].map(el=>({x:el.getBoundingClientRect().x,y:el.getBoundingClientRect().y}));
  return data;
 },route);
 if(route==='waves'){
  assert.equal(layout.visibleRows,6,'six complete wave rows');
  assert.ok(layout.bottom.y<710,'supporting panels enter the first viewport');
  assert.equal(new Set(layout.panels.map(r=>r.y)).size,1,'three panels share a row');
  const names=page.locator('.wave-name');const full=await names.first().textContent();
  assert.equal(await names.first().getAttribute('title'),full);
  await names.nth(1).click();await settle(page);
  assert.equal(await page.locator('.wave-progress-panel .wave-card-context').getAttribute('title'),await names.nth(1).textContent());
  await page.locator('.wave-list').getByRole('button',{name:'下一页',exact:true}).click();
  await page.locator('.wave-list .settings-pager').getByText(/第 2 \/ /).waitFor();
  await page.locator('.wave-list').getByRole('button',{name:'上一页',exact:true}).click();await settle(page);
  await page.locator('.wave-list').getByRole('button',{name:'查看',exact:true}).first().click();
  await page.getByRole('dialog').getByText(full,{exact:true}).waitFor();
  await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.getByRole('link',{name:'指标测评结果',exact:true}).click();await page.locator('.indicator-results').waitFor();
  await page.getByRole('link',{name:'波次列表',exact:true}).click();await names.first().waitFor();
 }else if(route==='indicators'){
  assert.ok(layout.filters.height<65,'single primary filter row');
  assert.ok(layout.indicatorBottom.y<790,'lower cards visible');
  assert.equal(await page.getByLabel('指标搜索').isVisible(),false);
  await page.getByRole('button',{name:'更多筛选'}).click();
  await page.getByLabel('指标搜索').fill('UI审查不存在的指标');
  await page.screenshot({path:`${output}/${mode}-${width}-filters-expanded.png`,animations:'disabled'});
  await page.locator('.indicator-filters').getByRole('button',{name:'查询',exact:true}).click();
  await page.getByText('暂无匹配指标',{exact:true}).waitFor();
  await page.getByRole('button',{name:'收起筛选'}).click();
  assert.equal(await page.getByLabel('指标搜索').inputValue(),'UI审查不存在的指标');
  assert.ok((await page.getByRole('button',{name:'更多筛选'}).textContent()).includes('1'));
  await page.locator('.indicator-filters').getByRole('button',{name:'重置',exact:true}).click();
  await page.locator('.indicator-real-library tbody tr').first().waitFor();
  assert.equal(await page.getByLabel('指标搜索').inputValue(),'');
  assert.equal(await page.getByLabel('指标搜索').isVisible(),false);
  const second=page.locator('.indicator-real-library tbody tr').nth(1);
  const full=await second.locator('td').nth(1).textContent();
  await second.getByRole('button',{name:'查看',exact:true}).click();
  assert.equal(await page.locator('.indicator-detail-name h2').textContent(),full);
 }else if(route==='collection'){
  assert.equal(layout.flow.length,4);assert.equal(new Set(layout.flow.map(r=>r.y)).size,1,'four steps on one row');
  const name=page.locator('.collection-task-name').nth(1);const full=await name.textContent();
  assert.equal(await name.getAttribute('title'),full);
  assert.equal(await name.evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
  await name.click();await page.getByRole('heading',{name:full+' · 任务配置',exact:true}).waitFor();
 }else if(route==='dashboard'){
  const legend=page.locator('.bd-trend-panel .bd-legend > span');
  assert.ok(await legend.count()>0);
  for(const item of await legend.all())assert.ok(await item.getAttribute('title'));
  assert.ok(await page.locator('.bd-radar text title').count()>0,'full radar labels retained');
  await page.getByLabel('趋势范围').selectOption('2');
  assert.equal(await page.getByLabel('趋势范围').inputValue(),'2');
 }
 await settle(page);
 return layout;
}

try{
 for(const mode of ['prototype','live'])for(const [width,height] of [[1672,941],[1366,900]]){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1});
  const ident=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');
  captchas.push(ident);
  const login=await context.request.post(base+'/api/v1/auth/login',{data:{account:'bureau_demo',password:'DemoPass123!',challengeId:ident,code:'ABCDE'}});
  assert.equal(login.status(),200,await login.text());
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  for(const route of routes){
   await page.goto(`${base}/${mode==='live'?'?mode=live':''}#bureau/${route}`);
   await page.locator(`.sidebar a.active[href="#bureau/${route}"]`).waitFor();
   await page.waitForFunction(()=>{const main=document.querySelector('main');return main&&main.innerText.trim().length>35&&!main.innerText.includes('正在加载');});
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
   await page.screenshot({path:`${output}/${mode}-${width}-${route}.png`,fullPage:false,animations:'disabled'});
   const state=await page.evaluate(()=>({title:document.title,heading:document.querySelector('main h1')?.textContent?.trim()||'',mainText:document.querySelector('main')?.innerText.slice(0,600)||'',scrollWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,mainRect:(()=>{const r=document.querySelector('main').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width}})(),loading:!!document.querySelector('.loading,[role="status"]:is(.settings-empty)'),overlay:!!document.querySelector('vite-error-overlay'),brokenImages:[...document.images].filter(img=>!img.complete||!img.naturalWidth).map(img=>img.src)}));
   assert.equal(state.overlay,false);assert.equal(state.loading,false);assert.deepEqual(state.brokenImages,[]);assert.ok(state.heading);assert.ok(state.scrollWidth<=state.viewportWidth);
   const layout=await verifyFlow(page,route,mode,width);
   rows.push({mode,width,route,state,layout,interaction:'passed'});
  }
  assert.deepEqual(errors,[]);rows.push({mode,width,errors});
  await context.close();
 }
 writeFileSync(`${output}/capture.json`,JSON.stringify(rows,null,2));
 console.log(`Captured ${rows.filter(row=>row.route).length} current bureau page states`);
}finally{
 await browser.close();
 if(captchas.length)python(`from sqlalchemy import delete;from app.db import SessionLocal;from app.models import Captcha;db=SessionLocal();db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()`);
}
