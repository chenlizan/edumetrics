"""Current teacher authorization shared by all teacher workspaces."""
from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from .db import get_db
from .models import ClassRoom, School, User, Wave
from .scopes import classes_query
from .security import current_user
from .waves import wave_scope


def teacher_user(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.role != 'teacher':
        raise HTTPException(403, '仅教师可访问')
    if not db.scalar(select(School.id).where(School.id == user.school_id, School.region_id == user.region_id)):
        raise HTTPException(403, '账号未关联有效学校')
    return user


def school_or_teacher(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.role not in ('school', 'teacher'):
        raise HTTPException(403, '仅学校管理员或教师可访问')
    if not db.scalar(select(School.id).where(School.id == user.school_id, School.region_id == user.region_id)):
        raise HTTPException(403, '账号未关联有效学校')
    return user


def permitted_classes(db, user):
    return list(db.scalars(classes_query(db, user).order_by(ClassRoom.stage, ClassRoom.grade, ClassRoom.name, ClassRoom.id)))


def available_waves(db, user, classes):
    return list(db.scalars(wave_scope(user).order_by(Wave.starts_at.desc(), Wave.id.desc()))) if classes else []
