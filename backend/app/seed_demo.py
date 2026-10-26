from datetime import datetime
from sqlalchemy import select

from .db import SessionLocal, settings
from .models import Assessment, ClassRoom, InterventionCase, Message, Region, School, Student, Submission, Task, TeacherClass, Thread, User, Wave
from .security import hasher, new_id


def main():
    if not settings.demo_seed:
        raise SystemExit("Set DEMO_SEED=true to allow fictitious demo data")
    with SessionLocal.begin() as db:
        if db.scalar(select(User.id)):
            raise SystemExit("Database already contains users; refusing to seed")
        db.add(Region(id="westlake", name="西湖区"))
        db.flush()
        schools = [School(id="school-0", region_id="westlake", code="DEMO-S1", name="杭州市西湖区实验学校", stage="高中"), School(id="school-1", region_id="westlake", code="DEMO-S2", name="文一中学", stage="高中")]
        db.add_all(schools)
        db.flush()
        classes = [ClassRoom(id="class-6", school_id="school-0", code="G10-3", name="高一（3）班", grade="高一", stage="高中"), ClassRoom(id="class-9", school_id="school-1", code="G10-1", name="高一（1）班", grade="高一", stage="高中")]
        db.add_all(classes)
        db.flush()
        students = [Student(id="student-6-0", school_id="school-0", class_id="class-6", student_no="20240118", name="李梓涵"), Student(id="student-6-1", school_id="school-0", class_id="class-6", student_no="20240119", name="张子轩", risk="重点关注"), Student(id="student-9-0", school_id="school-1", class_id="class-9", student_no="20240201", name="林一诺")]
        db.add_all(students)
        db.flush()
        credentials = [("u-bureau", "bureau_demo", "张建国", "bureau", None, None), ("u-school", "school_demo", "周校长", "school", "school-0", None), ("u-teacher", "teacher_demo", "王丽", "teacher", "school-0", None), ("u-student", "student_demo", "李梓涵", "student", "school-0", "student-6-0")]
        for user_id, account, name, role, school_id, student_id in credentials:
            db.add(User(id=user_id, account=account, password_hash=hasher.hash("DemoPass123!"), name=name, role=role, region_id="westlake", school_id=school_id, student_id=student_id))
        db.flush()
        db.add(TeacherClass(user_id="u-teacher", class_id="class-6"))
        waves = [Wave(id="2024-spring", region_id="westlake", code="2024-SP", name="2024年春季监测", starts_at=datetime(2024, 5, 20), legacy=True), Wave(id="2024-autumn", region_id="westlake", code="2024-AU", name="2024年秋季监测", starts_at=datetime(2024, 11, 20), legacy=True)]
        db.add_all(waves)
        db.flush()
        for student in students:
            for i, wave in enumerate(waves):
                score = 82.1 + i * 3.1 if student.id == "student-6-0" else 74 + i * 2
                db.add(Assessment(id=new_id(), student_id=student.id, wave_id=wave.id, score=score, dimensions=[score + 1, score, None, score - 2, score + 2, score - 1], subjects=[86 + i, 92 + i, None, 88 + i, 84 + i, 87 + i]))
        db.add(InterventionCase(id="case-student-6-1", student_id="student-6-1", status="未制定", risk="中风险", kind="学业预警", note="近期学习动力下降"))
        report = Task(id="report-1", region_id="westlake", school_id="school-0", kind="report", name="学生发展监测数据填报", note="核对班级数据后提交学校审核", due_date="2026-11-20", owner_id="u-bureau")
        growth = Task(id="growth-1", region_id="westlake", school_id="school-0", class_id="class-6", kind="growth", name="阅读成长记录", note="完成阅读并记录收获", due_date="2026-11-20", owner_id="u-teacher")
        db.add_all([report, growth])
        db.flush()
        db.add(Submission(id="report-sub-1", task_id=report.id, class_id="class-6", target_key="class-6", status="待提交"))
        for student in students[:2]:
            db.add(Submission(id=f"growth-sub-{student.id}", task_id=growth.id, class_id="class-6", student_id=student.id, target_key=student.id, status="待开始"))
        db.add(Thread(id="thread-student", student_id="student-6-0", teacher_id="u-teacher"))
        db.flush()
        db.add(Message(id=new_id(), thread_id="thread-student", sender_id="u-teacher", recipient_id="u-student", body="这次有进步，继续保持。"))
        from .collections import wrap_legacy
        db.flush()
        wrap_legacy(db, report)
    print("Fictitious demo data created; accounts: *_demo / DemoPass123!")


if __name__ == "__main__":
    main()
