"""Explicit local demo maintenance: inspectable fixture plan and coherent sample data."""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from sqlalchemy import delete, select, tuple_

from .db import Base, SessionLocal, settings
from . import models as m


def row_key(table, row):
    return tuple(row[c.name] for c in table.primary_key)


def read_rows(db):
    return {t.name: [dict(r) for r in db.execute(select(t)).mappings()] for t in Base.metadata.sorted_tables}


def fixture_reason(table, row):
    # Match the namespaces used by the project's existing acceptance scripts.
    for field in ('code', 'account', 'student_no'):
        if re.match(r'^(?:E2E[CIT-]?\d|e2e_|analysisqa_)', str(row.get(field, '')), re.I):
            return '验收编码／账号'
    if table == 'regions' and row.get('name') == '学校分析验收区':
        return '学校分析专项残留区域'
    if re.match(r'^(?:E2E\w*\d|(?:成长|采集)验收 [0-9a-f]{8}$|验收学生[0-9a-f]{8}$)', row.get('name', ''), re.I):
        return '验收名称'
    if table == 'messages' and re.fullmatch(r'(?:教师回复|学生消息) [0-9a-f]{8}', row['body']):
        return '师生消息验收文本'
    if table == 'import_batches' and row['actor_id']=='u-bureau' and row['kind']=='students':
        known = [
            [{'name':'李梓涵','class_code':'G10-3','student_no':'20240118','school_code':'DEMO-S1'}],
            [{'name':'无效记录','class_code':'G10-3','student_no':'9999','school_code':'UNKNOWN'}],
        ]
        if row['rows'] in known:
            return '旧冒烟脚本固定导入样例'
    if table in ('tasks','collection_tasks') and (row['id'],row['name']) in (
        ('report-1','学生发展监测数据填报'),('growth-1','阅读成长记录')):
        return '旧版演示任务，保留原文归档后整理'
    if table in ('analysis_reports', 'import_batches'):
        content = json.dumps(row.get('snapshot', row.get('rows', [])), ensure_ascii=False)
        if re.search(r'E2E[CIT-]?\d|验收学生|分页学校|采集验收|成长验收', content, re.I):
            return '快照／导入含验收数据'
    # Retire the original seed's 2024 monitoring example; preserve it in the archive.
    if table == 'waves' and row.get('id') in ('2024-spring', '2024-autumn') and row.get('code') in ('2024-SP', '2024-AU'):
        return '旧版2024演示波次'
    return None


def plan_cleanup(data):
    tables = Base.metadata.sorted_tables
    marked = {t.name: {} for t in tables}
    for t in tables:
        for row in data[t.name]:
            if reason := fixture_reason(t.name, row):
                marked[t.name][row_key(t, row)] = reason
    changed = True
    while changed:
        changed = False
        targets = {}
        for t in tables:
            doomed = [r for r in data[t.name] if row_key(t,r) in marked[t.name]]
            for col in t.columns:
                if col.primary_key:
                    targets[(t.name,col.name)] = {r[col.name] for r in doomed}
        ids = {v for (tn,cn), values in targets.items() if cn == 'id' for v in values}
        for t in tables:
            for row in data[t.name]:
                key = row_key(t,row)
                if key in marked[t.name]:
                    continue
                reason = None
                for fk in sorted(t.foreign_keys,key=lambda f:(f.parent.name,f.target_fullname)):
                    if row[fk.parent.name] in targets.get((fk.column.table.name,fk.column.name), set()):
                        reason = f'关联归档记录：{fk.column.table.name}'
                        break
                if t.name == 'audit_logs' and row['target_id'] in ids:
                    reason = '测试对象操作日志'
                if t.name == 'analysis_reports' and row.get('snapshot', {}).get('wave', {}).get('id') in targets.get(('waves','id'), set()):
                    reason = '归档波次的旧报告快照'
                if t.name == 'import_batches' and row.get('context', {}).get('waveId') in targets.get(('waves','id'), set()):
                    reason = '归档波次的导入预览'
                if reason:
                    marked[t.name][key] = reason
                    changed = True
    return marked


def plan_manifest(data, marked):
    rows = {t: [{'key':list(key),'reason':reason} for key,reason in sorted(items.items())] for t,items in marked.items() if items}
    selected = {t.name: sorted([r for r in data[t.name] if row_key(t,r) in marked[t.name]],key=lambda r:row_key(t,r)) for t in Base.metadata.sorted_tables if marked[t.name]}
    digest = hashlib.sha256(json.dumps(selected,sort_keys=True,ensure_ascii=False,default=str).encode()).hexdigest()
    return dict(fingerprint=digest,before={t:len(v) for t,v in data.items()},
                archive={t:len(v) for t,v in rows.items()},rows=rows)


def delete_planned(db, marked):
    for table in reversed(Base.metadata.sorted_tables):
        keys = list(marked[table.name])
        cols = list(table.primary_key)
        for start in range(0,len(keys),500):
            batch = keys[start:start+500]
            expr = cols[0].in_([k[0] for k in batch]) if len(cols)==1 else tuple_(*cols).in_(batch)
            db.execute(delete(table).where(expr))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply',action='store_true')
    parser.add_argument('--expected-plan')
    parser.add_argument('--archive',type=Path)
    parser.add_argument('--manifest',type=Path,required=True)
    args=parser.parse_args()
    if args.apply and not settings.demo_seed:
        raise SystemExit('This maintenance command requires explicit DEMO_SEED=true')
    with SessionLocal.begin() as db:
        region=db.scalar(select(m.Region).where(m.Region.id=='westlake').with_for_update())
        if not region or not all(db.get(m.User,uid) for uid in ('u-bureau','u-school','u-teacher','u-student')):
            raise SystemExit('Expected the original local demo identity; refusing an unknown database')
        if args.apply and db.get(m.AuditLog,'demo-curation-20261029'):
            raise SystemExit('Scenario already installed; refusing to overwrite subsequent user edits')
        data=read_rows(db); marked=plan_cleanup(data); manifest=plan_manifest(data,marked)
        if args.apply:
            if manifest['fingerprint']!=args.expected_plan:
                raise SystemExit('Cleanup plan changed; inspect a fresh preview')
            if args.archive is None:
                raise SystemExit('An exclusive archive file is required')
            archive={t.name:[r for r in data[t.name] if row_key(t,r) in marked[t.name]] for t in Base.metadata.sorted_tables}
            # This export includes fixture accounts; keep it private, alongside the SQL backup.
            with args.archive.open('x',encoding='utf-8') as out:
                json.dump(archive,out,ensure_ascii=False,default=str)
            args.archive.chmod(0o600)
            delete_planned(db,marked)
            from .demo_scenario import seed_scenario
            manifest['scenario']=seed_scenario(db)
            region.indicator_revision+=1
            region.governance_revision+=1
            db.add(m.AuditLog(id='demo-curation-20261029',actor_id='u-bureau',action='demo.catalogue.curate',target_id='westlake'))
            db.flush()
            manifest['after']={t:len(v) for t,v in read_rows(db).items()}
        args.manifest.write_text(json.dumps(manifest,ensure_ascii=False,indent=2,default=str),encoding='utf-8')
        print(json.dumps({k:v for k,v in manifest.items() if k!='rows'},ensure_ascii=False,default=str))


if __name__=='__main__':
    main()
