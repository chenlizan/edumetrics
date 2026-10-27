from datetime import date, datetime
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .db import get_db
from .case_workflow import apply_transition
from .models import Region, Assessment, AuditLog, CaseEvent, ClassRoom, InterventionCase, Message, School, Student, Submission, Task, TeacherClass, Thread, User, Wave, WaveStudent, utcnow
from .scopes import class_ids, classes_query, get_class, get_student, schools_query, students_query
from .security import current_session, current_user, hasher, identity, login, logout, make_captcha, new_id, require_role
from .views import assessment_history, case_row, class_row, message_row, metrics, school_row, student_row, submission_row, task_row, wave_row
from .imports import router as imports_router
from .exports import router as exports_router
from .accounts import router as accounts_router
from .waves import router as waves_router, guard_write
from .indicators import router as indicators_router
from .indicator_results import router as indicator_results_router
from .collections import router as collections_router, wrap_legacy, lock_for_transition, record_transition


from .student_archives import router as student_archives_router
from .analysis import router as analysis_router
from .intervention import router as intervention_router
from .governance import router as governance_router
from .bureau_dashboard import router as bureau_dashboard_router
from .school_overview import router as school_overview_router
from .school_analysis import router as school_analysis_router
from .teacher_workbench import router as teacher_workbench_router
from .teacher_classes import router as teacher_classes_router
from .school_reports import router as school_reports_router
from .school_intervention import router as school_intervention_router

app = FastAPI(title="EduMetrics API", version="1.0.0")
from .student_portal import router as student_portal_router
app.include_router(student_portal_router)
from .personal_growth import router as personal_growth_router
app.include_router(personal_growth_router)
from .growth_attachments import router as growth_attachments_router, PrivateAttachmentBodyLimit
app.include_router(growth_attachments_router)
app.add_middleware(PrivateAttachmentBodyLimit)
from .task_attachments import router as task_attachments_router, TaskAttachmentBodyLimit
app.include_router(task_attachments_router)
from .task_editing import router as task_editing_router
app.include_router(task_editing_router)
from .task_batch_review import router as task_batch_review_router
from .growth_review import ensure_growth_review, apply_growth_review
app.include_router(task_batch_review_router)
from .task_review_history import router as task_review_history_router
app.include_router(task_review_history_router)
from .task_individual_review import router as task_individual_review_router, record_individual_review
app.include_router(task_individual_review_router)
from .submission_attachments import router as submission_attachments_router, freeze as freeze_submission_files
app.include_router(submission_attachments_router)
from .case_plan_editing import router as case_plan_editing_router
from .management_task_history import router as management_task_history_router
app.include_router(case_plan_editing_router)
app.include_router(management_task_history_router)
app.add_middleware(TaskAttachmentBodyLimit)
from .class_management import router as class_management_router
app.include_router(class_management_router)
from .class_daily import router as class_daily_router
app.include_router(class_daily_router)
from .school_class_management import router as school_class_management_router
app.include_router(school_class_management_router)
from .student_records import router as student_records_router
app.include_router(student_records_router)
app.include_router(student_archives_router)
app.include_router(analysis_router)
app.include_router(intervention_router)
app.include_router(governance_router)
app.include_router(bureau_dashboard_router)
app.include_router(school_overview_router)
app.include_router(school_analysis_router)
app.include_router(school_intervention_router)
app.include_router(school_reports_router)
app.include_router(teacher_workbench_router)
app.include_router(teacher_classes_router)
from .teacher_operations import router as teacher_operations_router
app.include_router(teacher_operations_router)
from .school_analysis import teacher_router as teacher_analysis_router
from .school_intervention import teacher_router as teacher_intervention_router
app.include_router(teacher_analysis_router)
app.include_router(teacher_intervention_router)
app.include_router(imports_router)
app.include_router(exports_router)
app.include_router(accounts_router)
app.include_router(waves_router)
app.include_router(indicators_router)
app.include_router(indicator_results_router)
app.include_router(collections_router)
PREFIX = "/api/v1"


class LoginInput(BaseModel):
    account: str
    password: str
    challengeId: str
    code: str


class TaskInput(BaseModel):
    name: str = Field(min_length=1, max_length=180)
    note: str = Field(min_length=1)
    kind: Literal["report", "growth", "work"]
    schoolId: str | None = None
    classId: str | None = None
    waveId: str | None = None
    dueDate: date


class ActionInput(BaseModel):
    action: str
    note: str = ""
    targetId: str | None = None
    expectedVersion: int = Field(ge=1)
    owner: str | None = None
    dueDate: date | None = None
    plan: str | None = None


class MessageInput(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class CaseInput(BaseModel):
    studentId: str
    risk: str = "中风险"
    type: str = "学业预警"
    note: str = ""


class StudentEdit(BaseModel):
    name: str | None = None
    phone: str | None = None
    risk: str | None = None


def page(db: Session, statement, number: int, size: int, serializer):
    total = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery())) or 0
    rows = db.scalars(statement.offset((number - 1) * size).limit(size)).all()
    return {"items": [serializer(row) for row in rows], "total": total, "page": number, "size": size}


def log(db: Session, user: User, action: str, target_id: str):
    db.add(AuditLog(id=new_id(), actor_id=user.id, action=action, target_id=target_id))


def task_query(db: Session, user: User):
    q = select(Task).where(Task.region_id == user.region_id)
    if user.role != "bureau":
        q = q.where(Task.school_id == user.school_id)
    if user.role == "teacher":
        permitted = list(db.scalars(classes_query(db,user).with_only_columns(ClassRoom.id)))
        report_ids = select(Submission.task_id).where(Submission.class_id.in_(permitted))
        q = q.where(or_(Task.class_id.in_(permitted), Task.id.in_(report_ids)))
    if user.role == "student":
        own_ids = select(Submission.task_id).where(Submission.student_id == user.student_id)
        q = q.where(Task.kind == "growth", Task.id.in_(own_ids))
    return q


def submission_query(db: Session, user: User):
    q = select(Submission).join(Task, Submission.task_id == Task.id).where(Task.region_id == user.region_id)
    if user.role != "bureau":
        q = q.where(Task.school_id == user.school_id)
    if user.role == "teacher":
        q = q.where(Submission.class_id.in_(classes_query(db,user).with_only_columns(ClassRoom.id)), or_(Submission.student_id.is_(None), Submission.student_id.in_(students_query(db,user).with_only_columns(Student.id))))
    if user.role == "student":
        q = q.where(Submission.student_id == user.student_id)
    return q


def case_query(db: Session, user: User):
    q = select(InterventionCase).join(Student, InterventionCase.student_id == Student.id).join(School).where(School.region_id == user.region_id)
    if user.role != "bureau":
        q = q.where(Student.school_id == user.school_id)
    if user.role == "teacher":
        q = q.where(Student.id.in_(students_query(db,user).with_only_columns(Student.id)))
    if user.role == "student":
        q = q.where(False)
    return q


def message_query(user: User):
    q = select(Message).join(Thread, Message.thread_id == Thread.id)
    if user.role == "teacher":
        permitted = select(TeacherClass.class_id).where(TeacherClass.user_id == user.id)
        q = q.join(Student, Thread.student_id == Student.id).where(Thread.teacher_id == user.id, Student.school_id == user.school_id, Student.class_id.in_(permitted))
    elif user.role == "student":
        q = q.where(Thread.student_id == user.student_id)
    else:
        q = q.where(False)
    return q


@app.get(f"{PREFIX}/health")
def health():
    return {"status": "ok"}


@app.get(f"{PREFIX}/auth/captcha")
def captcha(db: Session = Depends(get_db)):
    return make_captcha(db)


@app.post(f"{PREFIX}/auth/login")
def auth_login(body: LoginInput, request: Request, response: Response, db: Session = Depends(get_db)):
    return login(db, request, response, body.account.strip(), body.password, body.challengeId, body.code)


@app.get(f"{PREFIX}/auth/me")
def auth_me(session: tuple[User, object] = Depends(current_session), db: Session = Depends(get_db)):
    user, token = session
    return {"user": identity(db, user), "csrfToken": token.csrf_token}


@app.post(f"{PREFIX}/auth/logout")
def auth_logout(response: Response, session: tuple[User, object] = Depends(current_session), db: Session = Depends(get_db)):
    logout(db, response, session[1])
    return {"ok": True}


def school_management_rows(db: Session, user: User, rows: list[dict]):
    """Add real region and scoped enrollment data in two queries per page."""
    region = db.get(Region, user.region_id)
    ids = [row["id"] for row in rows]
    counts = dict(db.execute(students_query(db, user).with_only_columns(Student.school_id, func.count())
                            .where(Student.school_id.in_(ids)).group_by(Student.school_id)).all()) if ids else {}
    return [{**row, "district": region.name if region else None,
             "students": counts.get(row["id"], 0)} for row in rows]


@app.get(f"{PREFIX}/schools")
def schools(page_no: int = Query(1, alias="page", ge=1), size: int = Query(50, ge=1, le=200),
            q: str = "", regionId: str = "", stage: str = "", stageMatch: Literal["contains", "exact"] = "contains",
            schoolType: Literal["", "公办", "民办", "其他", "未录入"] = "",
            user: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = schools_query(user)
    if q.strip():
        statement = statement.where(or_(School.name.contains(q.strip(), autoescape=True), School.code.contains(q.strip(), autoescape=True)))
    if regionId:
        statement = statement.where(School.region_id == regionId)
    if stage:
        statement = statement.where(func.trim(School.stage) == stage if stageMatch == "exact"
                                    else School.stage.contains(stage, autoescape=True))
    if schoolType:
        statement = statement.where(School.school_type.is_(None) if schoolType == "未录入" else School.school_type == schoolType)
    result = page(db, statement.order_by(School.name, School.id), page_no, size, school_row)
    result["items"] = school_management_rows(db, user, result["items"])
    return result


@app.get(f"{PREFIX}/schools/{{school_id}}")
def school_detail(school_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.scalar(schools_query(user).where(School.id == school_id))
    if not row:
        raise HTTPException(404, "学校不存在或无权访问")
    return school_management_rows(db, user, [school_row(row)])[0]


@app.get(f"{PREFIX}/classes")
def classes(page_no: int = Query(1, alias="page", ge=1), size: int = Query(50, ge=1, le=200), schoolId: str = "", q: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = classes_query(db, user)
    if schoolId:
        statement = statement.where(ClassRoom.school_id == schoolId)
    if q:
        statement = statement.where(ClassRoom.name.contains(q))
    return page(db, statement.order_by(ClassRoom.name), page_no, size, lambda row: class_row(db, row))


@app.get(f"{PREFIX}/classes/{{class_id}}")
def class_detail(class_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return class_row(db, get_class(db, user, class_id))


@app.get(f"{PREFIX}/students")
def students(page_no: int = Query(1, alias="page", ge=1), size: int = Query(50, ge=1, le=200), schoolId: str = "", classId: str = "", stage: str = "", grade: str = "", q: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = students_query(db, user)
    if schoolId:
        statement = statement.where(Student.school_id == schoolId)
    if classId:
        statement = statement.where(Student.class_id == classId)
    if stage or grade:
        statement = statement.join(ClassRoom, Student.class_id == ClassRoom.id)
        if stage:
            statement = statement.where(ClassRoom.stage == stage)
        if grade:
            statement = statement.where(ClassRoom.grade == grade)
    if q:
        statement = statement.where(or_(Student.name.contains(q), Student.student_no.contains(q)))
    return page(db, statement.order_by(Student.id), page_no, size, lambda row: student_row(db, row))


@app.get(f"{PREFIX}/students/{{student_id}}")
def student_detail(student_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return student_row(db, get_student(db, user, student_id))


@app.patch(f"{PREFIX}/students/{{student_id}}")
def student_edit(student_id: str, body: StudentEdit, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau", "school", "teacher")
    row = get_student(db, user, student_id)
    changes = body.model_dump(exclude_unset=True)
    for key, value in changes.items():
        if key == "name" and not value:
            raise HTTPException(422, "姓名不能为空")
        setattr(row, key, value)
    log(db, user, "student.update", row.id)
    db.commit()
    return student_row(db, row)


@app.get(f"{PREFIX}/students/{{student_id}}/assessments")
def assessments(student_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_student(db, user, student_id)
    return assessment_history(db, student_id)


@app.get(f"{PREFIX}/tasks")
def tasks(page_no: int = Query(1, alias="page", ge=1), size: int = Query(50, ge=1, le=200), kind: str = "", waveId: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = task_query(db, user)
    if waveId:
        statement = statement.where(Task.wave_id == waveId)
    if kind:
        statement = statement.where(Task.kind == kind)
    return page(db, statement.order_by(Task.created_at.desc()), page_no, size, lambda row: task_row(db, row))


@app.get(f"{PREFIX}/tasks/{{task_id}}")
def task_detail(task_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.scalar(task_query(db, user).where(Task.id == task_id))
    if not row:
        raise HTTPException(404, "任务不存在或无权访问")
    return task_row(db, row)


@app.post(f"{PREFIX}/tasks", status_code=201)
def task_create(body: TaskInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau", "school", "teacher")
    if body.kind == "report" and user.role not in ("bureau", "school") or body.kind != "report" and user.role != "teacher":
        raise HTTPException(403, "不能发布此类型任务")
    if body.kind == "report":
        school_id = body.schoolId or user.school_id
        school = db.get(School, school_id)
        if not school or school.region_id != user.region_id or user.role == "school" and school_id != user.school_id:
            raise HTTPException(403, "目标学校不在权限范围内")
        targets = db.scalars(select(ClassRoom).where(ClassRoom.school_id == school_id)).all()
        if not targets:
            raise HTTPException(422, "目标学校没有班级")
        class_id = None
    else:
        cls = get_class(db, user, body.classId or "")
        school_id, class_id = cls.school_id, cls.id
        targets = db.scalars(select(Student).where(Student.class_id == class_id)).all() if body.kind == "growth" else []
    if not body.name.strip() or not body.note.strip():
        raise HTTPException(422, '任务名称和要求不能为空')
    wave = guard_write(db, user, body.waveId, school_id=school_id, class_id=class_id)
    if wave and not wave.legacy:
        target_students = select(WaveStudent.student_id).where(WaveStudent.wave_id == body.waveId, WaveStudent.school_id == school_id)
        if body.kind == "report":
            target_classes = select(Student.class_id).where(Student.id.in_(target_students), Student.school_id == school_id)
            targets = db.scalars(select(ClassRoom).where(ClassRoom.school_id == school_id, ClassRoom.id.in_(target_classes))).all()
        elif body.kind == "growth":
            targets = [s for s in targets if s.id in set(db.scalars(target_students).all())]
        if body.kind in ("report", "growth") and not targets:
            raise HTTPException(422, "没有可填报的波次目标学生或班级")
    row = Task(id=new_id(), region_id=user.region_id, school_id=school_id, class_id=class_id, wave_id=body.waveId, kind=body.kind, name=body.name.strip(), note=body.note.strip(), due_date=body.dueDate.isoformat(), owner_id=user.id, status="待开始" if body.kind == "work" else "已发布")
    db.add(row)
    db.flush()
    for target in targets:
        db.add(Submission(id=new_id(), task_id=row.id, class_id=target.class_id if body.kind == "growth" else target.id, student_id=target.id if body.kind == "growth" else None, target_key=target.id, status="待开始" if body.kind == "growth" else "待提交"))
    if row.kind == "report":
        db.flush()
        wrap_legacy(db, row)
    log(db, user, "task.create", row.id)
    db.commit()
    return task_row(db, row)


@app.get(f"{PREFIX}/submissions")
def submissions(page_no: int = Query(1, alias="page", ge=1), size: int = Query(50, ge=1, le=200), taskId: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = submission_query(db, user)
    if taskId:
        statement = statement.where(Submission.task_id == taskId)
    if user.role == "teacher":
        statement = statement.order_by((Submission.status == "待审核").desc())
    return page(db, statement.order_by(Submission.updated_at.desc(), Submission.id), page_no, size, lambda row: submission_row(db, row))


@app.get(f"{PREFIX}/submissions/{{submission_id}}")
def submission_detail(submission_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.scalar(submission_query(db, user).where(Submission.id == submission_id))
    if not row:
        raise HTTPException(404, "提交记录不存在或无权访问")
    return submission_row(db, row)


TASK_RULES = {
    "开始任务": ("student", "growth", {"待开始", "已退回"}, "进行中"),
    "提交记录": ("student", "growth", {"待开始", "进行中", "已退回"}, "待审核"),
    "审核通过": ("teacher", "growth", {"待审核"}, "已通过"),
    "退回修改": ("teacher", "growth", {"待审核"}, "已退回"),
    "提交学校": ("teacher", "report", {"待提交", "已退回"}, "待审核"),
    "学校审核通过": ("school", "report", {"待审核"}, "已通过"),
    "退回填报": ("school", "report", {"待审核"}, "已退回"),
}


@app.post(f"{PREFIX}/tasks/{{task_id}}/transition")
def task_transition(task_id: str, body: ActionInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    task = db.scalar(task_query(db, user).where(Task.id == task_id))
    if not task:
        raise HTTPException(404, "任务不存在或无权访问")
    task, collection = lock_for_transition(db, user, task)
    if body.action in ("汇总提交", "完成任务"):
        if body.action == "汇总提交" and user.role != "school" or body.action == "完成任务" and user.role != "teacher":
            raise HTTPException(403, "当前角色无权执行此操作")
        if task.version != body.expectedVersion:
            raise HTTPException(409, "状态已变化，请刷新后重试")
        if not body.note.strip():
            raise HTTPException(422, "请填写处理说明")
        if body.action == "汇总提交":
            rows = db.scalars(select(Submission).where(Submission.task_id == task.id).with_for_update()).all()
            if user.role != "school" or task.kind != "report" or task.status == "已完成" or not rows or any(r.status != "已通过" for r in rows):
                raise HTTPException(409, "请先完成所有班级填报审核")
        elif user.role != "teacher" or task.kind != "work" or task.status == "已完成":
            raise HTTPException(409, "不能完成此任务")
        task.status = "已完成"
        task.version += 1
        record_transition(db, user, collection, task, body.action, body.note.strip())
        log(db, user, "task." + body.action, task.id)
        db.commit()
        return task_row(db, task)
    rule = TASK_RULES.get(body.action)
    if not rule or rule[0] != user.role or rule[1] != task.kind:
        raise HTTPException(403, "当前角色无权执行此操作")
    if user.role == "teacher" and task.kind == "growth":
        ensure_growth_review(task)
    statement = submission_query(db, user).where(Submission.task_id == task.id)
    if body.targetId:
        statement = statement.where(Submission.id == body.targetId)
    elif user.role == "student":
        statement = statement.where(Submission.student_id == user.student_id)
    elif user.role == "teacher":
        statement = statement.where(Submission.class_id.in_(class_ids(db, user)))
    else:
        raise HTTPException(422, "请指定提交记录")
    rows = db.scalars(statement.with_for_update().execution_options(populate_existing=True)).all()
    if len(rows) != 1:
        raise HTTPException(422, "请指定唯一的提交记录")
    row = rows[0]
    guard_write(db, user, task.wave_id, school_id=task.school_id, student_id=row.student_id)
    if row.version != body.expectedVersion or row.status not in rule[2]:
        raise HTTPException(409, "状态已变化，请刷新后重试")
    if body.action != "开始任务" and not body.note.strip():
        raise HTTPException(422, "请填写提交或审核说明")
    if user.role == "teacher" and task.kind == "growth":
        apply_growth_review(row, body.action, body.note.strip())
        record_individual_review(db, user, task, row, body.action)
    else:
        if user.role == "student":
            if task.status in ("已完成", "已关闭", "草稿"):
                raise HTTPException(409, "任务已结束或尚未发布")
            if body.action == "提交记录": freeze_submission_files(db, row)
        row.status, row.version, row.updated_at = rule[3], row.version + 1, utcnow()
        if body.action in ("学校审核通过", "退回填报"):
            row.review_note = body.note.strip()
        else:
            row.note = body.note.strip()
    if task.kind == "report":
        if body.action == "提交学校": row.submitted_at = utcnow()
        else: row.reviewed_at = utcnow()
        record_transition(db, user, collection, task, body.action, body.note.strip(), row)
    log(db, user, "submission." + body.action, row.id)
    db.commit()
    return submission_row(db, row)


@app.get(f"{PREFIX}/cases")
def cases(page_no: int = Query(1, alias="page", ge=1), size: int = Query(50, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau", "school", "teacher")
    return page(db, case_query(db, user).order_by(InterventionCase.id), page_no, size, lambda row: case_row(db, row))


@app.get(f"{PREFIX}/cases/{{case_id}}")
def case_detail(case_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau", "school", "teacher")
    row = db.scalar(case_query(db, user).where(InterventionCase.id == case_id))
    if not row:
        raise HTTPException(404, "干预记录不存在或无权访问")
    return case_row(db, row)


@app.post(f"{PREFIX}/cases", status_code=201)
def case_create(body: CaseInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau", "school", "teacher")
    get_student(db, user, body.studentId)
    if db.scalar(select(InterventionCase.id).where(InterventionCase.student_id == body.studentId)):
        raise HTTPException(409, "该学生已有干预记录")
    row = InterventionCase(id=new_id(), student_id=body.studentId, risk=body.risk, kind=body.type, note=body.note)
    db.add(row)
    log(db, user, "case.create", row.id)
    db.commit()
    return case_row(db, row)


@app.post(f"{PREFIX}/cases/{{case_id}}/transition")
def case_transition(case_id: str, body: ActionInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau", "school", "teacher")
    row = db.scalar(case_query(db, user).where(InterventionCase.id == case_id).with_for_update())
    if not row:
        raise HTTPException(404, "干预记录不存在或无权访问")
    apply_transition(row, body, user)
    db.add(CaseEvent(id=new_id(), case_id=row.id, actor_id=user.id, action=body.action, note=body.note.strip(), version=row.version))
    log(db, user, "case." + body.action, row.id)
    db.commit()
    return case_row(db, row)


@app.get(f"{PREFIX}/threads")
def threads(user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "teacher", "student")
    q = select(Thread).where(Thread.teacher_id == user.id) if user.role == "teacher" else select(Thread).where(Thread.student_id == user.student_id)
    if user.role == 'teacher':
        q = q.where(Thread.student_id.in_(students_query(db,user).with_only_columns(Student.id)))
    return [{"id": row.id, "studentId": row.student_id, "teacherId": row.teacher_id} for row in db.scalars(q).all()]


@app.post(f"{PREFIX}/threads", status_code=201)
def thread_create(studentId: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "teacher", "student")
    student = get_student(db, user, studentId)
    if user.role == "student":
        teachers = db.scalars(select(User).join(TeacherClass, TeacherClass.user_id == User.id).where(TeacherClass.class_id == student.class_id, User.active.is_(True))).all()
        if len(teachers) != 1:
            raise HTTPException(422, "班级教师未唯一配置")
        teacher_id = teachers[0].id
    else:
        teacher_id = user.id
    existing = db.scalar(select(Thread).where(Thread.student_id == student.id))
    if existing:
        if existing.teacher_id != teacher_id:
            previous_teacher = db.get(User, existing.teacher_id)
            if user.role == 'teacher' and previous_teacher and previous_teacher.active and previous_teacher.school_id == student.school_id and db.get(TeacherClass, (previous_teacher.id, student.class_id)):
                raise HTTPException(409, '该学生已由另一位教师建立会话，请联系学校确认沟通归属')
            existing.teacher_id = teacher_id
            log(db, user, "thread.reassign", existing.id)
            db.commit()
        return {"id": existing.id, "studentId": existing.student_id, "teacherId": existing.teacher_id}
    row = Thread(id=new_id(), student_id=student.id, teacher_id=teacher_id)
    db.add(row)
    db.commit()
    return {"id": row.id, "studentId": row.student_id, "teacherId": row.teacher_id}


def get_thread(db: Session, user: User, thread_id: str) -> Thread:
    row = db.get(Thread, thread_id)
    if not row or user.role == "teacher" and row.teacher_id != user.id or user.role == "student" and row.student_id != user.student_id or user.role not in ("teacher", "student"):
        raise HTTPException(404, "会话不存在或无权访问")
    get_student(db, user, row.student_id)
    if user.role == "student":
        student = db.get(Student, row.student_id)
        teacher = db.get(User, row.teacher_id)
        if not teacher or not teacher.active or teacher.role != 'teacher' or teacher.school_id != student.school_id or not db.get(TeacherClass, (teacher.id, student.class_id)):
            raise HTTPException(409, "班级教师已变化，请重新建立会话")
    return row


@app.get(f"{PREFIX}/threads/{{thread_id}}/messages")
def thread_messages(thread_id: str, page_no: int = Query(1, alias="page", ge=1), size: int = Query(50, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_thread(db, user, thread_id)
    return page(db, select(Message).where(Message.thread_id == thread_id).order_by(Message.created_at, Message.id), page_no, size, lambda row: message_row(db, row))


@app.post(f"{PREFIX}/threads/{{thread_id}}/messages", status_code=201)
def send_message(thread_id: str, body: MessageInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    thread = get_thread(db, user, thread_id)
    text = body.text.strip()
    if not text:
        raise HTTPException(422, "消息不能为空")
    recipient = thread.teacher_id if user.role == "student" else db.scalar(select(User.id).where(User.student_id == thread.student_id, User.role == "student", User.active.is_(True)))
    if not recipient:
        raise HTTPException(422, "接收账号不存在")
    row = Message(id=new_id(), thread_id=thread.id, sender_id=user.id, recipient_id=recipient, body=text)
    db.add(row)
    log(db, user, "message.send", row.id)
    db.commit()
    return message_row(db, row)


@app.post(f"{PREFIX}/threads/{{thread_id}}/read")
def mark_read(thread_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_thread(db, user, thread_id)
    rows = db.scalars(select(Message).where(Message.thread_id == thread_id, Message.recipient_id == user.id, Message.read_at.is_(None))).all()
    for row in rows:
        row.read_at = utcnow()
    db.commit()
    return {"updated": len(rows)}


@app.get(f"{PREFIX}/snapshot")
def snapshot(stage: str = "", grade: str = "", class_: str = Query("", alias="class"), search: str = "", wave: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = students_query(db, user)
    if stage or grade or class_:
        statement = statement.join(ClassRoom, Student.class_id == ClassRoom.id)
        if stage:
            statement = statement.where(ClassRoom.stage == stage)
        if grade:
            statement = statement.where(ClassRoom.grade == grade)
        if class_:
            statement = statement.where(ClassRoom.name == class_)
    if search:
        statement = statement.where(Student.name.contains(search))
    students = db.scalars(statement.limit(2001)).all()
    if len(students) > 2000:
        raise HTTPException(413, "筛选结果过大，请缩小范围")
    pupils = [student_row(db, row) for row in students]
    if wave:
        pupils = [row for row in pupils if row["wave"] == wave]
    ids = {row["id"] for row in pupils}
    class_set = {row["classId"] for row in pupils}
    school_set = {row["schoolId"] for row in pupils}
    classes = [class_row(db, row) for row in db.scalars(classes_query(db, user)).all() if row.id in class_set]
    tasks = [task_row(db, row) for row in db.scalars(task_query(db, user)).all() if row.school_id in school_set and (row.class_id is None or row.class_id in class_set)]
    task_ids = {row["id"] for row in tasks}
    submissions = [submission_row(db, row) for row in db.scalars(submission_query(db, user)).all() if row.task_id in task_ids and row.class_id in class_set and (not row.student_id or row.student_id in ids)]
    cases = [case_row(db, row) for row in db.scalars(case_query(db, user)).all() if row.student_id in ids] if user.role != "student" else []
    messages = [message_row(db, row) for row in db.scalars(message_query(user).order_by(Message.created_at)).all() if db.get(Thread, row.thread_id).student_id in ids]
    return {"pupils": pupils, "classes": classes, "assignments": tasks, "submissions": submissions, "cases": cases, "messages": messages, "growth": [], "appointments": [], "teachers": [], "reports": [], "schoolInfo": [school_row(row) for row in db.scalars(schools_query(user)).all() if row.id in school_set], "metrics": metrics(user.role, pupils, classes, submissions, cases, messages), "today": date.today().isoformat()}


@app.get(f"{PREFIX}/summary")
def summary(schoolId: str = "", classId: str = "", stage: str = "", grade: str = "", q: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = students_query(db, user)
    if schoolId:
        statement = statement.where(Student.school_id == schoolId)
    if classId:
        statement = statement.where(Student.class_id == classId)
    if stage or grade:
        statement = statement.join(ClassRoom, Student.class_id == ClassRoom.id)
        if stage:
            statement = statement.where(ClassRoom.stage == stage)
        if grade:
            statement = statement.where(ClassRoom.grade == grade)
    if q:
        statement = statement.where(Student.name.contains(q))
    rows = db.scalars(statement).all()
    student_ids = {row.id for row in rows}
    class_set = {row.class_id for row in rows}
    grouped_scores, group_names = {}, {}
    for student_id in student_ids:
        history = assessment_history(db, student_id)
        if history and history[-1]['score'] is not None:
            point = history[-1]
            group = point.get('indicatorVersionId') or 'fixed'
            grouped_scores.setdefault(group, []).append(point['score'])
            group_names[group] = point.get('indicatorVersionName') or '原固定成绩'
    score_groups = [{'assessmentMode': 'fixed' if key == 'fixed' else 'indicators', 'indicatorVersionId': None if key == 'fixed' else key, 'name': group_names[key], 'count': len(values), 'averageScore': round(sum(values) / len(values), 2)} for key, values in grouped_scores.items()]
    scores = next(iter(grouped_scores.values())) if len(grouped_scores) == 1 else []
    case_count = db.scalar(select(func.count()).select_from(InterventionCase).where(InterventionCase.student_id.in_(student_ids), InterventionCase.status != "已结案")) or 0
    submissions = db.scalars(submission_query(db, user).where(Submission.class_id.in_(class_set))).all()
    approved = sum(row.status == "已通过" for row in submissions)
    return {"students": len(rows), "classes": len(class_set), "schools": len({row.school_id for row in rows}), "riskStudents": sum(row.risk == "重点关注" for row in rows), "openCases": case_count if user.role != "student" else 0, "scoreGroups": score_groups, "averageScore": round(sum(scores) / len(scores), 1) if scores else None, "approvalRate": round(approved / len(submissions) * 100, 1) if submissions else 0, "unreadMessages": db.scalar(select(func.count()).select_from(Message).where(Message.recipient_id == user.id, Message.read_at.is_(None))) or 0, "today": date.today().isoformat()}
