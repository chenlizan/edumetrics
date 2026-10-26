import csv
import io
import re

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, ClassRoom, Student, User
from .scopes import students_query
from .security import current_user, new_id, require_role
from .views import student_row


router = APIRouter(prefix="/api/v1/exports", tags=["exports"])


def safe_cell(value: object) -> str:
    text = str(value if value is not None else "")
    probe = text.lstrip()
    if text.startswith(("\t", "\r", "\n")) or probe.startswith(("=", "+", "@")) or probe.startswith("-") and not re.fullmatch(r"-[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?", probe):
        text = "'" + text
    return text


@router.get("/students.csv")
def export_students(schoolId: str = "", classId: str = "", stage: str = "", grade: str = "", q: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau", "school", "teacher")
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
    rows = db.scalars(statement.limit(10001)).all()
    if len(rows) > 10000:
        raise HTTPException(413, "导出超过 10000 行，请缩小筛选范围")
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["学号", "姓名", "学校", "班级", "年级", "风险", "综合发展指数", "计分口径", "指标版本"])
    for row in rows:
        item = student_row(db, row)
        import json
        history = json.loads(item.get('assessmentHistory') or '[]')
        point = history[-1] if history else {}
        writer.writerow([safe_cell(item.get(key)) for key in ("sid", "name", "school", "class", "grade", "risk", "score")] + [safe_cell('指标版本' if point.get('assessmentMode') == 'indicators' else '原固定成绩'), safe_cell(point.get('indicatorVersionName', ''))])
    db.add(AuditLog(id=new_id(), actor_id=user.id, action="students.export", target_id=""))
    db.commit()
    return Response("\ufeff" + output.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="students.csv"'})
