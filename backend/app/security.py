import base64
import hashlib
import io
import secrets
from datetime import timedelta
from uuid import uuid4

from argon2 import PasswordHasher
from fastapi import Depends, HTTPException, Request, Response
from PIL import Image, ImageDraw, ImageFont
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import get_db, settings
from .models import Captcha, LoginAttempt, Region, School, SessionToken, Student, TeacherClass, User, utcnow


hasher = PasswordHasher()
COOKIE = "edumetrics_session"


def new_id() -> str:
    return str(uuid4())


def token_hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def identity(db: Session, user: User) -> dict:
    school = db.get(School, user.school_id) if user.school_id else None
    region = db.get(Region, user.region_id)
    student = db.get(Student, user.student_id) if user.student_id else None
    class_ids = db.scalars(select(TeacherClass.class_id).where(TeacherClass.user_id == user.id)).all() if user.role == "teacher" else [student.class_id] if student else []
    return {
        "id": user.id, "account": user.account, "name": user.name, "role": user.role,
        "regionId": user.region_id, "schoolId": user.school_id,
        "classIds": class_ids,
        "studentId": user.student_id, "organization": school.name if school else region.name if region else "", "avatar": "/assets/student-avatar.png" if user.role == "student" else "/assets/teacher-avatar.png" if user.role == "teacher" else "/assets/avatar.png",
    }


def current_session(request: Request, db: Session = Depends(get_db)) -> tuple[User, SessionToken]:
    raw = request.cookies.get(COOKIE)
    token = db.get(SessionToken, token_hash(raw)) if raw else None
    if not token or token.expires_at <= utcnow():
        raise HTTPException(401, "请先登录")
    user = db.get(User, token.user_id)
    if not user or not user.active:
        raise HTTPException(401, "账号不可用")
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        supplied = request.headers.get("X-CSRF-Token", "")
        if not secrets.compare_digest(supplied, token.csrf_token):
            raise HTTPException(403, "请求校验失败")
    return user, token


def current_user(session: tuple[User, SessionToken] = Depends(current_session)) -> User:
    return session[0]


def require_role(user: User, *roles: str) -> None:
    if user.role not in roles:
        raise HTTPException(403, "当前角色无权执行此操作")


def make_captcha(db: Session) -> dict:
    code = "".join(secrets.choice("23456789ABCDEFGHJKMNPQRSTUVWXYZ") for _ in range(5))
    captcha = Captcha(id=new_id(), code_hash=token_hash(code), expires_at=utcnow() + timedelta(minutes=5))
    db.add(captcha)
    db.commit()
    image = Image.new("RGB", (146, 48), "#f4f8fd")
    draw = ImageDraw.Draw(image)
    for i in range(8):
        draw.line((i * 23, 0, i * 23 + 31, 48), fill="#cad7e8", width=1)
    draw.text((15, 9), code, fill="#1c497e", font=ImageFont.load_default(size=27))
    out = io.BytesIO()
    image.save(out, format="PNG")
    return {"challengeId": captcha.id, "image": "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()}


def login(db: Session, request: Request, response: Response, account: str, password: str, challenge_id: str, code: str) -> dict:
    ip = request.client.host if request.client else "unknown"
    since = utcnow() - timedelta(minutes=15)
    attempts = db.scalar(select(func.count()).select_from(LoginAttempt).where(LoginAttempt.account == account, LoginAttempt.ip == ip, LoginAttempt.created_at >= since)) or 0
    if attempts >= 5:
        raise HTTPException(429, "登录失败次数过多，请稍后再试")
    challenge = db.get(Captcha, challenge_id)
    if not challenge or challenge.consumed or challenge.expires_at <= utcnow():
        raise HTTPException(400, "验证码已过期")
    challenge.consumed = True
    if not secrets.compare_digest(challenge.code_hash, token_hash(code.strip().upper())):
        db.add(LoginAttempt(id=new_id(), account=account, ip=ip))
        db.commit()
        raise HTTPException(400, "验证码不正确")
    user = db.scalar(select(User).where(User.account == account, User.active.is_(True)))
    try:
        valid = bool(user) and hasher.verify(user.password_hash, password)
    except Exception:
        valid = False
    if not valid:
        db.add(LoginAttempt(id=new_id(), account=account, ip=ip))
        db.commit()
        raise HTTPException(401, "账号或密码错误")
    db.query(LoginAttempt).filter(LoginAttempt.account == account, LoginAttempt.ip == ip).delete()
    raw = secrets.token_urlsafe(32)
    token = SessionToken(id=token_hash(raw), user_id=user.id, csrf_token=secrets.token_urlsafe(32), expires_at=utcnow() + timedelta(hours=8))
    db.add(token)
    db.commit()
    response.set_cookie(COOKIE, raw, httponly=True, secure=settings.session_secure, samesite="lax", max_age=8 * 3600, path="/api/v1")
    return {"user": identity(db, user), "csrfToken": token.csrf_token}


def logout(db: Session, response: Response, token: SessionToken) -> None:
    db.delete(token)
    db.commit()
    response.delete_cookie(COOKIE, path="/api/v1")
