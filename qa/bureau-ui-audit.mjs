import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';

const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const output='docs/product-design/evidence/bureau-ui-audit';
mkdirSync(output,{recursive:true});
const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const routes=['dashboard','collection','waves','indicators','students','analysis','intervention','governance','settings'];
const rows=[],captchas=[];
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
   rows.push({mode,width,route,state});
  }
  rows.push({mode,width,errors});
  await context.close();
 }
 writeFileSync(`${output}/capture.json`,JSON.stringify(rows,null,2));
 console.log(`Captured ${rows.filter(row=>row.route).length} current bureau page states`);
}finally{
 await browser.close();
 if(captchas.length)python(`from sqlalchemy import delete;from app.db import SessionLocal;from app.models import Captcha;db=SessionLocal();db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()`);
}
