import test from 'node:test';
import assert from 'node:assert/strict';
import { auth, currentUser } from './auth.ts';
import { platform, taskRows, average, dimensionMeans, academicRows, numbers, meanValues } from './platform.ts';
import { api, csvContent } from './api.ts';
import { domain, MOCK_DATA_KEY, syncMockFromStorage } from './mockStore.ts';
function memoryStorage() {const map=new Map<string,string>();return {getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>map.set(key,String(value)),removeItem:(key:string)=>map.delete(key),clear:()=>map.clear(),key:(i:number)=>[...map.keys()][i]??null,get length(){return map.size;}};}
Object.defineProperty(globalThis,'localStorage',{value:memoryStorage(),configurable:true});
Object.defineProperty(globalThis,'sessionStorage',{value:memoryStorage(),configurable:true});
const login=(role:string)=>auth.login(`${role}_demo`,'123456');
async function reset(){await login('bureau');await platform.reset();}

test('authentication rejects incorrect credentials, restores canonical identity and clears logout', async()=>{
  auth.logout();await assert.rejects(auth.login('school_demo','wrong'),/账号或密码/);
  const user=await login('teacher');assert.equal(user.role,'teacher');assert.equal(auth.restore()?.id,user.id);
  sessionStorage.setItem('edumetrics.session.v1',JSON.stringify({account:'student_demo',role:'bureau',classIds:['class-9']}));
  assert.equal(auth.restore()?.role,'student');assert.deepEqual(auth.restore()?.classIds,['class-6']);
  auth.logout();assert.equal(auth.restore(),null);await assert.rejects(platform.list('pupils'),/登录/);
});
test('all roles have stable and isolated data scopes, filters cannot widen access',async()=>{
  await reset();assert.equal((await platform.list('pupils')).length,480);
  await login('school');assert.equal((await platform.list('pupils')).length,432);
  assert.equal((await platform.list('pupils',{schoolId:'school-1'})).length,0);
  await assert.rejects(platform.detail('pupils','student-9-0'));
  await login('teacher');const pupils=await platform.list('pupils');assert.equal(pupils.length,48);assert.ok(pupils.every(p=>p.classId==='class-6'));
  await assert.rejects(platform.detail('cases','case-student-0-1'));
  await assert.rejects(platform.save('teachers',{id:'u-teacher',name:'无权限修改'}));
  await assert.rejects(api.save('roles',{id:'x',name:'越权新增'}));
  await login('student');assert.deepEqual((await platform.list('pupils')).map(p=>p.id),['student-6-0']);
  await assert.rejects(platform.list('cases'));await assert.rejects(platform.detail('pupils','student-6-1'));
  await assert.rejects(platform.save('growth',{id:'',name:'错误归属',studentId:'student-6-1',classId:'class-6',note:'测试'}));
});
test('overview cards, roster and related resources use the same combined cohort filters',async()=>{
  await reset();await login('school');const s=await platform.overview({stage:'高中',grade:'高一'});
  assert.equal(s.pupils.length,48);assert.equal(s.classes.length,1);assert.equal(s.metrics[0].value,'48');assert.equal(s.metrics[1].value,'1');
  assert.equal(s.metrics[4].value,String(average(s.pupils)));assert.equal(dimensionMeans(s.pupils).length,6);
  assert.ok(s.cases.every(c=>c.classId==='class-6'));
  const empty=await platform.overview({search:'完全不存在'});assert.equal(empty.pupils.length,0);assert.equal(empty.assignments.length,0);assert.equal(empty.metrics[4].value,'—');
  const oldWave=await platform.overview({wave:'2024年春季监测'});assert.equal(oldWave.assignments.length,0);assert.equal(oldWave.submissions.length,0);
});
test('teacher report submission, school return, resubmission, approval and aggregate commit link across accounts',async()=>{
  await reset();await login('teacher');await assert.rejects(platform.transitionTask('report-1','学校审核通过','越权'));
  await assert.rejects(platform.transitionTask('report-1','提交学校',' '));
  await platform.transitionTask('report-1','提交学校','已核对本班监测数据');
  await login('school');const sub=(await platform.list('submissions')).find(s=>s.assignmentId==='report-1'&&s.classId==='class-6')!;
  assert.equal(sub.status,'待审核');await assert.rejects(platform.transitionTask('report-1','汇总提交','汇总'),/先完成/);
  await platform.transitionTask('report-1','退回填报','请补充体质数据',sub.id);
  await login('teacher');assert.equal(taskRows(await platform.overview()).find(t=>t.id==='report-1')?.status,'已退回');
  await platform.transitionTask('report-1','提交学校','已补充体质数据');
  await login('school');for(const row of (await platform.list('submissions')).filter(s=>s.assignmentId==='report-1'&&s.status==='待审核'))await platform.transitionTask('report-1','学校审核通过','核验通过',row.id);
  assert.equal(taskRows(await platform.overview()).find(t=>t.id==='report-1')?.status,'待汇总');
  const saved=await platform.transitionTask('report-1','汇总提交','所有班级已通过');assert.equal(saved.status,'已完成');
  await assert.rejects(platform.transitionTask('report-1','汇总提交','重复汇总'));
});
test('bureau publishes collection task to school and teacher through the existing data service',async()=>{
  await reset();await api.save('tasks',{id:'linked-bureau-task',name:'跨角色采集测试',status:'进行中',dueDate:'2024-11-26',note:'核对本班数据'});
  await login('school');assert.ok((await platform.list('assignments')).some(t=>t.id==='linked-bureau-task'));
  await login('teacher');const task=taskRows(await platform.overview()).find(t=>t.id==='linked-bureau-task');assert.equal(task?.status,'待提交');
  await platform.transitionTask('linked-bureau-task','提交学校','已核对并提交');
  await login('school');assert.equal((await platform.list('submissions')).find(s=>s.assignmentId==='linked-bureau-task'&&s.classId==='class-6')?.status,'待审核');
});
test('growth task publication, student submission, teacher review and return preserve academic scores',async()=>{
  await reset();await login('teacher');const task=await platform.publishTask({id:'',name:'新成长任务',classId:'class-6',dueDate:'2024-11-25',note:'记录阅读收获'});
  await assert.rejects(platform.publishTask({id:'',name:'越权班级',classId:'class-9',dueDate:'2024-11-25',note:'测试'}));
  await login('student');const before=(await platform.list('pupils'))[0].score;
  await platform.transitionTask(task.id,'开始任务','');await platform.transitionTask(task.id,'提交记录','完成阅读并记录思考');
  await login('teacher');const sub=(await platform.list('submissions')).find(s=>s.assignmentId===task.id&&s.studentId==='student-6-0')!;
  assert.equal(sub.status,'待审核');await platform.transitionTask(task.id,'退回修改','请补充思考过程',sub.id);
  await login('student');assert.equal(taskRows(await platform.overview()).find(t=>t.id===task.id)?.status,'已退回');
  await platform.transitionTask(task.id,'提交记录','补充了思考与行动计划');
  await login('teacher');await platform.transitionTask(task.id,'审核通过','记录完整',sub.id);
  await login('student');assert.equal(taskRows(await platform.overview()).find(t=>t.id===task.id)?.status,'已通过');assert.equal((await platform.detail('submissions',sub.id)).note,'补充了思考与行动计划');assert.equal((await platform.detail('submissions',sub.id)).reviewNote,'记录完整');assert.equal((await platform.list('pupils'))[0].score,before);
});
test('case workflow enforces teacher/school separation, notes, ordered review and closure',async()=>{
  await reset();await login('teacher');const id='case-student-6-1';
  await assert.rejects(platform.transitionCase(id,'结案','越级'));
  await assert.rejects(platform.transitionCase(id,'制定方案','', {owner:'王丽',dueDate:'2024-11-25',plan:'支持措施'}));
  await platform.transitionCase(id,'制定方案','方案已确认',{owner:'王丽',dueDate:'2024-11-25',plan:'每周学习辅导'});
  await platform.transitionCase(id,'开始跟踪','开始支持');await platform.transitionCase(id,'记录行动','记录沟通情况');await platform.transitionCase(id,'提交复核','提交前后测和过程证据');
  await login('school');await assert.rejects(platform.transitionCase(id,'开始跟踪','角色错误'));
  await platform.transitionCase(id,'退回跟踪','补充学习动力支持');
  await login('teacher');await platform.transitionCase(id,'提交复核','已补充记录');
  await login('school');await platform.transitionCase(id,'复核通过','依据充分');const closed=await platform.transitionCase(id,'结案','转入常态跟踪');
  assert.equal(closed.status,'已结案');await login('bureau');assert.equal((await api.list('risks',{search:id}))[0].status,'已结案');await login('school');assert.match(String(closed.history),/王丽/);assert.match(String(closed.history),/退回跟踪/);
  await assert.rejects(platform.transitionCase(id,'记录行动','重复操作'));
});
test('student/teacher feedback shares threads, read status and parent conversations remain isolated',async()=>{
  await reset();await login('student');assert.ok((await platform.list('messages')).every(m=>m.channel==='student'));
  await assert.rejects(platform.sendMessage('thread-parent-0','不应发送'));
  await platform.markRead('thread-student');const inbox=await platform.list('messages');
  assert.ok(inbox.filter(m=>m.recipientId==='u-student'&&m.threadId==='thread-student').every(m=>m.status==='已读'));
  assert.ok(inbox.some(m=>m.recipientId==='u-student'&&m.threadId!=='thread-student'&&m.status==='未读'));
  const msg=await platform.sendMessage('thread-student','老师您好，已完成学习计划');
  await login('teacher');assert.equal((await platform.detail('messages',msg.id)).status,'未读');await platform.markRead('thread-student');
  await platform.sendMessage('thread-student','收到，继续加油');
  await login('student');assert.match(String((await platform.list('messages')).at(-1)?.note),/继续加油/);
});
test('local persistence survives reconciliation and reset restores all role datasets',async()=>{
  await reset();await login('student');await platform.save('growth',{id:'',name:'持久化成长记录',type:'成长反思',note:'认真复盘'});
  const stored=JSON.parse(localStorage.getItem(MOCK_DATA_KEY)!);assert.equal(stored.version,3);assert.ok(stored.domain.growth.some((r:{name:string})=>r.name==='持久化成长记录'));
  domain.growth=[];syncMockFromStorage();assert.ok((await platform.list('growth')).some(r=>r.name==='持久化成长记录'));
  await assert.rejects(platform.reset());await login('bureau');await platform.reset();
  await login('student');assert.ok(!(await platform.list('growth')).some(r=>r.name==='持久化成长记录'));assert.equal(currentUser()?.role,'student');
});
test('scoped exports contain only permitted students and escape spreadsheet formulas',async()=>{
  await reset();await login('student');const rows=await platform.exportRows(await platform.list('pupils'));assert.equal(rows.length,1);await assert.rejects(platform.exportRows([{id:'student-6-1',name:'越权导出'}]));
  const csv=csvContent(rows.map(r=>({id:r.id,name:r.name,note:'=HYPERLINK("x")'})));assert.ok(csv.includes('李梓涵'));assert.ok(!csv.includes('张子轩'));assert.match(csv,/'=HYPERLINK/);
});

test('class filter retains class metrics and completed task progress is 100 percent',async()=>{
  await reset();await login('teacher');const s=await platform.overview({class:'高一（3）班'});assert.equal(s.classes.length,1);assert.equal(s.pupils.length,48);
  await login('student');const tasks=taskRows(await platform.overview());assert.ok(tasks.filter(t=>t.status==='已通过').every(t=>t.progress===100));
});
test('corrupt persisted data recovers to the seed and zero/missing comparisons are explicit',async()=>{
  await reset();localStorage.setItem(MOCK_DATA_KEY,'{"version":2,"domain":{"pupils":[null]}}');syncMockFromStorage();
  await login('student');assert.equal((await platform.list('pupils')).length,1);
  const {metricChange}=await import('./api.ts');assert.equal(metricChange(NaN,12,true).direction,'暂无数据');assert.equal(metricChange(0,12,true).percent,null);
});


test('missing numeric values preserve dimension positions and do not become zero scores',()=>{
 const row={id:'missing',name:'缺失样本',scores:'[80,null,70]',subjects:'[86,null,90]',previousSubjects:'[82,84,88]'};
 assert.equal(numbers(row)[2],70);assert.ok(Number.isNaN(numbers(row)[1]));assert.equal(meanValues(numbers(row)),75);assert.equal(academicRows(row)[1].score,'—');assert.equal(academicRows(row)[1].change,'—');assert.equal(average([{id:'a',name:'a',score:80},{id:'b',name:'b'}]),80);
});

test('bureau comparisons deduplicate schools/classes and student edits share the domain data',async()=>{
 await reset();const {cohortSummary,dashboardMetrics}=await import('./api.ts');
 const pupils=await api.list('students'),cases=await api.list('risks');
 assert.equal(cases.length,pupils.filter(p=>p.risk==='重点关注').length);
 assert.ok(pupils.filter(p=>p.risk==='重点关注').every(p=>cases.some(c=>c.studentId===p.id)));
 assert.equal(cohortSummary(pupils).length,2);assert.equal(cohortSummary(pupils,'classId').length,10);assert.equal(dashboardMetrics(cases,pupils)[0].value,'480');
 const schools=await api.list('schools',{stage:'高中'});assert.equal(schools.reduce((n,s)=>n+Number(s.total),0),192);
 await api.save('students',{id:'student-6-0',name:'李梓涵测试名'});await login('student');assert.equal((await platform.list('pupils'))[0].name,'李梓涵测试名');await assert.rejects(api.list('risks'),/无权/);
});
test('school cohort filters retain collection tasks targeted at the whole school',async()=>{
 await reset();await login('school');const snapshot=await platform.overview({stage:'小学'});
 assert.equal(snapshot.pupils.length,144);assert.equal(snapshot.assignments.filter(a=>a.kind==='report').length,3);assert.equal(snapshot.submissions.length,9);
 assert.ok(snapshot.submissions.every(s=>s.stage==='小学'));
});

test('school and class edits preserve stable IDs and propagate labels across role data',async()=>{
 await reset();await login('school');await platform.save('classes',{id:'class-6',name:'高一（3）班（实验班）',grade:'高一',stage:'高中'});
 const pupil=await platform.detail('pupils','student-6-0');assert.equal(pupil.class,'高一（3）班（实验班）');assert.equal(pupil.classId,'class-6');
 await platform.save('schoolInfo',{id:'school-0',name:'杭州市西湖区实验学校（演示）'});
 await login('bureau');assert.equal((await api.list('schools')).find(s=>s.id==='school-0')?.name,'杭州市西湖区实验学校（演示）');
});
