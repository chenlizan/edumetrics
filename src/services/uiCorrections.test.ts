import test from 'node:test';
import assert from 'node:assert/strict';
import { auth } from './auth.ts';
import { platform, assessmentPoints, assessmentTrend, previousDimensions, changeText, literacyChange, queryTasks, taskRows, taskSummary, taskBucket, taskOverdue, numbers, average, scoreChange } from './platform.ts';
import { migrateMock, MOCK_DATA_KEY, PREVIOUS_MOCK_DATA_KEY, syncMockFromStorage, domain } from './mockStore.ts';
import { ensureAssessmentHistory } from './assessment.ts';
import { bureauResourceSummary, managementSummary, waveSummary, reportSummary } from './pageSummaries.ts';
import type { RecordRow } from '../data/mock.ts';
const storage=()=>{const values=new Map<string,string>();return {getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k),clear:()=>values.clear()};};
Object.defineProperty(globalThis,'localStorage',{value:storage(),configurable:true});Object.defineProperty(globalThis,'sessionStorage',{value:storage(),configurable:true});
const login=(role:string)=>auth.login(`${role}_demo`,'123456');
async function reset(){await login('bureau');await platform.reset();}
test('teacher resource queries find Wang Li and summary/export share filtered rows without pupil dependencies',async()=>{
 await reset();await login('school');
 const rows=await platform.list('teachers',{search:'王丽',subject:'语文',status:'启用'});
 assert.equal(rows.length,1);assert.equal(rows[0].id,'u-teacher');assert.equal(managementSummary('teachers',rows)[0].value,'1');assert.deepEqual((await platform.exportRows(rows)).map(r=>r.id),rows.map(r=>r.id));
 assert.equal((await platform.list('teachers',{search:'王丽',status:'停用'})).length,0);
 assert.equal((await platform.list('classes',{search:'高一',stage:'高中'})).length,1);
 assert.equal((await platform.list('teachers',{schoolId:'school-1'})).length,0);
 await login('student');await assert.rejects(platform.list('teachers',{search:'王丽'}));
});
test('student current and previous values match cards, personal trends, dimensions and academic history',async()=>{
 await reset();await login('student');const row=(await platform.list('pupils'))[0],points=assessmentPoints(row),trend=assessmentTrend([row],'personal');
 assert.equal(points.at(-1)?.score,85.2);assert.equal(points.at(-2)?.score,82.1);assert.equal(trend[0][2],82.1);assert.equal(trend[0][3],85.2);assert.equal(changeText(trend[0][2],trend[0][3]),'+3.1');
 assert.equal(literacyChange(row),'+3.1');const previous=previousDimensions(row),dimTrend=assessmentTrend([row]);
 assert.deepEqual(dimTrend.map(v=>v[2]),previous);assert.deepEqual(assessmentTrend([row],'subjects').map(v=>v[2]),JSON.parse(String(row.previousSubjects)));
 const snapshot=await platform.overview();assert.equal(snapshot.metrics[3].value,changeText(trend[0][2],trend[0][3]));
});
test('missing assessment values retain positions, changes and averages never turn missing into zero',()=>{
 const row:RecordRow={id:'missing',name:'missing',score:0,previous:0,scores:'[80,null,70]',previousScores:'[76,null,70]',subjects:'[86,null,90]',previousSubjects:'[82,84,null]'};ensureAssessmentHistory(row);
 assert.equal(changeText(0,0),'+0.0');assert.equal(changeText(null,12),'—');assert.equal(changeText(0,12),'+12.0');
 assert.ok(Number.isNaN(assessmentTrend([row])[1][3]));assert.ok(Number.isNaN(previousDimensions(row)[1]));assert.equal(literacyChange(row),'+2.0');assert.ok(Number.isNaN(assessmentTrend([row],'subjects')[2][2]));
});
test('task overdue boundaries, sorting, buckets and summary follow the same filtered task IDs',()=>{
 const tasks:RecordRow[]=[{id:'a',name:'成长A',kind:'growth',status:'待开始',dueDate:'2024-11-18'},{id:'b',name:'成长B',kind:'growth',status:'待审核',dueDate:'2024-11-23'},{id:'c',name:'成长C',kind:'growth',status:'已通过',dueDate:'2024-11-18'},{id:'d',name:'填报D',kind:'report',status:'待提交',dueDate:'2024-11-20'},{id:'e',name:'缺少日期',status:'待开始'}];
 assert.equal(taskOverdue(tasks[3],'2024-11-20'),false);assert.equal(taskOverdue({...tasks[0],dueDate:'2024-02-30'},'2024-11-20'),false);assert.equal(taskOverdue(tasks[4],'2024-11-20'),false);assert.equal(taskOverdue(tasks[2],'2024-11-20'),false);
 assert.deepEqual(queryTasks(tasks,'2024-11-20').slice(0,2).map(r=>r.id),['a','b']);assert.equal(taskBucket(tasks[1],'2024-11-20'),'待审核');assert.equal(taskBucket(tasks[0],'2024-11-20'),'逾期');
 const filtered=queryTasks(tasks,'2024-11-20',{kind:'growth',onlyOverdue:true});assert.deepEqual(filtered.map(r=>r.id),['a']);assert.deepEqual(taskSummary(filtered,'2024-11-20',[{id:'s1',name:'s',assignmentId:'b',status:'待审核'}]),{total:1,completed:0,active:0,overdue:1,pending:0});
 assert.equal(queryTasks(tasks,'2024-11-20',{status:'待审核',search:'成长'}).length,1);
});
test('resource summaries count relevant entities and missing coverage is explicit',async()=>{
 await reset();await login('school');const data=await platform.overview();
 assert.equal(waveSummary(data.assignments,data.submissions)[0].value,'1');assert.equal(waveSummary(data.assignments,data.submissions)[1].value,'27');assert.equal(reportSummary(data.reports)[0].value,'4');
 assert.equal(bureauResourceSummary('waves',[{id:'w',name:'w',status:'进行中',progress:85}])?.[3].value,'85%');assert.equal(bureauResourceSummary('waves',[])?.[3].value,'—');assert.equal(bureauResourceSummary('indicators',[{id:'i',name:'i',dimension:'健康',status:'启用'}])?.[1].value,'1');
});
test('v2 migration keeps submissions, case logs, messages, sequence and old storage while adding history',async()=>{
 await reset();const value=JSON.parse(localStorage.getItem(MOCK_DATA_KEY)!);value.version=2;value.domain.pupils.forEach((p:RecordRow)=>delete p.assessmentHistory);value.domain.messages[0].note='保留消息';value.domain.submissions[0].reviewNote='保留审核';value.domain.cases[0].history='保留日志';value.sequence=2345;
 const before=structuredClone(value),migrated=migrateMock(value);assert.equal(value.version,2);assert.deepEqual(value,before);assert.equal(migrated.version,3);assert.equal(migrated.sequence,2345);assert.equal(migrated.domain.messages[0].note,'保留消息');assert.equal(migrated.domain.submissions[0].reviewNote,'保留审核');assert.equal(migrated.domain.cases[0].history,'保留日志');assert.equal(assessmentPoints(migrated.domain.pupils[0]).length,4);
 localStorage.clear();localStorage.setItem(PREVIOUS_MOCK_DATA_KEY,JSON.stringify(value));syncMockFromStorage();assert.equal(domain.messages[0].note,'保留消息');assert.equal(JSON.parse(localStorage.getItem(MOCK_DATA_KEY)!).version,3);assert.equal(localStorage.getItem(PREVIOUS_MOCK_DATA_KEY),JSON.stringify(value));
 syncMockFromStorage();assert.deepEqual(domain.submissions,migrated.domain.submissions);
});
test('history remains unchanged by task completion and growth review',async()=>{
 await reset();await login('student');const before=(await platform.list('pupils'))[0].assessmentHistory;
 await platform.transitionTask('growth-task-0','提交记录','独立测试记录');await login('teacher');const snapshot=await platform.overview(),sub=snapshot.submissions.find(r=>r.assignmentId==='growth-task-0'&&r.studentId==='student-6-0')!;
 await platform.transitionTask('growth-task-0','审核通过','核验通过',sub.id);await login('student');assert.equal((await platform.list('pupils'))[0].assessmentHistory,before);assert.equal(taskRows(await platform.overview()).find(t=>t.id==='growth-task-0')?.status,'已通过');
});

test('stored monitoring history overrides stale compatibility fields in all service read views',async()=>{
 await reset();const row=domain.pupils.find(p=>p.id==='student-6-0')!,points=assessmentPoints(row);points.at(-1)!.score=90;points.at(-1)!.scores[0]=93;points.at(-1)!.subjects[0]=97;points.at(-2)!.score=80;row.assessmentHistory=JSON.stringify(points);
 await login('student');const snapshot=await platform.overview(),pupil=snapshot.pupils[0];
 assert.equal(pupil.score,90);assert.equal(pupil.previous,80);assert.equal(scoreChange(pupil),'+10.0');assert.equal(average([row]),90);assert.equal(numbers(row)[0],93);assert.equal(numbers(row,'subjects')[0],97);assert.equal(assessmentTrend([pupil],'score')[0][3],90);assert.equal(snapshot.metrics[0].value,'90');
 assert.equal((await platform.detail('pupils',row.id)).score,90);
 const {api}=await import('./api.ts');await login('bureau');assert.equal((await api.list('students',{search:'李梓涵'})).find(p=>p.id===row.id)?.score,90);
 points.at(-1)!.score=null;points.at(-1)!.scores[0]=null;row.assessmentHistory=JSON.stringify(points);await login('student');assert.equal((await platform.overview()).metrics[0].value,'—');assert.ok(Number.isNaN(numbers(row)[0]));assert.equal(average([row]),null);
 points.at(-1)!.scores=[100,null,null,null,null,null];points.at(-2)!.scores=[70,80,null,null,null,null];row.assessmentHistory=JSON.stringify(points);assert.equal(literacyChange(row),'+30.0');
});
