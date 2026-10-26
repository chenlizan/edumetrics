import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw Error('前端仅5173');
// Browser plugin not available; use the repository Playwright/Chrome workflow.
const phase=process.env.SHELL_PHASE||'after',folder='docs/product-design/evidence/bureau-shell';mkdirSync(folder,{recursive:true});
const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}),captchas=[],results=[];
try{for(const mode of ['prototype','live']){
 const context=await browser.newContext();const id=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');captchas.push(id);
 const login=await context.request.post(base+'/api/v1/auth/login',{data:{account:'bureau_demo',password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(login.status(),200);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 for(const [width,height] of [[1672,941],[1366,900]]){
  await page.setViewportSize({width,height});await page.goto(base+'/'+(mode==='live'?'?mode=live':'')+'#bureau/dashboard');await page.locator('.bureau-dashboard>.metrics').waitFor();
  const routes=['dashboard','collection','dashboard','waves','indicators','students','analysis','intervention','governance','settings',...(mode==='live'?['imports']:[]),'dashboard','collection','dashboard'];let baseline;
  for(const [index,route] of routes.entries()){
   if(index)await page.locator(`.sidebar a[href="#bureau/${route}"]`).click();
   await page.locator(`.sidebar a[href="#bureau/${route}"][aria-current=page],.sidebar a.active[href="#bureau/${route}"]`).waitFor();
   await page.waitForFunction(()=>document.querySelector('main')?.innerText.trim().length>20&&!document.querySelector('main')?.innerText.includes('正在加载'));
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
   const dims=await page.evaluate(()=>{const rect=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect(),c=getComputedStyle(e);return {x:r.x,y:r.y,width:r.width,height:r.height,font:c.fontSize,gap:c.gap};};return {header:rect('.app-header'),brand:rect('.brand'),logo:rect('.brand img'),sidebar:rect('.sidebar'),item:rect('.sidebar a'),icon:rect('.sidebar a svg'),mainX:document.querySelector('main').getBoundingClientRect().x,padding:getComputedStyle(document.querySelector('main')).padding,clientWidth:document.documentElement.clientWidth,overflow:document.documentElement.scrollWidth>innerWidth,overlay:!!document.querySelector('vite-error-overlay')};});
   if(!baseline)baseline=dims;
   results.push({mode,width,route,index,dims});
   if(phase==='after'){assert.deepEqual(dims,baseline,`${mode} ${width} ${route}: shell moved`);assert.equal(dims.overflow,false);assert.equal(dims.overlay,false);}
   if(index<3)await page.screenshot({path:`${folder}/${phase}-${mode}-${width}-${index}-${route}.png`,fullPage:false});
  }
 }
 assert.deepEqual(errors,[]);await context.close();
}writeFileSync(`${folder}/${phase}-measurements.json`,JSON.stringify(results,null,2));console.log(`${phase}: ${results.length} bureau navigation measurements complete`);
}finally{await browser.close();if(captchas.length)python(`from sqlalchemy import delete;from app.db import SessionLocal;from app.models import Captcha;db=SessionLocal();db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()`);}
