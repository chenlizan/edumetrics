import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw new Error('前端调测只能使用5173端口');
const evidence='docs/product-design/evidence/analysis-evaluation';mkdirSync(evidence,{recursive:true});
// No Browser plugin skill in this session; use the repository Playwright fixtures in isolated contexts.
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const checks=[];
async function capture(page,path){await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});await page.screenshot({path,fullPage:true,animations:'disabled'});}
async function session(){
 const context=await browser.newContext({viewport:{width:1672,height:941},acceptDownloads:true});
 const code='from datetime import timedelta; from app.db import SessionLocal; from app.models import Captcha,utcnow; from app.security import token_hash,new_id; db=SessionLocal(); ident=new_id(); db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5))); db.commit(); print(ident)';
 const id=execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
 const response=await context.request.post(base+'/api/v1/auth/login',{data:{account:'bureau_demo',password:'DemoPass123!',challengeId:id,code:'ABCDE'}});assert.equal(response.status(),200);
 return context;
}
async function download(page,button,filename){const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);await file.saveAs(`${evidence}/${filename}`);return readFileSync(`${evidence}/${filename}`,'utf8');}
try {
 for(const mode of ['prototype','live']){
  const context=await session(); const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('503'))errors.push(m.text());});
  await page.goto(`${base}/${mode==='live'?'?mode=live':''}#bureau/analysis`);
  await page.getByRole('heading',{name:'分析评价中心',exact:true}).waitFor();
  await page.locator('.ae-school-table tbody tr').first().waitFor();
  assert.equal(await page.title(),'学生核心素养发展监测平台');
  const options=await(await context.request.get(base+'/api/v1/analysis/options')).json();
  const wave=options.waves.find(w=>w.mode==='fixed'&&w.name.includes('2024年秋季'))||options.waves.find(w=>w.mode==='fixed');assert(wave);
  await page.getByLabel('波次',{exact:true}).selectOption(wave.id);
  await Promise.all([page.waitForResponse(r=>r.url().includes('/analysis?')&&r.status()===200),page.getByRole('button',{name:'查询',exact:true}).click()]);
  await page.locator('.ae-school-table tbody tr').first().waitFor();
  const data=await(await context.request.get(base+`/api/v1/analysis?waveId=${wave.id}`)).json();
  const measured=data.schools.filter(s=>s.count>0);assert(measured.length>=2);
  for(const [width,height] of [[1672,941],[1366,900]]){
   await page.setViewportSize({width,height});await capture(page,`${evidence}/${mode}-${width}.png`);
   const dimensions=await page.evaluate(()=>({width:innerWidth,docWidth:document.documentElement.scrollWidth,brokenImages:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,charts:document.querySelectorAll('svg.ae-chart').length}));
   assert(dimensions.docWidth<=width,JSON.stringify(dimensions));assert.equal(dimensions.brokenImages,0);assert.equal(dimensions.charts,3);
   checks.push({mode,viewport:[width,height],dimensions,identity:'分析评价中心',console:errors});
  }
  if(process.env.ANALYSIS_CAPTURE_ONLY==='1'){await context.close();continue;}
  await page.setViewportSize({width:1672,height:941});
  await page.getByRole('button',{name:'查看更多',exact:true}).click();await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/有效样本/);await page.keyboard.press('Escape');
  await page.getByLabel('散点学校范围').selectOption('attention');await page.getByLabel('散点学校范围').selectOption('all');
  await page.getByLabel('分布分组').selectOption('grade');await page.getByRole('tab',{name:'公平与差异分析',exact:true}).click();assert.match(await page.locator('#analysis-content').innerText(),/群体差异分析明细/);await page.getByLabel('分布分组').selectOption('stage');
  await page.getByRole('tab',{name:'增值评价',exact:true}).click();assert.match(await page.locator('#analysis-content').innerText(),/正式增值模型尚未配置/);
  await page.getByRole('tab',{name:'学校对比分析',exact:true}).click();await page.getByLabel('添加对比学校').selectOption(measured[0].id);await page.getByLabel('添加对比学校').selectOption(measured[1].id);assert.equal(await page.locator('.ae-bottom table tbody tr').count(),2);
  await capture(page,`${evidence}/${mode}-comparison.png`);
  await page.getByRole('tab',{name:'区域分析报告',exact:true}).click();
  await page.getByLabel('搜索学校名称',{exact:true}).fill(measured[0].name);assert.equal(await page.locator('.ae-school-table tbody tr').count(),1);
  await page.getByRole('button',{name:'查看报告',exact:true}).click();await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/尚未保存/);await page.keyboard.press('Escape');
  await page.getByLabel('搜索学校名称',{exact:true}).fill('不存在的学校xyz');await page.getByText('没有符合条件的学校',{exact:true}).waitFor();await capture(page,`${evidence}/${mode}-empty.png`);
  await page.getByLabel('搜索学校名称',{exact:true}).fill('');
  if(data.schools.length>10){await page.getByRole('button',{name:'下一页',exact:true}).click();assert.match(await page.locator('.settings-pager').innerText(),/第 2/);await page.getByRole('button',{name:'上一页',exact:true}).click();}
  const csv=await download(page,page.getByRole('button',{name:'导出分析',exact:true}),`${mode}-analysis.csv`);assert(csv.includes(measured[0].name)&&csv.includes('总体标准差'));
  const svg=await download(page,page.getByRole('button',{name:'下载图表',exact:true}),`${mode}-charts.svg`);assert(svg.includes(wave.name)&&svg.includes('viewBox="0 0 1350 360"'));
  await page.getByRole('button',{name:'一键生成报告',exact:true}).click();await page.getByRole('heading',{name:'已保存的区域分析报告',exact:true}).waitFor();
  assert(await page.getByRole('button',{name:'下载报告 HTML',exact:true}).evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}));
  await capture(page,`${evidence}/${mode}-report.png`);
  const html=await download(page,page.getByRole('button',{name:'下载报告 HTML',exact:true}),`${mode}-report.html`);assert(html.includes(wave.name)&&html.includes(measured[0].name));
  await page.getByRole('button',{name:'返回报告历史',exact:true}).click();await page.locator('.ae-report-list>button').first().click();await page.getByRole('heading',{name:'已保存的区域分析报告',exact:true}).waitFor();await page.keyboard.press('Escape');
  await page.getByLabel('学校范围',{exact:true}).selectOption(measured[0].id);await page.getByLabel('指标主题',{exact:true}).selectOption('dimension-0');
  await Promise.all([page.waitForResponse(r=>r.url().includes('/analysis?')&&r.status()===200),page.getByRole('button',{name:'查询',exact:true}).click()]);await page.locator('.ae-school-table tbody tr').first().waitFor();assert.equal(await page.locator('.ae-school-table tbody tr').count(),1);
  await page.route('**/api/v1/analysis?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'分析服务暂不可用，请重试'})}));
  await page.getByRole('button',{name:'重置',exact:true}).click();await page.getByRole('alert').filter({hasText:'分析服务暂不可用'}).waitFor();await capture(page,`${evidence}/${mode}-error.png`);
  await page.unroute('**/api/v1/analysis?*');await page.getByRole('button',{name:'重试',exact:true}).click();await page.locator('.ae-school-table tbody tr').first().waitFor();
  assert.deepEqual(errors,[]);
  checks.push({mode,interactions:['筛选查询与主题','三图与两种分组','四标签','两校比较','排名口径弹窗','学校详情','学校搜索与空结果','列表分页','CSV下载','SVG下载','报告生成/历史/HTML下载','503重试'],passed:true});
  await context.close();
 }
 // Dense visual fixture is isolated in the browser; no generated results are written to the database.
 if(process.env.ANALYSIS_CAPTURE_ONLY!=='1'){
  const context=await session();const page=await context.newPage();
  const options=await(await context.request.get(base+'/api/v1/analysis/options')).json();
  const wave=options.waves.find(w=>w.mode==='fixed'&&w.name.includes('2024年秋季'));
  const source=await(await context.request.get(base+`/api/v1/analysis?waveId=${wave.id}`)).json();
  const names=['西湖区实验中学','文一中学','学军中学','之江一中','西溪中学','求是中学','十五中学','留下中学','转塘中学','三墩中学','测试长名称学校（用于检验布局与省略）','测试学校十二'];
  const fixture={...source,schools:names.map((name,i)=>({id:`fixture-${i}`,name,rank:i+1,students:120,count:100,missing:20,pairs:80,average:89.2-i*2.1,delta:i<6?12.4-i*1.7:-2-i,dispersion:8+i*.5,attention:i%3===0?4:0,suppressed:false,distribution:[20,35,25,20]})),summary:{...source.summary,students:1440,count:1200,missing:240,pairs:960,average:78.6,delta:2.1,dispersion:12.4,attention:16,attentionSchools:4,reports:124,monthReports:15}};
  fixture.groups={stage:['小学','初中','高中','当前范围'].map((name,i)=>({name,students:300,count:280,missing:20,pairs:200,average:78,delta:2,dispersion:12,attention:2,suppressed:false,distribution:[[20,33,18,29],[13,36,22,29],[17,40,25,18],[16,33,20,31]][i]})),grade:source.groups.grade};
  fixture.findings=['当前范围共12所学校、1440名学生，所选主题有效1200人，缺测240人。','综合指数均分78.6，分数离散度12.4分。','同口径配对960人，平均变化2.1分。','4所学校含关注学生，共16人。','本画面为隔离的浏览器测试数据，用于验收满图表和长名称布局，不是实际业务结果。'];
  await page.route('**/api/v1/analysis?*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)}));
  await page.goto(base+'/#bureau/analysis');await page.locator('.ae-school-table tbody tr').first().waitFor();
  await page.getByLabel('波次',{exact:true}).selectOption(wave.id);await Promise.all([page.waitForResponse(r=>r.url().includes('/analysis?')),page.getByRole('button',{name:'查询',exact:true}).click()]);await page.locator('.ae-school-table tbody tr').first().waitFor();
  for(const [width,height] of [[1672,941],[1366,900]]){await page.setViewportSize({width,height});await capture(page,`${evidence}/fixture-${width}.png`);assert((await page.evaluate(()=>document.documentElement.scrollWidth))<=width);}
  checks.push({fixture:'dense browser-only response',viewports:[1672,1366],passed:true});await context.close();
 }
 writeFileSync(`${evidence}/checks.json`,JSON.stringify(checks,null,2));console.log('analysis evaluation QA passed',JSON.stringify(checks));
}finally{await browser.close();}
