import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
export const base=process.env.E2E_URL||'http://localhost:5173';
if(new URL(base).port!=='5173')throw Error('前端仅5173');
export const python=code=>execFileSync('docker',['compose','exec','-T','api','python','-c',code],{encoding:'utf8'}).trim();
export function createTeacherFixture(){return JSON.parse(python(`
import json
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,TeacherClass,Student,Assessment,Wave,WaveSchool,WaveStudent,Task,Submission,InterventionCase,CaseEvent,Thread,Message
from app.security import new_id
with SessionLocal() as db:
 rid,sid,uid,other,tid,suid=new_id(),new_id(),new_id(),new_id(),new_id(),new_id();account='teacherqa_'+uid[:12]
 db.add(Region(id=rid,name='教师工作台验收区'));db.flush();db.add_all([School(id=sid,region_id=rid,code=sid,name='教师工作台验收学校'),School(id=other,region_id=rid,code=other,name='隔离学校')]);db.flush()
 hashed=db.scalar(select(User.password_hash).where(User.account=='teacher_demo'))
 db.add_all([User(id=uid,region_id=rid,school_id=sid,account=account,password_hash=hashed,name='王老师',role='teacher'),User(id=tid,region_id=rid,school_id=sid,account=account+'_other',password_hash=hashed,name='另一位教师',role='teacher')]);db.flush()
 classes=[];students=[];own=[];waves=[];tasks=[];caseids=[]
 for i,count in enumerate([12,6,2,0,6]):
  cid=new_id();classes.append(cid);db.add(ClassRoom(id=cid,school_id=sid,code=str(i),name=['一班','二班','低样本班','空班','同校未授权班'][i],stage='高中',grade='高一'));db.flush()
  db.add(TeacherClass(user_id=uid if i<4 else tid,class_id=cid))
  for k in range(count):
   pid=new_id();students.append(pid)
   if i<4:own.append(pid)
   db.add(Student(id=pid,school_id=sid,class_id=cid,student_no=f'S{i}-{k:02}',name=f'学生{i}-{k:02}',gender='男' if k%2 else '女',risk='重点关注' if i==0 else '正常'))
 db.flush();db.add(User(id=suid,region_id=rid,school_id=sid,student_id=own[0],account=account+'_student',password_hash=hashed,name='学生0-00',role='student'));db.flush()
 for i in range(4):
  wid=new_id();waves.append(wid);db.add(Wave(id=wid,region_id=rid,code=wid,name=['2024年春季监测','2024年秋季监测','2025年春季监测','2026年秋季监测'][i],starts_at=datetime(2024 if i<2 else 2025 if i==2 else 2026,3 if i%2==0 else 9,1),legacy=False));db.flush();db.add(WaveSchool(wave_id=wid,school_id=sid))
  for k,pid in enumerate(students):
   db.add(WaveStudent(wave_id=wid,student_id=pid,school_id=sid,stage='高中'))
   score=0 if k==0 else None if k==1 else 55+k%10+i*5
   db.add(Assessment(id=new_id(),student_id=pid,wave_id=wid,score=score,dimensions=[None if score is None else max(0,min(100,score+(j-2)*3)) for j in range(6)],subjects=[score]*6))
 today=datetime.now(ZoneInfo('Asia/Shanghai')).date()
 for i in range(8):
  ident=new_id();caseids.append(ident);db.add(InterventionCase(id=ident,student_id=own[i],kind=['学业预警','心理关怀','行为表现','家庭支持'][i%4],note=f'真实跟进原因{i}，需要持续关注学生学习与生活状态。',status=['跟踪中','未制定','待复核'][i%3],owner='王老师',plan='已记录支持方案' if i%3!=1 else '',due_date=(today+timedelta(days=i-2)).isoformat()));db.flush();db.add(CaseEvent(id=new_id(),case_id=ident,actor_id=uid,action='记录行动',note='本次跟进记录',version=1))
 for i in range(8):
  ident=new_id();tasks.append(ident);db.add(Task(id=ident,region_id=rid,school_id=sid,class_id=classes[0],owner_id=uid,kind='work',name=f'班级工作事项{i+1}',note='工作说明：核对班级活动安排与执行记录。',status='待开始',due_date=(today+timedelta(days=i-3)).isoformat()))
 foreign_task=new_id();tasks.append(foreign_task);db.add(Task(id=foreign_task,region_id=rid,school_id=sid,class_id=classes[4],owner_id=tid,kind='work',name='同校未授权任务',due_date=today.isoformat()))
 thread,other_thread=new_id(),new_id();db.add_all([Thread(id=thread,student_id=own[0],teacher_id=uid),Thread(id=other_thread,student_id=own[1],teacher_id=tid)]);db.flush()
 for i in range(7):db.add(Message(id=new_id(),thread_id=thread,sender_id=suid,recipient_id=uid,body=f'学习反馈第{i+1}条：老师您好，希望一起讨论本周学习计划。',read_at=datetime.now() if i==6 else None))
 db.add(Message(id=new_id(),thread_id=other_thread,sender_id=suid,recipient_id=uid,body='其他教师会话不可见'))
 outside_class=new_id();db.add(ClassRoom(id=outside_class,school_id=other,code='other',name='外校班级',stage='高中',grade='高一'))
 otherwave=new_id();db.add(Wave(id=otherwave,region_id=rid,code=otherwave,name='未授权波次',starts_at=datetime(2030,1,1),legacy=False));db.flush();db.add(WaveSchool(wave_id=otherwave,school_id=other));db.commit()
 print(json.dumps(dict(region=rid,school=sid,user=uid,otherTeacher=tid,studentUser=suid,account=account,classes=classes,students=students,own=own,waves=waves,tasks=tasks,cases=caseids,threads=[thread,other_thread],outsideClass=outside_class,otherWave=otherwave)))
`));}
export async function teacherContext(browser,f,width=1672,account=f.account){
 const context=await browser.newContext({viewport:{width,height:width===1672?941:900}});
 const id=python('from datetime import timedelta;from app.db import SessionLocal;from app.models import Captcha,utcnow;from app.security import new_id,token_hash;db=SessionLocal();ident=new_id();db.add(Captcha(id=ident,code_hash=token_hash("ABCDE"),expires_at=utcnow()+timedelta(minutes=5)));db.commit();print(ident)');
 (f.captchas??=[]).push(id);
 const response=await context.request.post(base+'/api/v1/auth/login',{data:{account,password:'DemoPass123!',challengeId:id,code:'ABCDE'}});
 assert.equal(response.status(),200,await response.text());
 const {csrfToken}=await response.json();await context.setExtraHTTPHeaders({'X-CSRF-Token':csrfToken});
 return context;
}
export function cleanupTeacherFixture(f){python(`
from sqlalchemy import delete,select
from app.db import SessionLocal
from app.models import Region,School,User,ClassRoom,TeacherClass,Student,Assessment,DynamicAssessment,IndicatorVersion,Wave,WaveSchool,WaveStudent,Task,TaskAttachment,TaskEditEvent,TaskReviewBatch,Submission,InterventionCase,CaseEvent,Thread,Message,AuditLog,SessionToken,LoginAttempt,Captcha,AnalysisReport
with SessionLocal() as db:
 rid='${f.region}'
 schools=select(School.id).where(School.region_id==rid)
 users=select(User.id).where(User.region_id==rid)
 students=select(Student.id).where(Student.school_id.in_(schools))
 waves=select(Wave.id).where(Wave.region_id==rid)
 cases=select(InterventionCase.id).where(InterventionCase.student_id.in_(students))
 threads=select(Thread.id).where(Thread.student_id.in_(students))
 tasks=select(Task.id).where(Task.region_id==rid)
 from app.models import PersonalGrowthEntry,PersonalGrowthAttachment
 db.execute(delete(PersonalGrowthAttachment).where(PersonalGrowthAttachment.entry_id.in_(select(PersonalGrowthEntry.id).where(PersonalGrowthEntry.student_id.in_(students)))))
 db.execute(delete(PersonalGrowthEntry).where(PersonalGrowthEntry.student_id.in_(students)))
 from app.models import StudentRecord,StudentRecordEvent
 db.execute(delete(StudentRecordEvent).where(StudentRecordEvent.record_id.in_(select(StudentRecord.id).where(StudentRecord.region_id==rid))))
 db.execute(delete(StudentRecord).where(StudentRecord.region_id==rid))
 from app.models import ClassManagement,ClassManagementEvent
 class_ids=select(ClassRoom.id).where(ClassRoom.school_id.in_(schools))
 from app.models import ClassDailyBatch,ClassDailyRecord
 db.execute(delete(ClassDailyRecord).where(ClassDailyRecord.class_id.in_(class_ids)))
 db.execute(delete(ClassDailyBatch).where(ClassDailyBatch.class_id.in_(class_ids)))
 db.execute(delete(ClassManagementEvent).where(ClassManagementEvent.class_id.in_(class_ids)))
 db.execute(delete(ClassManagement).where(ClassManagement.class_id.in_(class_ids)))
 db.execute(delete(Message).where(Message.thread_id.in_(threads)))
 db.execute(delete(Thread).where(Thread.student_id.in_(students)))
 db.execute(delete(CaseEvent).where(CaseEvent.case_id.in_(cases)))
 db.execute(delete(InterventionCase).where(InterventionCase.student_id.in_(students)))
 db.execute(delete(Submission).where(Submission.task_id.in_(tasks)))
 db.execute(delete(TaskReviewBatch).where(TaskReviewBatch.task_id.in_(tasks)))
 db.execute(delete(TaskEditEvent).where(TaskEditEvent.task_id.in_(tasks)))
 db.execute(delete(TaskAttachment).where(TaskAttachment.task_id.in_(tasks)))
 db.execute(delete(Task).where(Task.region_id==rid))
 db.execute(delete(AnalysisReport).where(AnalysisReport.region_id==rid))
 db.execute(delete(Assessment).where(Assessment.student_id.in_(students)))
 db.execute(delete(DynamicAssessment).where(DynamicAssessment.student_id.in_(students)))
 db.execute(delete(WaveStudent).where(WaveStudent.wave_id.in_(waves)))
 db.execute(delete(WaveSchool).where(WaveSchool.wave_id.in_(waves)))
 db.execute(delete(Wave).where(Wave.region_id==rid))
 db.execute(delete(IndicatorVersion).where(IndicatorVersion.region_id==rid))
 db.execute(delete(TeacherClass).where(TeacherClass.user_id.in_(users)))
 db.execute(delete(SessionToken).where(SessionToken.user_id.in_(users)))
 db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(users)))
 db.execute(delete(LoginAttempt).where(LoginAttempt.account.like('${f.account}%')))
 db.execute(delete(User).where(User.region_id==rid))
 db.execute(delete(Student).where(Student.school_id.in_(schools)))
 db.execute(delete(ClassRoom).where(ClassRoom.school_id.in_(schools)))
 db.execute(delete(School).where(School.region_id==rid))
 db.execute(delete(Region).where(Region.id==rid))
 db.execute(delete(Captcha).where(Captcha.id.in_(${JSON.stringify(f.captchas||[])})))
 db.commit()
`);}
