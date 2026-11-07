import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';

// Invoked from bureau-dashboard.mjs so seed ownership and cleanup stay in one place.
// Browser plugin not available: repository Playwright, real API, isolated region/context.
export async function verifyDenseBureau({page,context,base,mode,fixture}) {
 const evidence='docs/product-design/evidence/bureau-final-acceptance';
 mkdirSync(evidence,{recursive:true});
 const checks=[];
 const get=async path=>{const r=await context.request.get(base+'/api/v1/'+path);assert.equal(r.status(),200,await r.text());return r.json();};
 const capture=async name=>{await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});await page.screenshot({path:`${evidence}/${mode}-${name}.png`,fullPage:!name.includes('dialog'),animations:'disabled'});};
 const health=async()=>{
  assert.equal(await page.title(),'学生核心素养发展监测平台');
  const state=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,overlay:!!document.querySelector('vite-error-overlay'),broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length}));
  assert(state.scroll<=state.width,JSON.stringify(state));assert.equal(state.overlay,false);assert.equal(state.broken,0);return state;
 };
 const dialogCheck=async()=>{
  const dialog=page.getByRole('dialog');await dialog.waitFor();
  const bounds=await dialog.boundingBox();const viewport=page.viewportSize();
  assert(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=viewport.width&&bounds.y+bounds.height<=viewport.height,'Dialog remains within viewport');
  assert(await dialog.getByRole('button',{name:'关闭弹窗',exact:true}).isVisible());
 };
 const url=route=>`${base}/${mode==='live'?'?mode=live':''}#bureau/${route}`;
 const wave=fixture.waves[3];
 const list=await get(`student-archives?waveId=${wave}`);
 assert.equal(list.total,86);assert.equal(list.summary.scoreCount,86);assert.equal(list.summary.completeRate,97.7);
 const zero=await get(`student-archives/${fixture.students[0]}?waveId=${wave}`);
 assert.equal(zero.current.score,0);assert.equal(zero.current.scores[0],null);assert.equal(zero.subjects[0].score,0);assert.equal(zero.trend.length,4);
 const selected=list.items.find(r=>r.score>0);
 const measured=await get(`student-archives/${fixture.students[1]}?waveId=${wave}`);
 assert.equal(measured.current.score,71);assert.equal(measured.delta,5);assert.equal(measured.subjects.length,6);
 for(const [width,height] of [[1672,941],[1366,900]]) {
  await page.setViewportSize({width,height});
  await page.goto(url('dashboard'));await page.locator('.bd-trend circle').first().waitFor();await capture(`dashboard-${width}`);
  checks.push({page:'dashboard',...(await health())});
  await page.goto(url('students'));await page.locator('.archive-roster tbody tr').nth(14).waitFor();
  // Select a fully populated student from the real roster, retaining the unfiltered 86-person list.
  await page.getByRole('button',{name:selected.name,exact:true}).click();
  await page.locator('.archive-identity h2').filter({hasText:selected.name}).waitFor();
  assert.equal(await page.locator('.archive-profile-score>b').innerText(),String(selected.score));
  assert.equal(await page.locator('.archive-timeline>div').count(),4);
  assert.equal(await page.locator('.archive-subjects tbody tr').count(),6);
  await capture(`students-${width}`);checks.push({page:'students',...(await health()),roster:86,visibleRows:15,score:selected.score,trend:4,subjects:6});
  await page.getByRole('button',{name:'查看完整档案',exact:true}).click();await dialogCheck();
  assert.equal(await page.locator('.archive-history tbody tr').count(),5);await capture(`student-dialog-${width}`);await page.keyboard.press('Escape');
  const first=await page.locator('.archive-roster tbody tr').first().innerText();
  await page.getByRole('button',{name:'下一页',exact:true}).click();
  await page.waitForFunction(old=>{const row=document.querySelector('.archive-roster tbody tr');return row&&row.innerText!==old;},first);
  await page.locator('.archive-roster tbody tr').nth(14).waitFor();
  assert.equal(await page.locator('.archive-roster tbody tr').count(),15);
  await page.getByRole('tab',{name:'学科能力对比',exact:true}).click();await page.locator('.archive-comparison').scrollIntoViewIfNeeded();await capture(`student-comparison-${width}`);
  await page.goto(url('analysis'));await page.locator('.ae-school-table tbody tr').nth(7).waitFor();
  const data=await get(`analysis?waveId=${wave}`);assert.equal(data.summary.students,86);assert.equal(data.summary.count,86);assert.equal(data.summary.pairs,86);assert.equal(data.schools.length,8);
  assert.equal(data.schools.filter(s=>!s.suppressed).length,7);assert.equal(data.schools.find(s=>s.name==='小样本校').suppressed,true);
  assert.equal(await page.locator('svg.ae-chart').count(),3);await capture(`analysis-${width}`);checks.push({page:'analysis',...(await health()),students:86,schools:8,unsuppressedSchools:7,pairs:86});
  await page.getByRole('button',{name:'查看更多',exact:true}).click();await dialogCheck();await capture(`analysis-dialog-${width}`);await page.keyboard.press('Escape');
  await page.getByRole('tab',{name:'学校对比分析',exact:true}).click();
  await page.getByLabel('添加对比学校').selectOption(fixture.schools[0]);await page.getByLabel('添加对比学校').selectOption(fixture.schools[1]);
  assert.equal(await page.locator('.ae-bottom table tbody tr').count(),2);await page.locator('.ae-bottom').scrollIntoViewIfNeeded();await capture(`analysis-comparison-${width}`);
 }
 writeFileSync(`${evidence}/${mode}-dense-checks.json`,JSON.stringify({source:'isolated MySQL region; no successful API response mocks',checks},null,2));
 console.log('Dense bureau acceptance passed',mode,checks);
}
