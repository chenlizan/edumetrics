import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
// Browser plugin not available. Flow: indicator modules -> contextual help -> original action.
const base=process.env.E2E_URL || 'http://localhost:5173';
if(new URL(base).port!=='5173') throw Error('前端调测只能使用5173端口');
const evidence='docs/product-design/evidence/indicator-help';
mkdirSync(evidence,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const results=[];
try {
 for(const mode of ['prototype','live']) for(const [width,height] of [[1672,941],[1366,900]]) {
  const context=await browser.newContext({viewport:{width,height}});
  const id=execFileSync('docker',['compose','exec','-T','api','python','-c','from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)'],{encoding:'utf8'}).trim();
  const login=await context.request.post(base+'/api/v1/auth/login',{data:{account:'bureau_demo',password:'DemoPass123!',challengeId:id,code:'ABCDE'}});
  assert.equal(login.status(),200,await login.text());
  const page=await context.newPage(),errors=[],writes=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text());});
  page.on('request',r=>{if(r.method()!=='GET' && /\/api\/v1\/(indicator|imports)/.test(r.url()))writes.push(r.url());});
  await page.goto(base+'/'+(mode==='live'?'?mode=live':'')+'#bureau/indicators');
  assert.equal(await page.title(),'学生核心素养发展监测平台');
  assert.match(page.url(),/#bureau\/indicators/);
  await page.getByRole('heading',{name:'指标体系管理'}).waitFor();
  await page.locator('.indicator-real-library tbody tr').first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const tooltip=page.getByRole('tooltip');
  const help=name=>page.getByRole('button',{name:name+'帮助',exact:true});
  const settle=()=>page.waitForTimeout(210);
  const bounded=async()=>{
   const b=await tooltip.boundingBox();assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=width&&b.y+b.height<=height,'tooltip stays in viewport');
   assert.ok(await tooltip.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),'tooltip not clipped/covered');
  };
  await page.screenshot({path:`${evidence}/${mode}-${width}-overview.png`});
  for(const name of ['使用顺序','筛选与查询','配置概览','指标库','三类指标怎么选','指标详情','量表 / 工具管理','主题与维度']) {
   await help(name).hover();await tooltip.waitFor();await bounded();
   assert.equal(await tooltip.locator('strong').innerText(),name);
   assert.equal(await help(name).getAttribute('aria-describedby'),await tooltip.getAttribute('id'));
   await tooltip.hover();await settle();assert.equal(await tooltip.count(),1);
   if(name==='量表 / 工具管理')await page.screenshot({path:`${evidence}/${mode}-${width}-tools-help.png`});
   await page.mouse.move(0,0);await settle();assert.equal(await tooltip.count(),0);
  }
  // Keyboard focus and Escape leave the page intact, with a visible focus target.
  await help('使用顺序').focus();await tooltip.waitFor();
  await help('使用顺序').hover();await page.mouse.move(0,0);await settle();assert.equal(await tooltip.count(),1,'keyboard focus keeps help readable');
  await page.keyboard.press('Escape');assert.equal(await tooltip.count(),0);
  await page.keyboard.press('Tab');assert.equal(await tooltip.count(),0);
  await help('筛选与查询').focus();await tooltip.waitFor();assert.equal(await tooltip.locator('strong').innerText(),'筛选与查询');
  await page.keyboard.press('Escape');
  await help('指标库').hover();await tooltip.waitFor();await page.setViewportSize({width:width-20,height});await settle();assert.equal(await tooltip.count(),0);await page.setViewportSize({width,height});
  await help('指标库').click();await tooltip.waitFor();await page.mouse.click(10,65);await settle();assert.equal(await tooltip.count(),0);
  for(const name of ['新增指标','批量导入','版本发布','导出指标','版本历史']){
   const b=page.getByRole('button',{name,exact:true});await b.hover();await tooltip.waitFor();await bounded();
   assert.ok(await b.getAttribute('aria-describedby'));
   if(name==='版本发布')await page.screenshot({path:`${evidence}/${mode}-${width}-publish-help.png`});
   await page.mouse.move(0,0);await settle();
  }
  await page.getByRole('button',{name:'新增指标',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.waitFor();await settle();assert.equal(await tooltip.count(),0);
  await dialog.getByLabel('配置名称').fill('提示交互检查（未保存）');
  await help('指标配置要点').hover();await tooltip.waitFor();await bounded();
  await page.screenshot({path:`${evidence}/${mode}-${width}-form-help.png`});
  await page.keyboard.press('Escape');assert.equal(await tooltip.count(),0);assert.equal(await dialog.count(),1);
  assert.equal(await dialog.getByLabel('配置名称').inputValue(),'提示交互检查（未保存）');
  await help('权重与计分').hover();await tooltip.waitFor();await bounded();
  await page.mouse.wheel(0,-140);await settle();assert.equal(await tooltip.count(),0);
  await dialog.getByRole('button',{name:'取消',exact:true}).click();
  for(const [button,guide] of [['批量导入','批量导入指标'],['版本发布','版本发布'],['版本历史','版本历史'],['管理工具','量表 / 工具管理'],['管理主题／维度','主题与维度']]){
   await page.getByRole('button',{name:button,exact:true}).click();await dialog.waitFor();
   await dialog.getByRole('button',{name:guide+'帮助',exact:true}).hover();await tooltip.waitFor();await bounded();await page.keyboard.press('Escape');
   if(button==='管理主题／维度'){
    await dialog.getByRole('tab',{name:'维度',exact:true}).click();await help('维度管理').hover();await tooltip.waitFor();await bounded();await page.keyboard.press('Escape');
   }
   await dialog.getByRole('button',{name:'关闭弹窗',exact:true}).click();
  }
  assert.deepEqual(writes,[],'help and cancelled forms must not mutate catalogue');
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('vite-error-overlay').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  results.push({mode,width,height,passed:true,errors,writes});
  console.log(`${mode} ${width}×${height}: passed`);await context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify({flow:'指标体系模块 → 悬停／聚焦提示 → 原操作及取消',browser:'Chrome / Playwright; Browser plugin not available',results},null,2));
} finally {await browser.close();}
