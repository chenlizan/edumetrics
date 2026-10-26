from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import ClassRoom, School, Student, TeacherClass, User


def class_ids(db: Session, user: User) -> list[str]:
    return db.scalars(select(TeacherClass.class_id).where(TeacherClass.user_id == user.id)).all()


def schools_query(user: User):
    q = select(School).where(School.region_id == user.region_id)
    if user.role != "bureau":
        q = q.where(School.id == user.school_id)
    return q


def classes_query(db: Session, user: User):
    q = select(ClassRoom).join(School).where(School.region_id == user.region_id)
    if user.role != "bureau":
        q = q.where(ClassRoom.school_id == user.school_id)
    if user.role == "teacher":
        q = q.where(ClassRoom.id.in_(class_ids(db, user)))
    if user.role == "student":
        q = q.join(Student, Student.class_id == ClassRoom.id).where(Student.id == user.student_id)
    return q


def students_query(db: Session, user: User):
    q = select(Student).join(School).where(School.region_id == user.region_id)
    if user.role != "bureau":
        q = q.where(Student.school_id == user.school_id)
    if user.role == "teacher":
        q = q.where(Student.class_id.in_(classes_query(db, user).with_only_columns(ClassRoom.id)))
    if user.role == "student":
        q = q.where(Student.id == user.student_id)
    return q


def get_student(db: Session, user: User, student_id: str) -> Student:
    row = db.scalar(students_query(db, user).where(Student.id == student_id))
    if not row:
        raise HTTPException(404, "学生不存在或无权访问")
    return row


def get_class(db: Session, user: User, class_id: str) -> ClassRoom:
    row = db.scalar(classes_query(db, user).where(ClassRoom.id == class_id))
    if not row:
        raise HTTPException(404, "班级不存在或无权访问")
    return row
