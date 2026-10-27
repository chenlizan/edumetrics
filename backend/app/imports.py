import csv
import io
import json
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from openpyxl import load_workbook
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, Assessment, ClassRoom, ImportBatch, SCHOOL_TYPES, School, Student, User, Wave
from .security import current_user, require_role, new_id
from .waves import guard_write
from .indicator_imports import CONFIG_HEADERS


router = APIRouter(prefix="/api/v1/imports", tags=["imports"])
HEADERS = {
    "indicators": CONFIG_HEADERS,
    "dynamic-assessments": [],
    "schools": ["school_code", "name", "stage", "school_type"],
    "classes": ["school_code", "class_code", "name", "grade", "stage"],
    "students": ["school_code", "class_code", "student_no", "name", "gender", "phone", "risk"],
    "assessments": ["school_code", "student_no", "wave_code", "score"] + [f"dimension_{i}" for i in range(1, 7)] + [f"subject_{i}" for i in range(1, 7)],
}
REQUIRED = {"schools": ["school_code", "name"], "classes": ["school_code", "class_code", "name"], "students": ["school_code", "class_code", "student_no", "name"], "assessments": ["school_code", "student_no", "wave_code"]}


class CommitInput(BaseModel):
    batchId: str


def parse_file(content: bytes, filename: str) -> list[dict]:
    if filename.lower().endswith(".csv"):
        try:
            reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig")))
            if reader.fieldnames and len(set(reader.fieldnames)) != len(reader.fieldnames):
                raise HTTPException(422, "表头不能重复")
            if not reader.fieldnames:
                raise ValueError("文件没有表头")
            return [dict(row) for row in reader]
        except UnicodeDecodeError as exc:
            raise HTTPException(422, "CSV 文件必须使用 UTF-8 编码") from exc
    if filename.lower().endswith(".xlsx"):
        try:
            book = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            sheet = book.active
            values = sheet.values
            headers = [str(value or "").strip() for value in next(values)]
            if len(set(headers)) != len(headers): raise HTTPException(422, "表头不能重复")
            rows = [dict(zip(headers, ["" if value is None else str(value) for value in row])) for row in values]
            book.close()
            return rows
        except HTTPException: raise
        except Exception as exc:
            raise HTTPException(422, "Excel 文件无法读取") from exc
    raise HTTPException(422, "只支持 CSV 或 XLSX")


def validate(db: Session, user: User, kind: str, rows: list[dict]) -> list[dict]:
    errors = []
    if not rows:
        return [{"row": 1, "column": "file", "message": "没有数据行"}]
    if len(rows) > 10000:
        return [{"row": 1, "column": "file", "message": "单次最多导入 10000 行"}]
    missing = set(REQUIRED[kind]) - set(rows[0])
    if missing:
        return [{"row": 1, "column": key, "message": "缺少必填列"} for key in sorted(missing)]
    if kind == "schools":
        unknown = set().union(*(row.keys() for row in rows)) - set(HEADERS[kind])
        if unknown:
            return [{"row": 1, "column": str(key) if key is not None else "file",
                     "message": "不支持的列，请使用最新学校模板" if key is not None else "数据行超出表头列数"}
                    for key in sorted(unknown, key=str)]
    seen = set()
    for number, row in enumerate(rows, 2):
        for field in REQUIRED[kind]:
            if not str(row.get(field) or "").strip():
                errors.append({"row": number, "column": field, "message": "不能为空"})
        code = str(row.get("school_code") or "").strip()
        school = db.scalar(select(School).where(School.code == code, School.region_id == user.region_id))
        if kind == "schools":
            school_type = str(row.get("school_type") or "").strip()
            if school_type and school_type not in (*SCHOOL_TYPES, "未录入"):
                errors.append({"row": number, "column": "school_type", "message": "须为公办、民办、其他或未录入；留空保留原类型"})
            if not school and db.scalar(select(School.id).where(School.code == code)):
                errors.append({"row": number, "column": "school_code", "message": "学校编码不可用，请核对"})
        if kind != "schools" and not school:
            errors.append({"row": number, "column": "school_code", "message": "学校不存在，请先导入学校"})
        if kind == "classes":
            key = (code, row.get("class_code"))
        elif kind == "students":
            key = (code, row.get("student_no"))
            if school and not db.scalar(select(ClassRoom.id).where(ClassRoom.school_id == school.id, ClassRoom.code == row.get("class_code"))):
                errors.append({"row": number, "column": "class_code", "message": "班级不存在，请先导入班级"})
        elif kind == "assessments":
            key = (code, row.get("student_no"), row.get("wave_code"))
            if school and not db.scalar(select(Student.id).where(Student.school_id == school.id, Student.student_no == row.get("student_no"))):
                errors.append({"row": number, "column": "student_no", "message": "学生不存在，请先导入学生"})
            wave = db.scalar(select(Wave).where(Wave.region_id == user.region_id, Wave.code == row.get("wave_code")))
            if not wave:
                errors.append({"row": number, "column": "wave_code", "message": "波次不存在"})
            elif wave.assessment_mode != "fixed":
                errors.append({"row": number, "column": "wave_code", "message": "动态波次必须使用动态指标测评模板"})
            elif school:
                pupil = db.scalar(select(Student).where(Student.school_id == school.id, Student.student_no == row.get("student_no")))
                try:
                    guard_write(db, user, wave.id, school_id=school.id, student_id=pupil.id if pupil else None)
                except HTTPException as exc:
                    errors.append({"row": number, "column": "wave_code", "message": exc.detail})
            for field in ["score"] + [f"dimension_{i}" for i in range(1, 7)] + [f"subject_{i}" for i in range(1, 7)]:
                value = str(row.get(field) or "").strip()
                if value:
                    try:
                        score = float(value)
                        if not 0 <= score <= 100:
                            raise ValueError()
                    except ValueError:
                        errors.append({"row": number, "column": field, "message": "须为 0 到 100 的数值或留空"})
        else:
            key = code
        if key in seen:
            errors.append({"row": number, "column": "file", "message": "文件内稳定标识重复"})
        seen.add(key)
    return errors


@router.get("/template/{kind}")
def template(kind: str, waveId: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau")
    if kind not in HEADERS:
        raise HTTPException(404, "未知导入类型")
    from fastapi.responses import Response
    output = io.StringIO()
    headers = HEADERS[kind]
    if kind == 'dynamic-assessments':
        from .waves import get_wave
        from .indicator_results import dynamic_headers
        headers = dynamic_headers(db, get_wave(db, user, waveId))
    csv.writer(output).writerow(headers)
    return Response("\ufeff" + output.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{kind}-template.csv"'})


@router.post("/preview")
async def preview(kind: str = Query(...), waveId: str = "", file: UploadFile = File(...), user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau")
    if kind not in HEADERS:
        raise HTTPException(404, "未知导入类型")
    content = await file.read(10 * 1024 * 1024 + 1)
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(413, "文件最大 10 MB")
    rows = parse_file(content, file.filename or "")
    context, calculations = {}, []
    if kind == 'dynamic-assessments':
        from .waves import get_wave
        from .indicator_results import validate_rows
        wave = get_wave(db, user, waveId)
        errors, prepared = validate_rows(db, user, wave, rows)
        context = {'waveId': wave.id, 'waveVersion': wave.version, 'indicatorVersionId': wave.indicator_version_id, 'results': {i['studentId']: i['expectedVersion'] for i in prepared}}
        calculations = [{'studentId': i['studentId'], 'name': i['name'], 'stage': i['stage'], **i['result']} for i in prepared[:5]]
    elif kind == 'indicators':
        from .indicator_imports import prepare_configs
        from .indicators import lock_catalogue
        region = lock_catalogue(db, user)
        errors, _ = prepare_configs(db, user, rows)
        context = {'revision': region.indicator_revision}
    else: errors = validate(db, user, kind, rows)
    if kind == 'assessments' and waveId:
        from .waves import get_wave
        wave = get_wave(db, user, waveId)
        if wave.assessment_mode != 'fixed': raise HTTPException(422, '动态波次必须使用动态指标测评模板')
        context['waveId'] = wave.id
        for number, row in enumerate(rows, 2):
            if str(row.get('wave_code') or '').strip() != wave.code:
                errors.append({'row': number, 'column': 'wave_code', 'message': '文件波次必须与所选波次一致'})
    context['validationErrors'] = errors
    context['waveIds'] = [waveId] if waveId else list(db.scalars(select(Wave.id).where(Wave.region_id == user.region_id, Wave.code.in_({str(r.get('wave_code') or '').strip() for r in rows}))).all()) if kind == 'assessments' else []
    batch = ImportBatch(id=str(uuid4()), actor_id=user.id, kind=kind, rows=rows, context=context, status="无效" if errors else "预览")
    db.add(batch)
    db.commit()
    return {"batchId": batch.id, "kind": kind, "count": len(rows), "errors": errors[:100], "errorCount": len(errors), "errorsTruncated": len(errors) > 100, "preview": rows[:5], "calculations": calculations}


def optional_score(value: str | None) -> float | None:
    return None if value is None or str(value).strip() == "" else float(value)


@router.post("/commit")
def commit(body: CommitInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_role(user, "bureau")
    batch = db.scalar(select(ImportBatch).where(ImportBatch.id == body.batchId, ImportBatch.actor_id == user.id).with_for_update())
    if not batch:
        raise HTTPException(404, "导入批次不存在")
    if batch.status == "已提交":
        return {"batchId": batch.id, "count": len(batch.rows), "status": batch.status}
    if batch.status != "预览":
        raise HTTPException(409, "该批次不能提交")
    if batch.kind in ('indicators', 'dynamic-assessments'):
        if batch.kind == 'indicators':
            from .indicators import lock_catalogue, revision_check, commit as commit_catalogue
            from .indicator_imports import prepare_configs, store_configs
            region = lock_catalogue(db, user)
            revision_check(region.indicator_revision, batch.context['revision'])
            errors, prepared = prepare_configs(db, user, batch.rows)
            if errors: raise HTTPException(409, {'message': '配置已变化，请重新预览', 'errors': errors})
            store_configs(db, user, region, prepared)
        else:
            from .waves import get_wave, version_check
            from .indicator_results import validate_rows, store_rows
            wave = get_wave(db, user, batch.context['waveId'], True)
            version_check(wave, batch.context['waveVersion'])
            if wave.indicator_version_id != batch.context['indicatorVersionId']: raise HTTPException(409, '波次版本已变化，请重新预览')
            errors, prepared = validate_rows(db, user, wave, batch.rows, batch.context['results'])
            if errors: raise HTTPException(409, {'message': '数据已变化，请重新预览', 'errors': errors})
            store_rows(db, wave, prepared)
        batch.status = '已提交'
        db.add(AuditLog(id=new_id(), actor_id=user.id, action='import.' + batch.kind, target_id=batch.id))
        from .indicators import commit as commit_catalogue
        commit_catalogue(db)
        return {'batchId': batch.id, 'count': len(batch.rows), 'status': batch.status}
    if batch.kind == "assessments":
        codes = sorted({str(r.get('wave_code') or '') for r in batch.rows})
        db.scalars(select(Wave).where(Wave.region_id == user.region_id, Wave.code.in_(codes)).order_by(Wave.id).with_for_update().execution_options(populate_existing=True)).all()
    errors = validate(db, user, batch.kind, batch.rows)
    if errors:
        raise HTTPException(409, {"message": "数据已变化，请重新预览", "errors": errors})
    try:
        for row in batch.rows:
            school_code = str(row["school_code"]).strip()
            school = db.scalar(select(School).where(School.code == school_code, School.region_id == user.region_id))
            if batch.kind == "schools":
                school = school or School(id=str(uuid4()), region_id=user.region_id, code=school_code, name="")
                school.name = str(row["name"]).strip()
                school.stage = str(row.get("stage") or "").strip()
                school_type = str(row.get("school_type") or "").strip()
                if school_type:
                    school.school_type = None if school_type == "未录入" else school_type
                db.add(school)
            elif batch.kind == "classes":
                code = str(row["class_code"]).strip()
                cls = db.scalar(select(ClassRoom).where(ClassRoom.school_id == school.id, ClassRoom.code == code)) or ClassRoom(id=str(uuid4()), school_id=school.id, code=code, name="")
                cls.name = str(row["name"]).strip()
                cls.grade = str(row.get("grade") or "").strip()
                cls.stage = str(row.get("stage") or "").strip()
                db.add(cls)
            elif batch.kind == "students":
                cls = db.scalar(select(ClassRoom).where(ClassRoom.school_id == school.id, ClassRoom.code == row["class_code"]))
                no = str(row["student_no"]).strip()
                student = db.scalar(select(Student).where(Student.school_id == school.id, Student.student_no == no)) or Student(id=str(uuid4()), school_id=school.id, class_id=cls.id, student_no=no, name="")
                student.class_id, student.name = cls.id, str(row["name"]).strip()
                student.gender, student.phone = str(row.get("gender") or "").strip(), str(row.get("phone") or "").strip()
                student.risk = str(row.get("risk") or "正常").strip()
                db.add(student)
            else:
                student = db.scalar(select(Student).where(Student.school_id == school.id, Student.student_no == row["student_no"]))
                wave = db.scalar(select(Wave).where(Wave.region_id == user.region_id, Wave.code == row["wave_code"]))
                point = db.scalar(select(Assessment).where(Assessment.student_id == student.id, Assessment.wave_id == wave.id)) or Assessment(id=str(uuid4()), student_id=student.id, wave_id=wave.id, dimensions=[], subjects=[])
                point.score = optional_score(row.get("score"))
                point.dimensions = [optional_score(row.get(f"dimension_{i}")) for i in range(1, 7)]
                point.subjects = [optional_score(row.get(f"subject_{i}")) for i in range(1, 7)]
                db.add(point)
        batch.status = "已提交"
        db.add(AuditLog(id=str(uuid4()), actor_id=user.id, action="import." + batch.kind, target_id=batch.id))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if batch.kind == "schools":
            raise HTTPException(409, "学校数据已变化或编码不可用，请重新预览后导入") from exc
        raise
    except Exception:
        db.rollback()
        raise
    return {"batchId": batch.id, "count": len(batch.rows), "status": batch.status}


@router.get('/batches')
def batch_history(waveId: str = '', page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    from .models import User as Actor
    require_role(user, 'bureau')
    statement = select(ImportBatch).join(Actor, Actor.id == ImportBatch.actor_id).where(Actor.region_id == user.region_id, ImportBatch.kind.in_(['assessments', 'dynamic-assessments'])).order_by(ImportBatch.created_at.desc(), ImportBatch.id)
    rows = db.scalars(statement).all()
    if waveId:
        wave=db.get(Wave,waveId)
        if not wave or wave.region_id!=user.region_id: raise HTTPException(404,'波次不存在或无权访问')
        rows = [b for b in rows if waveId == (b.context or {}).get('waveId') or waveId in (b.context or {}).get('waveIds', []) or (b.kind=='assessments' and 'waveIds' not in (b.context or {}) and any(str(r.get('wave_code') or '').strip()==wave.code for r in b.rows))]
    def render(b):
        context = b.context or {}; errors = context.get('validationErrors')
        return {'id': b.id, 'actor': db.get(Actor,b.actor_id).name, 'kind': b.kind, 'status': b.status, 'rowCount': len(b.rows), 'errorCount': len(errors) if errors is not None else None, 'traceable': errors is not None, 'createdAt': b.created_at}
    return {'items':[render(b) for b in rows[(page-1)*size:page*size]], 'total':len(rows), 'page':page, 'size':size, 'summary':{'batchCount':len(rows),'committedBatches':sum(b.status=='已提交' for b in rows),'errorCount':sum(len((b.context or {}).get('validationErrors',[])) for b in rows),'untraceableBatches':sum('validationErrors' not in (b.context or {}) for b in rows)}}


@router.get('/batches/{ident}/issues')
def batch_issues(ident: str, page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    from .models import User as Actor
    require_role(user, 'bureau')
    batch=db.scalar(select(ImportBatch).join(Actor,Actor.id==ImportBatch.actor_id).where(ImportBatch.id==ident,Actor.region_id==user.region_id,ImportBatch.kind.in_(['assessments','dynamic-assessments'])))
    if not batch: raise HTTPException(404,'批次不存在或无权访问')
    errors=(batch.context or {}).get('validationErrors')
    if errors is None: return {'items':[],'total':0,'page':page,'size':size,'traceable':False}
    return {'items':errors[(page-1)*size:page*size],'total':len(errors),'page':page,'size':size,'traceable':True}
