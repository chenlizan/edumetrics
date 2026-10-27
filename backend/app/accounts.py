"""Fixed-role account management with server-side scope and optimistic versions."""
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from .db import get_db
from .models import AuditLog, ClassRoom, Region, SCHOOL_TYPES, School, SessionToken, Student, TeacherClass, User
from .scopes import get_class, get_student, schools_query
from .security import current_user, hasher, identity, new_id, require_role

router = APIRouter(prefix="/api/v1", tags=["settings"])
Role = Literal["bureau", "school", "teacher", "student"]

class NamedInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)
    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value):
        return value.strip() if isinstance(value, str) else value

class CreateAccount(NamedInput):
    account: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=10)
    role: Role
    schoolId: str | None = None
    classIds: list[str] = Field(default_factory=list)
    studentId: str | None = None
    @field_validator("account", mode="before")
    @classmethod
    def strip_account(cls, value):
        return value.strip() if isinstance(value, str) else value

class EditAccount(NamedInput):
    classIds: list[str] | None = None
    expectedVersion: int = Field(ge=1)

class AccountStatus(BaseModel):
    model_config = ConfigDict(extra="forbid")
    active: bool
    expectedVersion: int = Field(ge=1)

class PasswordReset(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=10)


def users_query(actor):
    require_role(actor, "bureau", "school")
    statement = select(User).where(User.region_id == actor.region_id)
    if actor.role == "school":
        statement = statement.where(User.school_id == actor.school_id, User.role.in_(("teacher", "student")))
    return statement


def account_row(db, row):
    result = identity(db, row)
    classes = db.scalars(select(ClassRoom).where(ClassRoom.id.in_(result["classIds"])).order_by(ClassRoom.name)).all()
    student = db.get(Student, row.student_id) if row.student_id else None
    return {**result, "active": row.active, "version": row.version,
            "classes": [{"id": cls.id, "name": cls.name} for cls in classes],
            "studentName": student.name if student else None, "studentNo": student.student_no if student else None}


def target_account(db, actor, ident):
    target = db.scalar(users_query(actor).where(User.id == ident).with_for_update().execution_options(populate_existing=True))
    if not target:
        raise HTTPException(404, "账号不存在或无权访问")
    return target


def audit(db, actor, action, ident):
    db.add(AuditLog(id=new_id(), actor_id=actor.id, action=action, target_id=ident))


def commit(db):
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "账号已存在或该学生已绑定账号") from exc


def validate_classes(db, actor, school_id, ids):
    if not ids or len(ids) != len(set(ids)):
        raise HTTPException(422, "请选择至少一个班级，且不能重复")
    for ident in ids:
        if get_class(db, actor, ident).school_id != school_id:
            raise HTTPException(422, "班级与学校不匹配")


def version_update(db, target, version, values):
    result = db.execute(update(User).where(User.id == target.id, User.version == version)
                        .values(**values, version=version + 1).execution_options(synchronize_session=False))
    if result.rowcount != 1:
        db.rollback()
        raise HTTPException(409, "账号已被修改，请刷新后重试")
    db.refresh(target)


@router.get("/users")
def list_users(page_no: int = Query(1, alias="page", ge=1), size: int = Query(20, ge=1, le=200),
               q: str = "", role: Role | None = None, schoolId: str = "", active: bool | None = None,
               actor: User = Depends(current_user), db: Session = Depends(get_db)):
    statement = users_query(actor)
    if q.strip():
        statement = statement.where(or_(User.name.contains(q.strip(), autoescape=True), User.account.contains(q.strip(), autoescape=True)))
    if role:
        statement = statement.where(User.role == role)
    if schoolId:
        statement = statement.where(User.school_id == schoolId)
    if active is not None:
        statement = statement.where(User.active.is_(active))
    total = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = db.scalars(statement.order_by(User.account, User.id).offset((page_no - 1) * size).limit(size)).all()
    return {"items": [account_row(db, row) for row in rows], "total": total, "page": page_no, "size": size}


@router.post("/users", status_code=201)
def create_account(body: CreateAccount, actor: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(actor, "bureau", "school")
    if actor.role == "school" and (body.role not in ("teacher", "student") or body.schoolId != actor.school_id):
        raise HTTPException(403, "不能创建此范围的账号")
    if body.role == "bureau":
        if body.schoolId or body.studentId or body.classIds:
            raise HTTPException(422, "教育局账号不能绑定学校、班级或学生")
    else:
        if not body.schoolId:
            raise HTTPException(422, "学校不能为空")
        if not db.scalar(schools_query(actor).where(School.id == body.schoolId)):
            raise HTTPException(403, "学校不存在或不在权限范围内")
    if body.role == "teacher":
        if body.studentId:
            raise HTTPException(422, "教师账号不能绑定学生")
        validate_classes(db, actor, body.schoolId, body.classIds)
    elif body.classIds:
        raise HTTPException(422, "只有教师账号可以绑定负责班级")
    if body.role == "student":
        student = get_student(db, actor, body.studentId or "")
        if student.school_id != body.schoolId:
            raise HTTPException(422, "学生与学校不匹配")
        if db.scalar(select(User.id).where(User.student_id == student.id)):
            raise HTTPException(409, "该学生已绑定账号")
    elif body.studentId:
        raise HTTPException(422, "只有学生账号可以绑定学生档案")
    if db.scalar(select(User.id).where(User.account == body.account)):
        raise HTTPException(409, "账号已存在")
    row = User(id=new_id(), account=body.account, name=body.name, password_hash=hasher.hash(body.password),
               role=body.role, region_id=actor.region_id, school_id=body.schoolId, student_id=body.studentId)
    try:
        db.add(row)
        db.flush()
        for ident in body.classIds:
            db.add(TeacherClass(user_id=row.id, class_id=ident))
        audit(db, actor, "user.create", row.id)
        commit(db)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "账号已存在或该学生已绑定账号") from exc
    return account_row(db, row)


@router.patch("/users/{user_id}")
def edit_account(user_id: str, body: EditAccount, actor: User = Depends(current_user), db: Session = Depends(get_db)):
    target = target_account(db, actor, user_id)
    if body.classIds is not None:
        if target.role != "teacher":
            raise HTTPException(422, "只有教师账号可以修改负责班级")
        validate_classes(db, actor, target.school_id, body.classIds)
    version_update(db, target, body.expectedVersion, {"name": body.name})
    if body.classIds is not None:
        db.execute(delete(TeacherClass).where(TeacherClass.user_id == target.id))
        for ident in body.classIds:
            db.add(TeacherClass(user_id=target.id, class_id=ident))
    audit(db, actor, "user.update", target.id)
    commit(db)
    return account_row(db, target)


@router.post("/users/{user_id}/status")
def change_status(user_id: str, body: AccountStatus, actor: User = Depends(current_user), db: Session = Depends(get_db)):
    users_query(actor)
    # Serialize status changes per region to prevent concurrent last-admin deactivation.
    db.scalar(select(Region).where(Region.id == actor.region_id).with_for_update())
    target = target_account(db, actor, user_id)
    if not body.active:
        if target.id == actor.id:
            raise HTTPException(422, "不能停用当前登录账号")
        if target.role == "bureau" and target.active:
            enabled = db.scalars(select(User.id).where(User.region_id == actor.region_id, User.role == "bureau", User.active.is_(True)).with_for_update()).all()
            if len(enabled) <= 1:
                raise HTTPException(422, "不能停用本区域最后一个启用的教育局管理员")
    version_update(db, target, body.expectedVersion, {"active": body.active})
    if not body.active:
        db.execute(delete(SessionToken).where(SessionToken.user_id == target.id))
    audit(db, actor, "user.enable" if body.active else "user.disable", target.id)
    commit(db)
    return account_row(db, target)


@router.post("/users/{user_id}/reset-password")
def reset_password(user_id: str, body: PasswordReset, actor: User = Depends(current_user), db: Session = Depends(get_db)):
    target = target_account(db, actor, user_id)
    target.password_hash = hasher.hash(body.password)
    target.version += 1
    db.execute(delete(SessionToken).where(SessionToken.user_id == target.id))
    audit(db, actor, "user.reset_password", target.id)
    commit(db)
    return {"ok": True}


@router.get("/settings/summary")
def settings_summary(actor: User = Depends(current_user), db: Session = Depends(get_db)):
    scoped = users_query(actor).subquery()
    counts = db.execute(select(scoped.c.role, scoped.c.active, func.count()).group_by(scoped.c.role, scoped.c.active)).all()
    roles = {key: {"total": 0, "active": 0, "inactive": 0} for key in ("bureau", "school", "teacher", "student")}
    for role, active, count in counts:
        roles[role]["total"] += count
        roles[role]["active" if active else "inactive"] += count
    return {"total": sum(r["total"] for r in roles.values()), "active": sum(r["active"] for r in roles.values()),
            "inactive": sum(r["inactive"] for r in roles.values()), "roles": roles,
            "schools": db.scalar(select(func.count()).select_from(schools_query(actor).subquery())) or 0}


@router.get("/settings/school-catalog")
def school_catalog(actor: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(actor, "bureau", "school")
    scoped = schools_query(actor).subquery()
    student_counts = (select(Student.school_id, func.count().label("students"))
                      .where(Student.school_id.in_(select(scoped.c.id)))
                      .group_by(Student.school_id).subquery())
    stage = func.trim(scoped.c.stage)
    rows = db.execute(select(stage, scoped.c.school_type, func.count(), func.coalesce(func.sum(student_counts.c.students), 0))
                      .select_from(scoped.outerjoin(student_counts, scoped.c.id == student_counts.c.school_id))
                      .group_by(stage, scoped.c.school_type).order_by(stage)).all()
    by_stage, by_type = {}, {}
    for name, school_type, count, students in rows:
        for groups, key in ((by_stage, name or ""), (by_type, school_type or "")):
            group = groups.setdefault(key, {"name": key, "schools": 0, "students": 0})
            group["schools"] += count
            group["students"] += int(students)
    stages = list(by_stage.values())
    types = [by_type[key] for key in (*SCHOOL_TYPES, "") if key in by_type]
    total = sum(row["schools"] for row in stages)
    students = sum(row["students"] for row in stages)
    region = db.get(Region, actor.region_id)
    return {"totalSchools": total,
            "regions": [{"id": region.id, "name": region.name, "schools": total, "students": students}] if region else [],
            "stages": stages, "schoolTypes": {"available": True, "options": SCHOOL_TYPES,
                "unclassified": by_type.get("", {}).get("schools", 0), "items": types}}


@router.get("/audit-logs")
def audit_logs(page_no: int = Query(1, alias="page", ge=1), size: int = Query(20, ge=1, le=200), q: str = "",
               actor: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(actor, "bureau", "school")
    statement = select(AuditLog, User.name).join(User, AuditLog.actor_id == User.id).where(User.region_id == actor.region_id)
    if actor.role == "school":
        statement = statement.where(User.school_id == actor.school_id)
    if q.strip():
        statement = statement.where(or_(User.name.contains(q.strip(), autoescape=True), User.account.contains(q.strip(), autoescape=True), AuditLog.action.contains(q.strip(), autoescape=True)))
    total = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = db.execute(statement.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).offset((page_no - 1) * size).limit(size)).all()
    return {"items": [{"id": row.id, "actorName": name, "action": row.action, "targetId": row.target_id,
                       "createdAt": row.created_at.isoformat() + "Z"} for row, name in rows],
            "total": total, "page": page_no, "size": size}
