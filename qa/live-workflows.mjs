import './helpers/protect-demo.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { request } from 'playwright';

const baseURL = process.env.API_URL || 'http://127.0.0.1:8000';
const prefix = '/api/v1';
const suffix = randomUUID().slice(0, 8);

function challenge() {
  const code = 'from datetime import timedelta; from uuid import uuid4; from app.db import SessionLocal; from app.models import Captcha, utcnow; from app.security import token_hash; ident=str(uuid4()); db=SessionLocal(); db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5))); db.commit(); db.close(); print(ident)';
  return execFileSync('docker', ['compose', 'exec', '-T', 'api', 'python', '-c', code], { encoding: 'utf8' }).trim();
}

async function login(account, password = 'DemoPass123!') {
  const context = await request.newContext({ baseURL });
  const response = await context.post(`${prefix}/auth/login`, {
    data: { account, password, challengeId: challenge(), code: 'ABCDE' },
  });
  assert.equal(response.status(), 200, await response.text());
  const { csrfToken } = await response.json();
  return { context, csrfToken };
}

async function get(client, path, expected = 200) {
  const response = await client.context.get(`${prefix}${path}`);
  assert.equal(response.status(), expected, `${path}: ${await response.text()}`);
  return expected === 200 ? response.json() : null;
}

async function post(client, path, data, expected = 200) {
  const response = await client.context.post(`${prefix}${path}`, {
    headers: { 'X-CSRF-Token': client.csrfToken },
    ...(data === undefined ? {} : { data }),
  });
  assert.equal(response.status(), expected, `${path}: ${await response.text()}`);
  return expected === 200 || expected === 201 ? response.json() : null;
}

const clients = [];
try {
  const bureau = await login('bureau_demo');
  const school = await login('school_demo');
  const teacher = await login('teacher_demo');
  const student = await login('student_demo');
  clients.push(bureau, school, teacher, student);

  const studentNo = `E2E-${suffix}`;
  const csv = `school_code,class_code,student_no,name,gender\nDEMO-S1,G10-3,${studentNo},验收学生${suffix},女\n`;
  const importRow = async () => {
    const response = await bureau.context.post(`${prefix}/imports/preview?kind=students`, {
      headers: { 'X-CSRF-Token': bureau.csrfToken },
      multipart: { file: { name: 'students.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } },
    });
    assert.equal(response.status(), 200, await response.text());
    const preview = await response.json();
    assert.deepEqual(preview.errors, []);
    return post(bureau, '/imports/commit', { batchId: preview.batchId });
  };
  await importRow();
  await importRow();
  const found = await get(bureau, `/students?q=${encodeURIComponent(studentNo)}`);
  assert.equal(found.total, 1);
  const newStudent = found.items[0];
  assert.equal((await get(teacher, '/students?schoolId=school-1')).total, 0);
  assert.equal((await get(bureau, `/summary?q=${encodeURIComponent(newStudent.name)}`)).students, 1);

  const report = await post(bureau, '/tasks', {
    name: `采集验收 ${suffix}`, note: '核对班级记录', kind: 'report', schoolId: 'school-0', dueDate: '2027-11-20',
  }, 201);
  const reportSub = (await get(teacher, `/submissions?taskId=${report.id}`)).items[0];
  assert.ok(reportSub);
  await post(teacher, `/tasks/${report.id}/transition`, { action: '提交学校', note: '班级已核对', targetId: reportSub.id, expectedVersion: reportSub.version });
  await post(teacher, `/tasks/${report.id}/transition`, { action: '提交学校', note: '重复提交', targetId: reportSub.id, expectedVersion: reportSub.version }, 409);
  await post(school, `/tasks/${report.id}/transition`, { action: '学校审核通过', note: '审核通过', targetId: reportSub.id, expectedVersion: reportSub.version + 1 });
  const completedReport = await post(school, `/tasks/${report.id}/transition`, { action: '汇总提交', note: '学校汇总完成', expectedVersion: report.version });
  assert.equal(completedReport.status, '已完成');

  const beforeScore = (await get(student, '/students/student-6-0')).score;
  const growth = await post(teacher, '/tasks', {
    name: `成长验收 ${suffix}`, note: '完成阅读记录', kind: 'growth', classId: 'class-6', dueDate: '2027-11-20',
  }, 201);
  const growthSub = (await get(student, `/submissions?taskId=${growth.id}`)).items[0];
  await post(student, `/tasks/${growth.id}/transition`, { action: '提交记录', note: '已经完成阅读', expectedVersion: growthSub.version });
  await post(teacher, `/tasks/${growth.id}/transition`, { action: '审核通过', note: '审核通过', targetId: growthSub.id, expectedVersion: growthSub.version + 1 });
  assert.equal((await get(student, '/students/student-6-0')).score, beforeScore);

  let intervention = await post(teacher, '/cases', { studentId: newStudent.id, type: '学业预警', note: '验收创建' }, 201);
  for (const [client, action, extra] of [
    [teacher, '制定方案', { owner: '王丽', dueDate: '2027-11-30', plan: '每周一次辅导' }],
    [teacher, '开始跟踪', {}],
    [teacher, '提交复核', {}],
    [school, '复核通过', {}],
    [school, '结案', {}],
  ]) {
    intervention = await post(client, `/cases/${intervention.id}/transition`, {
      action, note: '验收处理记录', expectedVersion: intervention.version, ...extra,
    });
  }
  assert.equal(intervention.status, '已结案');

  const thread = (await get(student, '/threads'))[0];
  const sent = await post(student, `/threads/${thread.id}/messages`, { text: `学生消息 ${suffix}` }, 201);
  await post(teacher, `/threads/${thread.id}/read`);
  const reply = await post(teacher, `/threads/${thread.id}/messages`, { text: `教师回复 ${suffix}` }, 201);
  const messages = (await get(student, `/threads/${thread.id}/messages?size=200`)).items;
  assert.ok(messages.some(row => row.id === sent.id));
  assert.ok(messages.some(row => row.id === reply.id));

  const account = `e2e_${suffix}`;
  const newUser = await post(school, '/users', {
    account, password: 'InitialPass123!', name: newStudent.name, role: 'student', schoolId: 'school-0', studentId: newStudent.id,
  }, 201);
  await post(school, `/users/${newUser.id}/reset-password`, { password: 'UpdatedPass123!' });
  const verified = await login(account, 'UpdatedPass123!');
  clients.push(verified);
  assert.equal((await get(verified, '/students')).total, 1);

  console.log('Live MySQL workflow passed: import/upsert, collection, growth, intervention, messages, account reset.');
} finally {
  await Promise.all(clients.map(client => client.context.dispose()));
}
