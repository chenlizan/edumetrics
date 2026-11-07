import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
// Browser plugin not available. All navigation uses the required desktop frontend port.
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw Error('前端仅允许5173');
const evidence='docs/product-design/evidence/demo-data';
mkdirSync(evidence,{recursive:true});
const routes={
 bureau:['dashboard','collection','waves','indicators','students','analysis','intervention','governance','settings'],
 school:['overview','collection','waves','classes','students','analysis','intervention','reports','settings'],
 teacher:['workbench','classes','students','analysis','intervention','communication','tasks','collection'],
 student:['overview','archive','academic','literacy','tasks','feedback'],
};
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const records=[],dataChecks=[];
try{
 for(const role of (process.env.QA_ROLES?.split(',')||Object.keys(routes)))for(const mode of ['prototype','live'])for(const [width,height]of [[1672,941],[1366,900]]){
  const context=await browser.newContext({viewport:{width,height}});
  const challenge=execFileSync('docker',['compose','exec','-T','api','python','-c','from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)'],{encoding:'utf8'}).trim();
  const login=await context.request.post(base+'/api/v1/auth/login',{data:{account:role+'_demo',password:'DemoPass123!',challengeId:challenge,code:'ABCDE'}});
  assert.equal(login.status(),200,await login.text());
  const page=await context.newPage();
  let errors=[],responses=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text());});
  page.on('response',r=>{if(r.url().includes('/api/v1/')&&r.status()>=400)responses.push({url:r.url(),status:r.status()});});
  const get=async(path)=>{const r=await context.request.get(base+'/api/v1/'+path);assert.equal(r.status(),200,await r.text());return r.json();};
  if(mode==='prototype'&&width===1672){
   if(role==='bureau'){
    const summary=await get('bureau-dashboard');
    assert.deepEqual([summary.summary.schools,summary.summary.students,summary.summary.completed],[2,96,92]);
    assert.equal((await get('indicators/summary')).total,18);
    assert.equal((await get('schools')).total,2);
    assert.equal((await get('students')).total,96);
    dataChecks.push({role,students:96,completed:92,schools:2});
   }else if(role==='school'||role==='teacher'){
    const pupils=await get('students');assert.equal(pupils.total,48);dataChecks.push({role,students:48});
   }else{const pupils=await get('students');assert.equal(pupils.total,1);dataChecks.push({role,students:1});}
  }
  for(const route of [...routes[role],...(role==='bureau'&&mode==='live'?['imports']:[])]){
   errors=[];responses=[];
   const url=base+'/'+(mode==='live'?'?mode=live':'')+`#${role}/${route}`;
   await page.goto(url);
   await page.locator(`aside a[href="#${role}/${route}"][aria-current="page"]`).waitFor();
   await page.locator('main h1').first().waitFor();
   await page.waitForLoadState('networkidle');
   await page.waitForFunction(()=>!document.querySelector('main')?.innerText.includes('正在加载'),null,{timeout:15000});
   assert.equal(new URL(page.url()).hash,`#${role}/${route}`);
   assert.equal(await page.title(),'学生核心素养发展监测平台');
   const body=await page.locator('main').innerText();
   if(body.length<=100){await page.screenshot({path:`${evidence}/failure-${role}-${route}.png`,fullPage:true});console.log({body,errors,responses});}
   assert(body.length>100,`${role}/${route}: empty`);
   assert(!/E2E[ICh_-]?\d|分页学校|验收学生|采集验收|成长验收|UNKNOWN|NaN|undefined|教师回复 [a-f0-9]{8}|学生消息 [a-f0-9]{8}/i.test(body),`${role}/${route}: fixture text`);
   assert.equal(await page.locator('vite-error-overlay').count(),0);
   assert.deepEqual(errors,[],`${role}/${route}`);assert.deepEqual(responses,[],`${role}/${route}`);
   const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
   assert(layout.scroll<=layout.width+1,`${role}/${route} overflow ${JSON.stringify(layout)}`);
   const screenshot=`${role}-${route}-${mode}-${width}.png`;
   await page.screenshot({path:`${evidence}/${screenshot}`,fullPage:true});
   records.push({role,route,mode,width,height,heading:await page.locator('main h1').first().innerText(),passed:true,screenshot,errors,responses});
   writeFileSync(evidence+'/page-checks.json',JSON.stringify({browser:'Chrome/Playwright; Browser plugin not available',records,dataChecks},null,2));
  }
  await context.close();console.log(`${role} ${mode} ${width}: ${routes[role].length} pages passed`);
 }
 console.log(JSON.stringify({passed:records.length,dataChecks}));
}finally{await browser.close();}
