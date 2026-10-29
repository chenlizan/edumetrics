"""Read-only audit of the installed fictional dataset; run in the API container."""
import json
from datetime import datetime, timezone
from sqlalchemy import select, func
from app.db import Base, SessionLocal
from app import models as m
from app.curate_demo import read_rows, plan_cleanup
from app.bureau_dashboard import aggregate, Filters
from app.school_analysis import aggregate as school_aggregate, Filters as SchoolFilters

checks=[]
def check(name, condition, details=None):
    checks.append(dict(name=name,passed=bool(condition),details=details))

with SessionLocal() as db:
    counts={t.name:db.scalar(select(func.count()).select_from(t)) for t in Base.metadata.sorted_tables}
    for name,expected in dict(schools=2,classes=4,students=96,users=6,waves=3,assessments=188,analysis_reports=3,indicator_configs=42).items():
        check('count:'+name,counts[name]==expected,counts[name])
    foreign_keys=0;broken=[]
    for t in Base.metadata.sorted_tables:
        for fk in t.foreign_keys:
            foreign_keys+=1;col=t.c[fk.parent.name]
            invalid=db.scalar(select(func.count()).select_from(t).where(col.is_not(None),~col.in_(select(fk.column))))
            if invalid:broken.append(dict(table=t.name,column=col.name,count=invalid))
    check('all_foreign_keys',not broken,dict(checked=foreign_keys,broken=broken))
    students=list(db.scalars(select(m.Student)))
    check('student_class_school_scope',all(db.get(m.ClassRoom,s.class_id).school_id==s.school_id for s in students))
    check('teacher_class_school_scope',all(db.get(m.User,t.user_id).school_id==db.get(m.ClassRoom,t.class_id).school_id for t in db.scalars(select(m.TeacherClass))))
    scores=list(db.scalars(select(m.Assessment)))
    check('score_range_and_mean',all(len(s.dimensions)==6 and len(s.subjects)==6 and all(0<=v<=100 for v in [s.score,*s.dimensions,*s.subjects]) and abs(s.score-round(sum(s.dimensions)/6,1))<1e-6 for s in scores))
    check('score_variation',len({s.score for s in scores})>50,dict(distinct=len({s.score for s in scores}),minimum=min(s.score for s in scores),maximum=max(s.score for s in scores)))
    current=[s for s in scores if s.wave_id=='demo-2026-october']
    check('four_missing_observations',len(current)==92 and all(sum(db.get(m.Student,s.student_id).class_id==c.id for s in current)==23 for c in db.scalars(select(m.ClassRoom))))
    for s in db.scalars(select(m.Submission)):
        t=db.get(m.Task,s.task_id)
        check('submission:'+s.id,(not s.submitted_at or s.submitted_at>=t.created_at) and (not s.reviewed_at or s.submitted_at and s.submitted_at<=s.reviewed_at) and (s.status not in ('已通过','已退回') or bool(s.review_note and s.reviewed_at)))
    daily=list(db.scalars(select(m.ClassDailyRecord)))
    check('daily_absence_has_no_rating',len(daily)==768 and all(r.performance is None for r in daily if r.attendance=='请假'))
    check('message_read_after_sent',all(not r.read_at or r.read_at>=r.created_at for r in db.scalars(select(m.Message))))
    reports=list(db.scalars(select(m.AnalysisReport)))
    check('reports_match_current_scope',all(r.snapshot['summary']['students']==(96 if r.actor_id=='u-bureau' else 48) and r.snapshot['summary']['count']==(92 if r.actor_id=='u-bureau' else 46) for r in reports))
    bureau=aggregate(db,db.get(m.User,'u-bureau'),Filters())
    school=school_aggregate(db,db.get(m.User,'u-school'),SchoolFilters())
    check('bureau_aggregate_matches_raw',(bureau['summary']['students'],bureau['summary']['completed'])==(96,92))
    check('school_class_totals_match_raw',sum(c['students'] for c in school['classes'])==48 and sum(c['count'] for c in school['classes'])==46)
    remaining={t:len(v) for t,v in plan_cleanup(read_rows(db)).items() if v}
    check('known_fixture_roots_removed',not remaining,remaining)
    out=dict(at=datetime.now(timezone.utc).isoformat(),label='虚构演示样本；只读检查实际运行数据库',counts=counts,checks=checks,passed=all(c['passed'] for c in checks))
    print(json.dumps(out,ensure_ascii=False,indent=2,default=str))
    if not out['passed']:raise SystemExit(1)
