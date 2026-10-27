from datetime import date, datetime, timezone
from sqlalchemy import Boolean, CheckConstraint, Date, DateTime, ForeignKey, Integer, JSON, String, Text, UniqueConstraint, Index, LargeBinary
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class ClassManagement(Base):
    __tablename__ = 'class_management'
    class_id: Mapped[str] = mapped_column(ForeignKey('classes.id'), primary_key=True)
    school_id: Mapped[str] = mapped_column(ForeignKey('schools.id'))
    profile: Mapped[dict] = mapped_column(JSON, default=dict)
    groups: Mapped[list] = mapped_column(JSON, default=list)
    seats: Mapped[dict] = mapped_column(JSON, default=dict)
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ClassManagementEvent(Base):
    __tablename__ = 'class_management_events'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    class_id: Mapped[str] = mapped_column(ForeignKey('classes.id'))
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    request_id: Mapped[str] = mapped_column(String(36))
    request_hash: Mapped[str] = mapped_column(String(64))
    action: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str] = mapped_column(String(300))
    version: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('class_id', 'version', name='uq_class_management_version'), UniqueConstraint('class_id', 'request_id', name='uq_class_management_request'))


class ClassDailyBatch(Base):
    """One optimistic, idempotent save for a class date's attendance and lesson notes."""
    __tablename__ = 'class_daily_batches'
    class_id: Mapped[str] = mapped_column(ForeignKey('classes.id'), primary_key=True)
    record_date: Mapped[date] = mapped_column(Date, primary_key=True)
    school_id: Mapped[str] = mapped_column(ForeignKey('schools.id'))
    request_id: Mapped[str] = mapped_column(String(36))
    request_hash: Mapped[str] = mapped_column(String(64))
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    roster_token: Mapped[str] = mapped_column(String(64))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('class_id', 'request_id', name='uq_class_daily_request'), Index('ix_class_daily_batches_date', 'class_id', 'record_date'))


class ClassDailyRecord(Base):
    """Current per-student daily attendance and classroom performance record."""
    __tablename__ = 'class_daily_records'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    class_id: Mapped[str] = mapped_column(ForeignKey('classes.id'), index=True)
    school_id: Mapped[str] = mapped_column(ForeignKey('schools.id'), index=True)
    student_id: Mapped[str] = mapped_column(ForeignKey('students.id'), index=True)
    record_date: Mapped[date] = mapped_column(Date)
    attendance: Mapped[str] = mapped_column(String(20), default='未记录')
    performance: Mapped[int | None] = mapped_column(Integer, nullable=True)
    note: Mapped[str] = mapped_column(String(300), default='')
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('class_id', 'student_id', 'record_date', name='uq_class_daily_student_date'), Index('ix_class_daily_records_lookup', 'class_id', 'record_date'))


class StudentRecord(Base):
    __tablename__ = "student_records"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"))
    school_id: Mapped[str] = mapped_column(ForeignKey("schools.id"))
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id"))
    author_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    request_id: Mapped[str] = mapped_column(String(36))
    request_hash: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(20))
    occurred_on: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date | None] = mapped_column(Date)
    body: Mapped[str] = mapped_column(Text)
    result: Mapped[str] = mapped_column(Text, default="")
    state: Mapped[str] = mapped_column(String(20), default="active")
    progress: Mapped[str] = mapped_column(String(20), default="open")
    withdrawal_reason: Mapped[str] = mapped_column(String(500), default="")
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint("author_id", "request_id", name="uq_record_request"), Index("ix_record_student_school_date", "student_id", "school_id", "occurred_on", "created_at", "id"))


class StudentRecordEvent(Base):
    __tablename__ = "student_record_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    record_id: Mapped[str] = mapped_column(ForeignKey("student_records.id"))
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str] = mapped_column(String(500), default="")
    version: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint("record_id", "version", name="uq_record_event_version"),)


class Region(Base):
    __tablename__ = "regions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    governance_revision: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    indicator_revision: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


SCHOOL_TYPES = ("公办", "民办", "其他")


class School(Base):
    __tablename__ = "schools"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id"), index=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    stage: Mapped[str] = mapped_column(String(30), default="")
    school_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    __table_args__ = (
        CheckConstraint("school_type IS NULL OR school_type IN ('公办', '民办', '其他')", name="ck_schools_type"),
        Index("ix_schools_region_type", "region_id", "school_type"),
    )


class ClassRoom(Base):
    __tablename__ = "classes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    school_id: Mapped[str] = mapped_column(ForeignKey("schools.id"), index=True)
    code: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(100))
    grade: Mapped[str] = mapped_column(String(30), default="")
    stage: Mapped[str] = mapped_column(String(30), default="")
    __table_args__ = (UniqueConstraint("school_id", "code"),)


class Student(Base):
    __tablename__ = "students"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    school_id: Mapped[str] = mapped_column(ForeignKey("schools.id"), index=True)
    class_id: Mapped[str] = mapped_column(ForeignKey("classes.id"), index=True)
    student_no: Mapped[str] = mapped_column(String(50))
    name: Mapped[str] = mapped_column(String(100))
    gender: Mapped[str | None] = mapped_column(String(10))
    phone: Mapped[str | None] = mapped_column(String(40))
    risk: Mapped[str] = mapped_column(String(30), default="正常")
    __table_args__ = (UniqueConstraint("school_id", "student_no"),)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    account: Mapped[str] = mapped_column(String(80), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    name: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(String(20), index=True)
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id"))
    school_id: Mapped[str | None] = mapped_column(ForeignKey("schools.id"))
    student_id: Mapped[str | None] = mapped_column(ForeignKey("students.id"))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    __table_args__ = (UniqueConstraint("student_id", name="uq_users_student_id"),)


class TeacherClass(Base):
    __tablename__ = "teacher_classes"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    class_id: Mapped[str] = mapped_column(ForeignKey("classes.id"), primary_key=True)


class IndicatorConfig(Base):
    """Typed catalogue entities share lifecycle, regional uniqueness and payload storage."""
    __tablename__ = "indicator_configs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id"), index=True)
    entity: Mapped[str] = mapped_column(String(20))
    code: Mapped[str] = mapped_column(String(50))
    name: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(20), default="试运行")
    version: Mapped[int] = mapped_column(Integer, default=1)
    payload: Mapped[dict] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint("region_id", "entity", "code"),)


class IndicatorVersion(Base):
    __tablename__ = "indicator_versions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id"), index=True)
    code: Mapped[str] = mapped_column(String(50))
    name: Mapped[str] = mapped_column(String(120))
    revision: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint("region_id", "code"), UniqueConstraint("region_id", "name"))


class DynamicAssessment(Base):
    __tablename__ = "dynamic_assessments"
    wave_id: Mapped[str] = mapped_column(ForeignKey("waves.id"), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"), primary_key=True)
    indicator_version_id: Mapped[str] = mapped_column(ForeignKey("indicator_versions.id"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    raw: Mapped[dict] = mapped_column(JSON)
    calculated: Mapped[dict] = mapped_column(JSON)
    valid: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Wave(Base):
    __tablename__ = "waves"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id"), index=True)
    code: Mapped[str] = mapped_column(String(50))
    name: Mapped[str] = mapped_column(String(120))
    starts_at: Mapped[datetime] = mapped_column(DateTime)
    status: Mapped[str] = mapped_column(String(20), default="已发布")
    ends_at: Mapped[date | None] = mapped_column(Date)
    kind: Mapped[str] = mapped_column(String(20), default="常规监测")
    stages: Mapped[list] = mapped_column(JSON, default=list)
    note: Mapped[str] = mapped_column(Text, default="")
    owner_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    assessment_mode: Mapped[str] = mapped_column(String(20), default="fixed", server_default="fixed")
    indicator_version_id: Mapped[str | None] = mapped_column(ForeignKey("indicator_versions.id"))
    legacy: Mapped[bool] = mapped_column(Boolean, default=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime)
    close_reason: Mapped[str] = mapped_column(Text, default="")
    __table_args__ = (UniqueConstraint("region_id", "code"),)


class WaveSchool(Base):
    __tablename__ = "wave_schools"
    wave_id: Mapped[str] = mapped_column(ForeignKey("waves.id"), primary_key=True)
    school_id: Mapped[str] = mapped_column(ForeignKey("schools.id"), primary_key=True)


class WaveStudent(Base):
    __tablename__ = "wave_students"
    wave_id: Mapped[str] = mapped_column(ForeignKey("waves.id"), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"), primary_key=True)
    school_id: Mapped[str] = mapped_column(ForeignKey("schools.id"), index=True)
    stage: Mapped[str] = mapped_column(String(30))


class WaveEvent(Base):
    __tablename__ = "wave_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    wave_id: Mapped[str] = mapped_column(ForeignKey("waves.id"), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    version: Mapped[int] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(40))
    changes: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Assessment(Base):
    __tablename__ = "assessments"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"), index=True)
    wave_id: Mapped[str] = mapped_column(ForeignKey("waves.id"), index=True)
    score: Mapped[float | None]
    dimensions: Mapped[list] = mapped_column(JSON)
    subjects: Mapped[list] = mapped_column(JSON)
    __table_args__ = (UniqueConstraint("student_id", "wave_id"),)


class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey("regions.id"))
    school_id: Mapped[str] = mapped_column(ForeignKey("schools.id"), index=True)
    class_id: Mapped[str | None] = mapped_column(ForeignKey("classes.id"))
    wave_id: Mapped[str | None] = mapped_column(ForeignKey("waves.id"))
    collection_id: Mapped[str | None] = mapped_column(ForeignKey('collection_tasks.id'), index=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime)
    summary_note: Mapped[str] = mapped_column(Text, default='')
    kind: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(180))
    note: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(30), default="已发布")
    due_date: Mapped[str] = mapped_column(String(10))
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Submission(Base):
    __tablename__ = "submissions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id"), index=True)
    class_id: Mapped[str] = mapped_column(ForeignKey("classes.id"), index=True)
    student_id: Mapped[str | None] = mapped_column(ForeignKey("students.id"), index=True)
    snapshot: Mapped[dict | None] = mapped_column(JSON)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime)
    target_key: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(30), default="待提交")
    note: Mapped[str] = mapped_column(Text, default="")
    review_note: Mapped[str] = mapped_column(Text, default="")
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint("task_id", "target_key"),)


class TaskReviewEvent(Base):
    """Immutable snapshots of individual growth reviews; batches remain separate."""
    __tablename__ = 'task_review_events'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey('tasks.id', ondelete='CASCADE'))
    submission_id: Mapped[str] = mapped_column(ForeignKey('submissions.id', ondelete='CASCADE'))
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    action: Mapped[str] = mapped_column(String(30))
    version: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('submission_id', 'version', name='uq_task_review_event_version'),
                      Index('ix_task_review_events_task_time', 'task_id', 'created_at', 'id'))


class TaskReviewBatch(Base):
    __tablename__ = 'task_review_batches'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey('tasks.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    request_id: Mapped[str] = mapped_column(String(36))
    payload: Mapped[dict] = mapped_column(JSON)
    result: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('task_id', 'request_id', name='uq_task_review_request'),)


class TaskEditEvent(Base):
    __tablename__ = 'task_edit_events'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey('tasks.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    request_id: Mapped[str] = mapped_column(String(36))
    reason: Mapped[str] = mapped_column(Text)
    before: Mapped[dict] = mapped_column(JSON)
    after: Mapped[dict] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('task_id', 'request_id', name='uq_task_edit_request'), UniqueConstraint('task_id', 'version', name='uq_task_edit_version'))


class TaskAttachment(Base):
    """Teacher supplied task material, private to users who can access the task."""
    __tablename__ = "task_attachments"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id"), index=True)
    uploader_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    request_id: Mapped[str] = mapped_column(String(36))
    filename: Mapped[str] = mapped_column(String(160))
    media_type: Mapped[str] = mapped_column(String(100))
    size: Mapped[int] = mapped_column(Integer)
    digest: Mapped[str] = mapped_column(String(64))
    content: Mapped[bytes] = mapped_column(LargeBinary().with_variant(MEDIUMBLOB(), "mysql"))
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint("task_id", "request_id", name="uq_task_attachment_request"),)


class InterventionCase(Base):
    __tablename__ = "intervention_cases"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"), index=True)
    status: Mapped[str] = mapped_column(String(30), default="未制定")
    risk: Mapped[str] = mapped_column(String(30), default="中风险")
    kind: Mapped[str] = mapped_column(String(50), default="学业预警")
    owner: Mapped[str] = mapped_column(String(100), default="")
    due_date: Mapped[str] = mapped_column(String(10), default="")
    plan: Mapped[str] = mapped_column(Text, default="")
    note: Mapped[str] = mapped_column(Text, default="")
    version: Mapped[int] = mapped_column(Integer, default=1)
    __table_args__ = (UniqueConstraint("student_id", name="uq_cases_student_id"),)


class CaseEvent(Base):
    __tablename__ = "case_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    case_id: Mapped[str] = mapped_column(ForeignKey("intervention_cases.id"), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(30))
    note: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Thread(Base):
    __tablename__ = "threads"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"), unique=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("users.id"))


class Message(Base):
    __tablename__ = "messages"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    thread_id: Mapped[str] = mapped_column(ForeignKey("threads.id"), index=True)
    sender_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    recipient_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    body: Mapped[str] = mapped_column(Text)
    read_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ImportBatch(Base):
    __tablename__ = "import_batches"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(20))
    rows: Mapped[list] = mapped_column(JSON)
    context: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="预览")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(80))
    target_id: Mapped[str] = mapped_column(String(36), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SessionToken(Base):
    __tablename__ = "sessions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    csrf_token: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime)


class Captcha(Base):
    __tablename__ = "captchas"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    consumed: Mapped[bool] = mapped_column(Boolean, default=False)


class LoginAttempt(Base):
    __tablename__ = "login_attempts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    account: Mapped[str] = mapped_column(String(80), index=True)
    ip: Mapped[str] = mapped_column(String(64), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


Index("ix_assessment_student_wave", Assessment.student_id, Assessment.wave_id)


class CollectionTask(Base):
    __tablename__ = 'collection_tasks'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    wave_id: Mapped[str | None] = mapped_column(ForeignKey('waves.id'))
    name: Mapped[str] = mapped_column(String(180))
    note: Mapped[str] = mapped_column(Text)
    starts_at: Mapped[date] = mapped_column(Date)
    ends_at: Mapped[date] = mapped_column(Date)
    config: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(20), default='草稿')
    version: Mapped[int] = mapped_column(Integer, default=1)
    legacy: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime)
    close_reason: Mapped[str] = mapped_column(Text, default='')


class CollectionStudent(Base):
    __tablename__ = 'collection_students'
    collection_id: Mapped[str] = mapped_column(ForeignKey('collection_tasks.id'), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey('students.id'), primary_key=True)
    school_id: Mapped[str] = mapped_column(ForeignKey('schools.id'), index=True)
    class_id: Mapped[str] = mapped_column(ForeignKey('classes.id'), index=True)
    stage: Mapped[str] = mapped_column(String(30))


class CollectionEvent(Base):
    __tablename__ = 'collection_events'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    collection_id: Mapped[str] = mapped_column(ForeignKey('collection_tasks.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    school_id: Mapped[str | None] = mapped_column(ForeignKey('schools.id'))
    class_id: Mapped[str | None] = mapped_column(ForeignKey('classes.id'))
    action: Mapped[str] = mapped_column(String(50))
    changes: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AnalysisReport(Base):
    __tablename__ = 'analysis_reports'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    scope_key: Mapped[str] = mapped_column(String(64), index=True)
    title: Mapped[str] = mapped_column(String(240))
    snapshot: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class InterventionGroup(Base):
    __tablename__ = 'intervention_groups'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    kind: Mapped[str] = mapped_column(String(10))
    target_id: Mapped[str] = mapped_column(String(36))
    status: Mapped[str] = mapped_column(String(30), default='未制定')
    owner: Mapped[str] = mapped_column(String(100), default='')
    due_date: Mapped[str] = mapped_column(String(10), default='')
    plan: Mapped[str] = mapped_column(Text, default='')
    version: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (UniqueConstraint('kind', 'target_id', name='uq_intervention_group_target'),)


class InterventionGroupEvent(Base):
    __tablename__ = 'intervention_group_events'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    group_id: Mapped[str] = mapped_column(ForeignKey('intervention_groups.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    action: Mapped[str] = mapped_column(String(30))
    note: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class InterventionEvaluation(Base):
    __tablename__ = 'intervention_evaluations'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    kind: Mapped[str] = mapped_column(String(10))
    target_id: Mapped[str] = mapped_column(String(36))
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    version: Mapped[int] = mapped_column(Integer)
    outcome: Mapped[str] = mapped_column(String(30))
    note: Mapped[str] = mapped_column(Text)
    snapshot: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (Index('ix_intervention_evaluation_target', 'kind', 'target_id', 'created_at'),)


class GovernanceRule(Base):
    __tablename__ = 'governance_rules'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    name: Mapped[str] = mapped_column(String(120))
    field_key: Mapped[str] = mapped_column(String(80))
    check_type: Mapped[str] = mapped_column(String(20))
    severity: Mapped[str] = mapped_column(String(10))
    config: Mapped[dict] = mapped_column(JSON)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class GovernanceRun(Base):
    __tablename__ = 'governance_runs'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    domain: Mapped[str] = mapped_column(String(20))
    wave_id: Mapped[str] = mapped_column(String(36), default='')
    revision: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class GovernanceIssue(Base):
    __tablename__ = 'governance_issues'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    rule_id: Mapped[str] = mapped_column(String(100))
    entity: Mapped[str] = mapped_column(String(20))
    entity_id: Mapped[str] = mapped_column(String(80))
    domain: Mapped[str] = mapped_column(String(20))
    wave_id: Mapped[str] = mapped_column(String(36), default='')
    field_key: Mapped[str] = mapped_column(String(80))
    issue_type: Mapped[str] = mapped_column(String(20))
    severity: Mapped[str] = mapped_column(String(10))
    label: Mapped[str] = mapped_column(String(240))
    description: Mapped[str] = mapped_column(String(300))
    observed: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(20), default='待处理')
    version: Mapped[int] = mapped_column(Integer, default=1)
    first_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('region_id', 'fingerprint', name='uq_governance_issue'),)


class GovernanceEvent(Base):
    __tablename__ = 'governance_events'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    revision: Mapped[int] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(40))
    target_id: Mapped[str] = mapped_column(String(36), default='')
    note: Mapped[str] = mapped_column(Text)
    changes: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class GovernanceRepair(Base):
    __tablename__ = 'governance_repairs'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    region_id: Mapped[str] = mapped_column(ForeignKey('regions.id'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    revision: Mapped[int] = mapped_column(Integer)
    changes: Mapped[list] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(20), default='预览')
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PersonalGrowthEntry(Base):
    __tablename__ = 'personal_growth_entries'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    student_id: Mapped[str] = mapped_column(ForeignKey('students.id'))
    initial_hash: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(100))
    occurred_on: Mapped[str] = mapped_column(String(10))
    category: Mapped[str] = mapped_column(String(20))
    body: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    attachment_count: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (Index('ix_personal_growth_owner_date', 'owner_id', 'student_id', 'occurred_on'),)


class PersonalGrowthAttachment(Base):
    __tablename__ = 'personal_growth_attachments'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    entry_id: Mapped[str] = mapped_column(ForeignKey('personal_growth_entries.id'), index=True)
    filename: Mapped[str] = mapped_column(String(160))
    media_type: Mapped[str] = mapped_column(String(40))
    size: Mapped[int] = mapped_column(Integer)
    digest: Mapped[str] = mapped_column(String(64))
    content: Mapped[bytes] = mapped_column(LargeBinary().with_variant(MEDIUMBLOB(), 'mysql'), deferred=True)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SubmissionAttachment(Base):
    __tablename__ = 'submission_attachments'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    submission_id: Mapped[str] = mapped_column(ForeignKey('submissions.id', ondelete='CASCADE'), index=True)
    uploader_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    request_id: Mapped[str] = mapped_column(String(36))
    filename: Mapped[str] = mapped_column(String(160))
    media_type: Mapped[str] = mapped_column(String(100))
    size: Mapped[int] = mapped_column(Integer)
    digest: Mapped[str] = mapped_column(String(64))
    content: Mapped[bytes] = mapped_column(LargeBinary().with_variant(MEDIUMBLOB(), 'mysql'), deferred=True)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    retained: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('submission_id', 'request_id', name='uq_submission_attachment_request'),)


class CasePlanEditEvent(Base):
    __tablename__ = 'case_plan_edit_events'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    case_id: Mapped[str] = mapped_column(ForeignKey('intervention_cases.id', ondelete='CASCADE'), index=True)
    actor_id: Mapped[str] = mapped_column(ForeignKey('users.id'))
    actor_name: Mapped[str] = mapped_column(String(100))
    request_id: Mapped[str] = mapped_column(String(36))
    reason: Mapped[str] = mapped_column(Text)
    before: Mapped[dict] = mapped_column(JSON)
    after: Mapped[dict] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint('case_id','request_id',name='uq_case_plan_edit_request'), UniqueConstraint('case_id','version',name='uq_case_plan_edit_version'))
