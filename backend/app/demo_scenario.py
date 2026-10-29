"""Small fictional autumn-term scenario, explicitly installed by curate_demo only."""
import hashlib
import json
import random
from datetime import date, datetime, timedelta
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select

from . import models as m
from .class_management import roster_token

REGION='westlake'
LABEL='虚构演示样本，供功能体验，不代表实际机构或正式评价结论。'
NAMES = [
    '李梓涵 张子轩 陈思妍 王俊宇 周雨桐 赵景行 刘欣然 许嘉宁 吴沐辰 郑书瑶 孙亦凡 林知夏 何宇航 沈清越 方芷宁 顾承泽 蒋文心 梁奕辰 程可欣 邵明轩 苏若溪 高子墨 陆星遥 唐予安',
    '陈以宁 王书言 周景程 赵语晴 刘泽楷 许安禾 吴思远 郑清欢 孙皓然 林予墨 何佳音 沈亦航 方悦宁 顾知行 蒋书禾 梁宇澄 程梓悦 邵一帆 苏清扬 高雨薇 陆子谦 唐若安 黄嘉树 徐星辰',
    '林一诺 张景川 陈若涵 王亦辰 周语宁 赵嘉言 刘知远 许诗涵 吴奕然 郑思齐 孙沐阳 李云舒 何清和 沈文轩 方念慈 顾铭泽 蒋安宁 梁星野 程书悦 邵承宇 苏晓棠 高一鸣 陆可盈 唐修远',
    '徐子衿 黄知秋 杨舒然 宋泽宇 谢明朗 朱清宁 胡嘉木 罗心悦 马亦宁 董星河 萧予晴 彭书远 曾安琪 田景文 袁沐阳 蔡嘉禾 丁若澄 魏思源 金予诺 姚子恒 汪语溪 叶知微 白奕航 秦雨晨',
]
CLASS_IDS=['class-6','demo-class-7','class-9','demo-class-10']


def uid(key):
    return str(uuid5(NAMESPACE_URL,'edumetrics:autumn2026:'+key))


def at(day,hour=8):
    # Stored timestamps are UTC; displayed local time is Asia/Shanghai.
    return datetime(2026,10,day,hour)


def seed_scenario(db):
    """Called once inside the caller's transaction. Never manufactures real identities."""
    if db.get(m.Wave,'demo-2026-baseline'):
        raise ValueError('Scenario already exists; refusing a partial overwrite')
    region=db.get(m.Region,REGION);region.name='西湖区（演示）'
    for sid,name,kind in [('school-0','明远高级中学','公办'),('school-1','知行高级中学','民办')]:
        school=db.get(m.School,sid)
        school.name=name;school.stage='高中';school.school_type=kind
    db.get(m.User,'u-school').name='周明远'
    for account,ident,name,role in [('school_zhixing_demo','demo-school-1','陈文静','school'),('teacher_zhixing_demo','demo-teacher-1','沈清和','teacher')]:
        db.add(m.User(id=ident,account=account,name=name,role=role,region_id=REGION,school_id='school-1',password_hash=db.get(m.User,'u-teacher').password_hash))
    db.flush()
    roster=[]; classes=[]
    for ci,cid in enumerate(CLASS_IDS):
        sid='school-0' if ci<2 else 'school-1'
        number=ci%2+1
        classroom=db.get(m.ClassRoom,cid)
        if not classroom:
            classroom=m.ClassRoom(id=cid,school_id=sid,code=f'G10-{number}')
            db.add(classroom)
        classroom.name=f'高一（{number}）班';classroom.grade='高一';classroom.stage='高中'
        # Original class code remains stable for existing integrations.
        teacher='u-teacher' if ci<2 else 'demo-teacher-1'
        if not db.get(m.TeacherClass,(teacher,cid)):
            db.add(m.TeacherClass(user_id=teacher,class_id=cid))
        db.flush();members=[]
        for i,name in enumerate(NAMES[ci].split()):
            sid_student=f'demo-student-{ci}-{i:02}'
            if ci==0 and i<2:sid_student=f'student-6-{i}'
            if ci==2 and i==0:sid_student='student-9-0'
            student=db.get(m.Student,sid_student)
            if not student:
                student=m.Student(id=sid_student,school_id=sid,class_id=cid)
                db.add(student)
            student.name=name;student.student_no=f'2026{number:02}{i+1:03}'
            student.gender='女' if i%2==0 else '男';student.phone=None
            student.risk='重点关注' if (ci,i) in [(0,1),(1,8),(2,6)] else '正常'
            members.append(student);roster.append(student)
        db.flush();classes.append((classroom,teacher,members))
        groups=[dict(id=uid(f'group-{ci}-{g}'),name=f'第{g+1}学习小组',studentIds=[s.id for s in members[g*6:(g+1)*6]]) for g in range(4)]
        profile=dict(foundedOn='2026-09-01',motto='认真倾听，独立思考，互相支持',description='秋季学期班级学习共同体。每周五整理学习反思，小组分工按月轮换。')
        seats=dict(rows=4,columns=6,assignments=[dict(studentId=s.id,row=i//6+1,column=i%6+1) for i,s in enumerate(members)])
        db.add(m.ClassManagement(class_id=cid,school_id=sid,profile=profile,groups=groups,seats=seats,version=1,updated_at=at(12)))
        db.add(m.ClassManagementEvent(id=uid('class-event-'+cid),class_id=cid,actor_id=teacher,request_id=uid('class-request-'+cid),request_hash=hashlib.sha256(cid.encode()).hexdigest(),action='profile',reason='演示初始化：建班资料与当前分组、座位方案',version=1,snapshot=dict(profile=profile,groups=groups,seats=seats),created_at=at(12)))
    db.flush()
    waves=[
        m.Wave(id='demo-2026-baseline',region_id=REGION,code='MON-2026-09',name='2026年秋季入学摸底',starts_at=datetime(2026,9,14),ends_at=date(2026,9,18),status='已关闭',closed_at=datetime(2026,9,21,8),close_reason='本次演示摸底数据已完成核对。',published_at=datetime(2026,9,10,8)),
        m.Wave(id='demo-2026-october',region_id=REGION,code='MON-2026-10',name='2026年秋季阶段观察',starts_at=at(19,0),ends_at=date(2026,11,6),status='已发布',published_at=at(15)),
        m.Wave(id='demo-2026-november',region_id=REGION,code='MON-2026-11',name='2026年秋季学习支持回访',starts_at=datetime(2026,11,16),ends_at=date(2026,11,20),status='草稿'),
    ]
    for wave in waves:
        wave.kind='常规监测';wave.stages=['高中'];wave.owner_id='u-bureau';wave.legacy=False
        wave.note=LABEL+' 高一学生同范围描述性观察；采用原六维示例口径，不与试运行EDU指标或正式学业评价混用。'
        wave.version=3 if wave.status=='已关闭' else 2 if wave.status=='已发布' else 1
        db.add(wave);db.flush()
        for sid in ['school-0','school-1']:db.add(m.WaveSchool(wave_id=wave.id,school_id=sid))
        if wave.status!='草稿':
            for s in roster:db.add(m.WaveStudent(wave_id=wave.id,student_id=s.id,school_id=s.school_id,stage='高中'))
        # Explicit initialization event rather than forged user actions.
        db.add(m.WaveEvent(id=uid('wave-event-'+wave.id),wave_id=wave.id,actor_id='u-bureau',version=wave.version,action='演示数据初始化',changes={'before':None,'after':{'note':LABEL}},created_at=at(28)))
    db.flush()
    rng=random.Random(20261029)
    for i,s in enumerate(roster):
        baseline=rng.uniform(61,90)
        if s.id=='student-6-0':baseline=81
        if s.id=='student-6-1':baseline=68
        for wi,wave in enumerate(waves[:2]):
            if wi==1 and i in (23,47,71,95):continue # Four students await make-up observation.
            level=baseline+(rng.uniform(-4.5,6.5) if wi else 0)
            dimensions=[round(max(45,min(98,level+rng.uniform(-7,7))),1) for _ in range(6)]
            subjects=[round(max(35,min(99,level+rng.uniform(-12,10))),1) for _ in range(6)]
            db.add(m.Assessment(id=uid(f'assessment-{wi}-{s.id}'),student_id=s.id,wave_id=wave.id,score=round(sum(dimensions)/6,1),dimensions=dimensions,subjects=subjects))
    db.flush()
    # Current and completed collection cycles, with real frozen targets and class totals.
    for wi,(wave,collection_id) in enumerate([(waves[0],'demo-collection-baseline'),(waves[1],'report-1')]):
        completed=wi==0
        collection=m.CollectionTask(id=collection_id,region_id=REGION,owner_id='u-bureau',wave_id=wave.id,
            name='高一入学摸底资料核对' if completed else '高一阶段观察资料核对',
            note='核对本班名册、缺测原因与观察记录。未完成观察的学生保留缺测，安排补测后再更新；不得以零分代替缺测。',
            starts_at=wave.starts_at.date(),ends_at=wave.ends_at,config={'schoolIds':['school-0','school-1'],'stages':['高中']},
            status='已完成' if completed else '已发布',legacy=False,version=3 if completed else 2,
            created_at=wave.published_at,published_at=wave.published_at,closed_at=wave.closed_at if completed else None)
        db.add(collection);db.flush()
        for si,school_id in enumerate(['school-0','school-1']):
            task_id='report-1' if wi==1 and si==0 else f'demo-report-{wi}-{si}'
            task=m.Task(id=task_id,region_id=REGION,school_id=school_id,collection_id=collection_id,wave_id=wave.id,kind='report',
                name=collection.name,note=collection.note,owner_id='u-bureau',due_date=wave.ends_at.isoformat(),
                status='已完成' if completed else '已发布',version=2 if completed else 1,created_at=wave.published_at,
                submitted_at=wave.closed_at if completed else None,summary_note='两个班级已核对，名册与有效记录一致。' if completed else '')
            db.add(task);db.flush()
            for ci,(cls,teacher,members) in enumerate(classes):
                if cls.school_id!=school_id:continue
                status='已通过' if completed or ci==0 else '待审核' if ci==1 else '待提交' if ci==2 else '已退回'
                sub_id=uid(f'collection-sub-{wi}-{cls.id}')
                db.add(m.Submission(id=sub_id,task_id=task_id,class_id=cls.id,target_key=cls.id,status=status,
                    snapshot=dict(name=cls.name,grade=cls.grade,stage='高中',stages=['高中'],studentCount=24),
                    note=('已核对24名学生资料；入学摸底记录齐全。' if completed else '已核对24名学生资料，其中1名学生请假，已安排补测。') if status!='待提交' else '',
                    review_note='名册与有效记录一致，缺测原因已说明。' if status=='已通过' else '请补充缺测学生的补测安排与预计完成时间。' if status=='已退回' else '',
                    submitted_at=datetime(2026,9,18,8) if completed else at(26) if status!='待提交' else None,
                    reviewed_at=datetime(2026,9,19,8) if completed else at(27) if status in ('已通过','已退回') else None,
                    updated_at=at(28),version=3 if status in ('已通过','已退回') else 2 if status=='待审核' else 1))
                for s in members:db.add(m.CollectionStudent(collection_id=collection_id,student_id=s.id,school_id=s.school_id,class_id=cls.id,stage='高中'))
        db.add(m.CollectionEvent(id=uid('collection-event-'+collection_id),collection_id=collection_id,actor_id='u-bureau',action='演示数据初始化',changes={'说明':LABEL},created_at=at(28)))
    db.flush()
    # Three manageable student tasks and two teacher work items.
    task_specs=[
        ('growth-1','阅读札记：从文本中找到证据','阅读本周选文，选择一个观点，摘录两处文本证据并说明理由，建议200—300字。','2026-11-03',0),
        ('demo-growth-math','数学错题归因与再练习','选择本周两道错题，说明错误原因，完成同类练习并核对解题步骤。','2026-10-30',1),
        ('demo-growth-cooperation','小组探究：校园节水观察','记录一个校园用水现象，小组讨论可执行的改进办法；每人提交自己的观察与分工。','2026-11-06',2),
    ]
    feedback=['论点与文本证据对应清楚，下次可以补充对不同解释的比较。','已说明漏解条件的原因，再练习中能完整检验结果。','观察记录具体，建议注明观察时段，便于小组复查。']
    for tid,title,note,deadline,ti in task_specs:
        task=m.Task(id=tid,region_id=REGION,school_id='school-0',class_id='class-6',kind='growth',name=title,note=note,owner_id='u-teacher',due_date=deadline,status='已发布',created_at=at(22+ti))
        db.add(task);db.flush()
        for i,s in enumerate(classes[0][2]):
            if ti==0:status=['已通过']*12+['待审核']*6+['进行中']*3+['待开始']*3
            elif ti==1:status=['已退回']+['已通过']*14+['待审核']*5+['进行中']*4
            else:status=['进行中']*8+['待开始']*16
            state=status[i];sid=uid(f'growth-sub-{tid}-{s.id}')
            content=('我先标出文章的中心观点，再用人物对话和行动两处证据来解释；两处证据支持的侧重点不同。' if ti==0 else '第一道题漏看了取值范围；第二道题移项时符号写错。我补做了同类题，并逐步检查条件。') if state in ('已通过','待审核','已退回') else ''
            review='请补写第二道题的检验过程，说明如何确认答案满足原题条件。' if state=='已退回' else feedback[ti] if state=='已通过' else ''
            db.add(m.Submission(id=sid,task_id=tid,class_id='class-6',student_id=s.id,target_key=s.id,status=state,note=content,review_note=review,
                submitted_at=at(26,7) if state in ('已通过','待审核','已退回') else None,reviewed_at=at(27,8) if review else None,
                updated_at=at(27),version=3 if review else 2 if state=='待审核' else 1))
    for i,(title,note,deadline) in enumerate([
        ('核对阶段观察补测名单','联系请假学生确认返校时间，11月3日前完成补测安排并更新缺测说明。','2026-11-03'),
        ('筹备期中学习交流会','整理学生自评问题，准备学习计划与作息建议；个别情况单独沟通。','2026-11-05'),
    ]):
        db.add(m.Task(id=f'demo-work-{i}',region_id=REGION,school_id='school-0',class_id='class-6',kind='work',name=title,note=note,owner_id='u-teacher',due_date=deadline,status='进行中' if i==0 else '待开始',created_at=at(27)))
    db.flush()
    # Daily records are separate from formal monitoring, with excused absence kept null.
    days=[date(2026,10,d) for d in (19,20,21,22,23,26,27,28)]
    for ci,(cls,teacher,members) in enumerate(classes):
        for di,day in enumerate(days):
            db.add(m.ClassDailyBatch(class_id=cls.id,record_date=day,school_id=cls.school_id,request_id=uid(f'daily-{ci}-{day}'),request_hash=hashlib.sha256(f'{ci}-{day}'.encode()).hexdigest(),actor_id=teacher,roster_token=roster_token(members),version=1,created_at=at(day.day),updated_at=at(day.day)))
            for i,s in enumerate(members):
                leave=i==23 and di in (6,7);late=(ci+i+di*3)%71==0 and not leave
                performance=None if leave or (i+di)%7==0 else [3,4,4,5,3][(i+di)%5]
                db.add(m.ClassDailyRecord(id=uid(f'daily-row-{s.id}-{day}'),class_id=cls.id,school_id=cls.school_id,student_id=s.id,record_date=day,attendance='请假' if leave else '迟到' if late else '出勤',performance=performance,note='病假，已与监护人核实；返校后补充学习材料。' if leave else '到校稍晚，已提醒提前安排出行。' if late else '能主动说明解题步骤，并听取同伴建议。' if i==0 and di==7 else '',actor_id=teacher,created_at=at(day.day),updated_at=at(day.day)))
    # A few actionable support cases, never a fabricated clinical diagnosis.
    cases=[(classes[0][2][1],'case-student-6-1','跟踪中','王丽','学业预警','连续两周数学作业中出现相同的条件遗漏，学生反馈课后整理时间不足。','每周二安排15分钟错题复盘，先核对题目条件再独立订正；两周后结合订正记录与学生反馈复核。'),
           (classes[1][2][8],'demo-case-2','未制定','王丽','家庭支持','学生反馈家中近期学习空间受施工影响，希望使用校内自习空间。',''),
           (classes[2][2][6],'demo-case-3','待复核','沈清和','行为表现','课堂发言时常打断同伴，已通过轮流发言规则和课后反馈练习改善。','采用发言提示卡与小组轮次约定，每周记录两次合作活动；结合观察与学生自评申请学校复核。')]
    for student,cid,status,owner,kind,note,plan in cases:
        case=db.get(m.InterventionCase,cid)
        if not case:case=m.InterventionCase(id=cid,student_id=student.id);db.add(case)
        case.status=status;case.owner=owner;case.kind=kind;case.note=note;case.plan=plan;case.risk='低风险' if kind=='家庭支持' else '中风险';case.due_date='2026-11-06';case.version=1
        db.flush();actor='u-teacher' if student.school_id=='school-0' else 'demo-teacher-1'
        db.add(m.CaseEvent(id=uid('case-event-'+cid),case_id=cid,actor_id=actor,action='演示数据初始化',note=note+' '+LABEL,version=1,created_at=at(27)))
    for i,(student,kind,body) in enumerate([
        (classes[0][2][0],'comment','阅读讨论中能引用原文支持观点，也愿意听取不同解释。下一步练习比较两种解释的依据。'),
        (classes[0][2][1],'followup','一起检查本周两道错题的条件标注，关注学生能否独立说出遗漏原因；下周二再核对。'),
    ]):
        rid=uid(f'record-{i}')
        db.add(m.StudentRecord(id=rid,student_id=student.id,school_id=student.school_id,region_id=REGION,author_id='u-teacher',request_id=uid(f'record-request-{i}'),request_hash=hashlib.sha256(body.encode()).hexdigest(),kind=kind,occurred_on=date(2026,10,27),due_date=date(2026,11,3) if kind=='followup' else None,body=body,created_at=at(27),updated_at=at(27)))
    # Original single generic greeting stays as a historical sample; new conversation is concrete.
    conversation=[('u-student','u-teacher','老师，我的阅读札记已经提交了。两处证据说明的重点不同，这样写可以吗？',27,9),
                  ('u-teacher','u-student','可以，关键是说明每处证据怎样支持你的观点。我已在任务反馈中写了建议，你可以再比较两种解释。',27,10),
                  ('u-student','u-teacher','我看到了反馈，准备补一段比较。数学订正的检验过程我也会一起补充。',28,9),
                  ('u-teacher','u-student','好的。先把思路写清楚，遇到不确定的步骤可以在明天课后带来一起讨论。',28,10)]
    for i,(sender,recipient,body,day,hour) in enumerate(conversation):
        db.add(m.Message(id=uid(f'message-{i}'),thread_id='thread-student',sender_id=sender,recipient_id=recipient,body=body,created_at=at(day,hour),read_at=at(28,11) if i<3 else None))
    for i,(kind,title,category,body,day) in enumerate([
        ('reflection','把错题原因说清楚','学业能力','这周我发现自己容易漏看题目的限制条件。订正时先圈出条件，再写每一步理由，比只抄正确答案更容易记住。',26),
        ('activity','校园节水观察的小组分工','社会责任','我负责记录午间洗手区的用水情况，同伴整理建议。我们准备先核对不同时间段的情况，再提出可执行的小办法。',27),
        ('reflection','一次阅读讨论后的想法','人文素养','同一段人物对话可以有不同理解。听完同伴的解释后，我重新找了上下文，发现自己的证据还需要补充。',28),
    ]):
        db.add(m.PersonalGrowthEntry(id=uid(f'personal-{i}'),owner_id='u-student',student_id='student-6-0',initial_hash=hashlib.sha256(body.encode()).hexdigest(),kind=kind,title=title,category=category,body=body,occurred_on=f'2026-10-{day}',created_at=at(day),updated_at=at(day)))
    db.flush()
    # Generate current report snapshots from the same aggregation code as the UI.
    from . import analysis, school_analysis
    for ident in ['u-bureau','u-school','u-teacher']:
        user=db.get(m.User,ident)
        module=analysis if user.role=='bureau' else school_analysis
        f=module.Filters(waveId='demo-2026-october')
        data=module.aggregate(db,user,f)
        *_,key=module.resolve(db,user,f)
        title=('区域' if user.role=='bureau' else '明远高级中学')+' · 2026年秋季阶段观察'+('班级分析' if user.role=='teacher' else '分析报告')
        db.add(m.AnalysisReport(id=uid('report-'+ident),region_id=REGION,actor_id=ident,scope_key=key,title=title,snapshot=data))
    db.flush()
    return dict(schools=2,classes=4,students=96,waves=3,collections=2,growthTasks=3,workTasks=2,cases=3,dailyRows=768,personalEntries=3,label=LABEL)
