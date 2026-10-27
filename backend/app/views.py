import json
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import DynamicAssessment, IndicatorVersion, Assessment, CaseEvent, ClassRoom, InterventionCase, Message, School, Student, Submission, Task, Thread, User, Wave


def school_row(row: School) -> dict:
    return {"id": row.id, "schoolId": row.id, "regionId": row.region_id, "code": row.code, "name": row.name, "school": row.name, "stage": row.stage, "type": row.school_type, "status": "正常"}


def class_row(db: Session, row: ClassRoom) -> dict:
    school = db.get(School, row.school_id)
    return {"id": row.id, "classId": row.id, "schoolId": row.school_id, "regionId": school.region_id, "code": row.code, "name": row.name, "class": row.name, "school": school.name, "grade": row.grade, "stage": row.stage, "status": "正常"}


def assessment_history(db: Session, student_id: str) -> list[dict]:
    rows = db.execute(select(Assessment, Wave).join(Wave, Assessment.wave_id == Wave.id).where(Assessment.student_id == student_id).order_by(Wave.starts_at, Wave.id)).all()
    clean = lambda number: round(number, 1) if number is not None else None
    history = [{"waveId": wave.id, "label": wave.name, "date": wave.starts_at.date().isoformat(), "assessmentMode": "fixed", "indicatorVersionId": None, "score": clean(result.score), "scores": [clean(number) for number in result.dimensions], "subjects": [clean(number) for number in result.subjects]} for result, wave in rows]
    dynamic = db.execute(select(DynamicAssessment, Wave, IndicatorVersion).join(Wave, DynamicAssessment.wave_id == Wave.id).join(IndicatorVersion, DynamicAssessment.indicator_version_id == IndicatorVersion.id).where(DynamicAssessment.student_id == student_id, DynamicAssessment.valid.is_(True), DynamicAssessment.indicator_version_id == Wave.indicator_version_id, Wave.assessment_mode == 'indicators')).all()
    history.extend({"waveId": wave.id, "label": wave.name, "date": wave.starts_at.date().isoformat(), "assessmentMode": "indicators", "indicatorVersionId": version.id, "indicatorVersionName": version.name, "score": result.calculated.get('score'), "scores": [], "subjects": [], "indicatorResult": result.calculated} for result, wave, version in dynamic)
    return sorted(history, key=lambda r: (r['date'], r['waveId']))



def student_row(db: Session, row: Student, *, include_history: bool = True) -> dict:
    cls = db.get(ClassRoom, row.class_id)
    school = db.get(School, row.school_id)
    result = {"id": row.id, "studentId": row.id, "sid": row.student_no, "name": row.name, "schoolId": row.school_id, "school": school.name, "regionId": school.region_id, "classId": row.class_id, "class": cls.name, "grade": cls.grade, "stage": cls.stage, "gender": row.gender or "", "phone": row.phone or "", "risk": row.risk, "status": "在校"}
    if include_history:
        history = assessment_history(db, row.id)
        current = history[-1] if history else None
        previous = history[-2] if len(history) > 1 else None
        result.update({"assessmentHistory": json.dumps(history, ensure_ascii=False), "score": current["score"] if current else None, "previous": previous["score"] if previous else None, "scores": json.dumps(current["scores"] if current else [None] * 6), "previousScores": json.dumps(previous["scores"] if previous else [None] * 6), "subjects": json.dumps(current["subjects"] if current else [None] * 6), "previousSubjects": json.dumps(previous["subjects"] if previous else [None] * 6), "wave": current["label"] if current else "", "waveId": current["waveId"] if current else ""})
    return result


def wave_row(row: Wave) -> dict:
    return {"id": row.id, "code": row.code, "name": row.name, "regionId": row.region_id, "date": row.starts_at.date().isoformat(), "year": str(row.starts_at.year), "status": row.status}


def task_row(db: Session, row: Task) -> dict:
    school = db.get(School, row.school_id)
    cls = db.get(ClassRoom, row.class_id) if row.class_id else None
    owner = db.get(User, row.owner_id)
    return {"id": row.id, "collectionId": row.collection_id, "name": row.name, "kind": row.kind, "note": row.note, "status": row.status, "dueDate": row.due_date, "date": row.created_at.date().isoformat(), "regionId": row.region_id, "schoolId": row.school_id, "school": school.name, "classId": row.class_id, "class": cls.name if cls else "", "grade": cls.grade if cls else "", "stage": cls.stage if cls else "", "waveId": row.wave_id, "owner": owner.name, "ownerRole": owner.role, "version": row.version}


def submission_row(db: Session, row: Submission) -> dict:
    cls = db.get(ClassRoom, row.class_id)
    school = db.get(School, cls.school_id)
    student = db.get(Student, row.student_id) if row.student_id else None
    return {"id": row.id, "name": student.name if student else cls.name, "assignmentId": row.task_id, "studentId": row.student_id, "classId": row.class_id, "class": (row.snapshot or {}).get("name", cls.name), "grade": (row.snapshot or {}).get("grade", cls.grade), "stage": (row.snapshot or {}).get("stage", cls.stage), "schoolId": cls.school_id, "regionId": school.region_id, "status": row.status, "note": row.note, "reviewNote": row.review_note, "date": row.updated_at.date().isoformat(), "progress": 100 if row.status in ("已通过", "待审核") else 0, "version": row.version}


def case_row(db: Session, row: InterventionCase) -> dict:
    student = db.get(Student, row.student_id)
    base = student_row(db, student, include_history=False)
    events = db.execute(select(CaseEvent, User).join(User, CaseEvent.actor_id == User.id).where(CaseEvent.case_id == row.id).order_by(CaseEvent.created_at)).all()
    history = "\n".join(f"{event.created_at.date().isoformat()}｜{actor.name}｜{event.action}：{event.note}" for event, actor in events)
    return {"id": row.id, "name": student.name, "studentId": student.id, "classId": student.class_id, "class": base["class"], "grade": base["grade"], "stage": base["stage"], "schoolId": student.school_id, "regionId": base["regionId"], "school": base["school"], "status": row.status, "risk": row.risk, "type": row.kind, "owner": row.owner, "dueDate": row.due_date, "plan": row.plan, "note": row.note, "history": history, "version": row.version}


def message_row(db: Session, row: Message) -> dict:
    sender = db.get(User, row.sender_id)
    thread = db.get(Thread, row.thread_id)
    student = db.get(Student, thread.student_id)
    school = db.get(School, student.school_id)
    return {"id": row.id, "threadId": row.thread_id, "name": sender.name, "senderId": row.sender_id, "recipientId": row.recipient_id, "studentId": student.id, "classId": student.class_id, "schoolId": student.school_id, "regionId": school.region_id, "channel": "student", "createdAt": row.created_at.isoformat()+"Z", "note": row.body, "date": row.created_at.strftime("%Y-%m-%d %H:%M"), "status": "已读" if row.read_at else "未读", "avatar": "/assets/student-avatar.png" if sender.role == "student" else "/assets/teacher-avatar.png"}


def metrics(role: str, pupils: list[dict], classes: list[dict], submissions: list[dict], cases: list[dict], messages: list[dict]) -> list[dict]:
    scores = [float(p["score"]) for p in pupils if isinstance(p.get("score"), (int, float))]
    groups = set()
    for p in pupils:
        history = json.loads(p.get('assessmentHistory') or '[]')
        if history and p.get('score') is not None: groups.add(history[-1].get('indicatorVersionId') or 'fixed')
    average = round(sum(scores) / len(scores), 1) if scores and len(groups) <= 1 else "—"
    complete = sum(s["status"] == "已通过" for s in submissions)
    rate = round(complete / len(submissions) * 100, 1) if submissions else 0
    labels = [
        ("在校学生数", len(pupils), "GraduationCap", "blue", "人"),
        ("班级数", len(classes), "Building2", "green", "个"),
        ("填报审核完成率", f"{rate}%", "PieChart", "purple", ""),
        ("重点预警学生", sum(p["risk"] == "重点关注" for p in pupils), "TriangleAlert", "red", "人"),
        ("平均发展指数", average, "ChartNoAxesColumn", "purple", ""),
    ]
    if role == "student":
        labels = [("综合发展指数", pupils[0].get("score") if pupils else "—", "ChartNoAxesColumn", "blue", ""), ("已完成成长任务", complete, "ClipboardList", "green", "项"), ("未读老师反馈", sum(m["status"] == "未读" for m in messages), "Heart", "red", "条")]
    return [{"label": label, "value": str(value) if value is not None else "—", "icon": icon, "color": color, "unit": unit, "foot": "当前筛选范围"} for label, value, icon, color, unit in labels]
