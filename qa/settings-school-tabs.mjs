import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {chromium} from 'playwright';

const base = process.env.E2E_URL || 'http://localhost:5173';
if (new URL(base).port !== '5173') throw Error('前端调测只能使用 5173 端口');
// Browser plugin not available. Reuse project Playwright and desktop Chrome.
// Flow: settings -> school management -> category -> scoped content -> school drilldown.
const evidence = 'docs/product-design/evidence/settings-school-tabs';
mkdirSync(evidence, {recursive:true});
const python = code => execFileSync('docker', ['compose','exec','-T','api','python','-c',code], {encoding:'utf8'}).trim();
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const captchas = [], results = [];
async function session(role, mode, width, height) {
  const context = await browser.newContext({viewport:{width,height}});
  const id = python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');
  captchas.push(id);
  const login = await context.request.post(base+'/api/v1/auth/login', {data:{account:role+'_demo',password:'DemoPass123!',challengeId:id,code:'ABCDE'}});
  assert.equal(login.status(),200,await login.text());
  const page = await context.newPage(), errors = [], expectedErrors = [];
  page.on('pageerror',e => errors.push(e.message));
  page.on('console',m => {
    if (m.type() === 'error') (m.text().includes('503') ? expectedErrors : errors).push(m.text());
  });
  const url = base+'/'+(mode === 'live' ? '?mode=live' : '')+`#${role}/settings?tab=schools`;
  await page.goto(url);
  assert.equal(await page.title(),'学生核心素养发展监测平台');
  assert.match(page.url(),new RegExp(`#${role}/settings`));
  await page.getByRole('heading',{name:'系统设置',exact:true}).waitFor();
  const tabs = page.getByRole('tablist',{name:'学校管理分类'});
  const panel = page.getByRole('tabpanel');
  const tab = name => tabs.getByRole('tab',{name,exact:true});
  const selected = async name => {
    await page.waitForFunction(label => [...document.querySelectorAll('.school-section-tabs button')].some(b => b.textContent.trim() === label && b.getAttribute('aria-selected') === 'true'), name);
    assert.equal(await tabs.locator('[aria-selected="true"]').count(),1);
    assert.equal(await tab(name).isEnabled(),true);
    assert.equal(await panel.getAttribute('aria-labelledby'),await tab(name).getAttribute('id'));
  };
  const ready = async () => {
    await page.waitForFunction(() => {
      const p = document.querySelector('#school-section-panel');
      return p && !p.querySelector('[role="status"],[role="alert"]') && (p.querySelector('tbody tr,.settings-empty,.school-catalog-empty'));
    });
  };
  const capture = async name => {
    await ready();
    await page.evaluate(async () => {await document.fonts.ready;await Promise.all([...document.images].map(i => i.decode().catch(() => {})));});
    assert.equal(await page.locator('vite-error-overlay').count(),0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    const path = `${evidence}/${role}-${mode}-${width}-${name}.png`;
    await page.screenshot({path,animations:'disabled'});
    return path;
  };
  return {context,page,tabs,panel,tab,selected,ready,capture,errors,expectedErrors,url};
}

try {
  for (const role of ['bureau','school']) for (const mode of ['prototype','live']) for (const [width,height] of [[1672,941],[1366,900]]) {
    const s = await session(role,mode,width,height);
    const {page,panel,tab,selected,ready,capture} = s;
    await selected('学校列表');await ready();
    const tabOrigin = await s.tabs.boundingBox();
    const catalogResponse = await s.context.request.get(base+'/api/v1/settings/school-catalog');
    assert.equal(catalogResponse.status(),200);
    const catalog = await catalogResponse.json();
    const schools = await (await s.context.request.get(base+'/api/v1/schools?size=1')).json();
    assert.equal(catalog.totalSchools,schools.total);
    if (role === 'school') assert.equal(catalog.totalSchools,1);
    const screenshots = [];
    await tab('行政区划').click();await selected('行政区划');await ready();
    const catalogTabOrigin = await s.tabs.boundingBox();
    assert.ok(Math.abs(catalogTabOrigin.x-tabOrigin.x) < 1 && Math.abs(catalogTabOrigin.y-tabOrigin.y) < 1,'Category controls should stay in place when switching');
    assert.equal(await panel.locator('tbody tr').count(),catalog.regions.length);
    for (const row of catalog.regions) assert.match(await panel.innerText(),new RegExp(`${row.schools} 所`));
    if (role === 'bureau') screenshots.push(await capture('regions'));
    await tab('学校类型').click();await selected('学校类型');
    await ready();
    assert.equal(await panel.locator('tbody tr').count(),catalog.schoolTypes.items.length);
    assert.match(await panel.innerText(),new RegExp(`共 ${catalog.totalSchools} 所学校`));
    if (role === 'bureau') screenshots.push(await capture('types'));
    await page.reload();await selected('学校类型');await ready();
    await tab('学段管理').click();await selected('学段管理');await ready();
    assert.equal(await panel.locator('tbody tr').count(),catalog.stages.length);
    screenshots.push(await capture('stages'));
    await page.goBack();await selected('学校类型');
    await page.goForward();await selected('学段管理');await ready();
    // Keyboard selection, focus, and wraparound follow the tab pattern.
    await tab('学段管理').focus();await page.keyboard.press('ArrowRight');await selected('学校列表');
    assert.equal(await tab('学校列表').evaluate(e => e === document.activeElement),true);
    await page.keyboard.press('End');await selected('学段管理');
    await page.keyboard.press('Home');await selected('学校列表');await ready();
    // A normal category roundtrip preserves the list's search.
    await page.getByLabel('搜索学校名称',{exact:true}).fill('不存在的学校-分类验收');
    await page.getByRole('button',{name:'查询',exact:true}).click();
    await panel.getByText('暂无学校记录',{exact:true}).waitFor();
    await tab('行政区划').click();await ready();
    assert.match(await panel.innerText(),new RegExp(`${catalog.totalSchools} 所`));
    await tab('学校列表').click();await selected('学校列表');
    assert.equal(await page.getByLabel('搜索学校名称',{exact:true}).inputValue(),'不存在的学校-分类验收');
    // Explicit drilldown clears unrelated search and applies the chosen scope.
    await tab('行政区划').click();await ready();
    await panel.getByRole('button',{name:'查看学校',exact:true}).first().click();await selected('学校列表');await ready();
    assert.equal(await page.getByLabel('搜索学校名称',{exact:true}).inputValue(),'');
    assert.equal(await page.getByLabel('筛选行政区',{exact:true}).inputValue(),catalog.regions[0].id);
    const stage = catalog.stages.find(row => row.name);
    if (stage) {
      await tab('学段管理').click();await ready();
      const row = panel.locator('tbody tr').filter({has:page.getByRole('cell',{name:stage.name,exact:true})});
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url().includes('/api/v1/schools?') && new URL(r.url()).searchParams.get('stageMatch') === 'exact'),
        row.getByRole('button',{name:'查看学校',exact:true}).click(),
      ]);
      assert.equal((await response.json()).total,stage.schools);
      await selected('学校列表');await ready();
      assert.equal(await page.getByLabel('筛选学段',{exact:true}).inputValue(),stage.name);
    }
    await tab('学校类型').click();await ready();
    await panel.getByRole('button',{name:'查看全部学校',exact:true}).click();await ready();
    assert.equal(await page.getByLabel('筛选学段',{exact:true}).inputValue(),'');
    assert.equal(await page.getByLabel('筛选行政区',{exact:true}).inputValue(),'');
    await page.getByRole('tab',{name:'角色说明',exact:true}).click();
    await page.getByRole('heading',{name:'四类固定角色',exact:true}).waitFor();
    await page.getByRole('tab',{name:'学校管理',exact:true}).click();await selected('学校列表');await ready();
    assert.deepEqual(s.errors,[]);assert.deepEqual(s.expectedErrors,[]);
    results.push({role,mode,width,height,status:'passed',screenshots,checks:['identity','not-blank','no-overlay','console','overflow','four-tabs','reload','history','keyboard','scope','search-preservation','drilldown','parent-tabs']});
    await s.context.close();
  }
  const s = await session('bureau','prototype',1672,941);
  // Controlled failure is a test fixture; all ordinary matrix data above came from the real API.
  await s.page.route('**/api/v1/settings/school-catalog', route => route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'分类数据暂不可用，请重试'})}));
  await s.tab('行政区划').click();
  await s.panel.getByRole('alert').getByText('分类数据暂不可用，请重试',{exact:false}).waitFor();
  await s.page.unroute('**/api/v1/settings/school-catalog');
  await s.panel.getByRole('button',{name:'重试',exact:true}).click();await s.ready();
  assert.ok(await s.panel.locator('tbody tr').count() > 0);
  results.push({case:'503-retry',status:'passed',expectedConsoleErrors:s.expectedErrors.length});
  await s.tab('学校列表').click();await s.ready();
  const empty = {totalSchools:0,regions:[],stages:[],schoolTypes:{available:true,options:['公办','民办','其他'],unclassified:0,items:[]}};
  await s.page.route('**/api/v1/settings/school-catalog',route => route.fulfill({json:empty}));
  await s.tab('学段管理').click();await s.panel.getByText('暂无学段记录',{exact:true}).waitFor();
  await s.tab('行政区划').click();await s.panel.getByText('暂无行政区划记录',{exact:true}).waitFor();
  await s.tab('学校类型').click();await s.panel.getByText('暂无学校类型记录',{exact:true}).waitFor();
  assert.match(await s.panel.innerText(),/共 0 所学校/);
  results.push({case:'empty-catalog-fixture',status:'passed'});
  await s.page.unroute('**/api/v1/settings/school-catalog');
  await s.tab('学校列表').click();await s.ready();
  await s.page.route('**/api/v1/settings/school-catalog',route => route.fulfill({json:{...empty,totalSchools:1,stages:[{name:'',schools:1,students:2}]}}));
  await s.tab('学段管理').click();await s.panel.getByRole('cell',{name:'未录入学段',exact:true}).waitFor();
  assert.equal(await s.panel.getByRole('button',{name:'查看学校',exact:true}).count(),0);
  results.push({case:'missing-stage-fixture',status:'passed'});
  await s.page.unroute('**/api/v1/settings/school-catalog');
  await s.page.goto(s.url+'&section=unknown');await s.selected('学校列表');await s.ready();
  results.push({case:'invalid-section-fallback',status:'passed'});
  assert.deepEqual(s.errors,[]);
  await s.context.close();
  writeFileSync(`${evidence}/acceptance.json`,JSON.stringify({date:'2026-10-27',base,browser:'Playwright / Chrome',reason:'Browser plugin not available',results},null,2)+'\n');
  console.log(`School category QA passed: ${results.length} cases, including 8 role/mode/desktop combinations.`);
} finally {
  await browser.close();
  if (captchas.length) python(`from sqlalchemy import delete;from app.db import SessionLocal;from app.models import Captcha;db=SessionLocal();db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(captchas)})));db.commit()`);
}
