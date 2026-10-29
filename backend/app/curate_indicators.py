"""Explicit, transactional maintenance of the local trial catalogue; no auto seed."""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from sqlalchemy import select

from .db import SessionLocal
from .indicator_catalogue import catalogue
from .indicators import ConfigInput, lock_catalogue, revision_check, save_config
from .models import AuditLog, DynamicAssessment, IndicatorConfig, IndicatorVersion, User, utcnow
from .security import new_id


def history_digest(db, region_id):
    versions = db.scalars(select(IndicatorVersion).where(IndicatorVersion.region_id == region_id).order_by(IndicatorVersion.id)).all()
    ids = [v.id for v in versions]
    results = db.scalars(select(DynamicAssessment).where(DynamicAssessment.indicator_version_id.in_(ids)).order_by(DynamicAssessment.wave_id, DynamicAssessment.student_id)).all()
    data = [[{c.name: getattr(r, c.name) for c in r.__table__.columns} for r in rs] for rs in (versions, results)]
    return dict(versions=len(versions), results=len(results), sha256=hashlib.sha256(json.dumps(data, default=str, ensure_ascii=False, sort_keys=True).encode()).hexdigest())


def fixtures(rows):
    # Only the known browser acceptance namespace; never arbitrary E2E/user names.
    return [r for r in rows if re.fullmatch(r'E2EI\d+[A-Z]+', r.code) and r.name.startswith('E2EI') and not r.payload.get('_archived')]


def install(db, user, region, rows, archive, *, seed=True):
    archived_ids = {r.id for r in archive}
    for row in rows:
        if row.id not in archived_ids and not row.payload.get('_archived'):
            if any(row.payload.get(key) in archived_ids for key in ('themeId', 'dimensionId', 'toolId')):
                raise ValueError(f'{row.code} still references a fixture; review before archiving')
    existing = {(r.entity, r.code): r for r in rows}
    refs = {r.code: r.id for r in rows if not r.payload.get('_archived')}
    created = []
    for definition in catalogue() if seed else []:
        fields = dict(definition)
        entity = fields.pop('entity')
        for kind in ('theme', 'dimension', 'tool'):
            if code := fields.pop(kind+'Code', None):
                if code not in refs:
                    raise ValueError(f'Missing active catalogue reference: {code}')
                fields[kind+'Id'] = refs[code]
        if (entity, fields['code']) in existing:
            if existing[(entity, fields['code'])].payload.get('_archived'):
                raise ValueError('Reserved catalogue code is archived; review before reuse')
            continue  # Preserve subsequent user edits; this is not a reset command.
        fields['ownerId'] = user.id
        config = ConfigInput.model_validate(fields)
        row = save_config(db, user, region, entity, config)
        db.flush()
        refs[row.code] = row.id
        created.append(row)
    for row in archive:
        row.payload = {**row.payload, '_archived': True, '_archivedAt': utcnow().isoformat(), '_previousStatus': row.status}
        row.status = '停用'
        row.version += 1
        row.updated_at = utcnow()
        region.indicator_revision += 1
        db.add(AuditLog(id=new_id(), actor_id=user.id, action='indicator.'+row.entity+'.archive', target_id=row.id))
    db.flush()
    return dict(created=dict(Counter(r.entity for r in created)), archived=len(archive), revision=region.indicator_revision)


def archive_test_run(db, account, tag):
    """Retire exactly one acceptance run without touching its historical results."""
    if not re.fullmatch(r'E2EI\d+', tag):
        raise ValueError('Expected the exact E2EI timestamp of one test run')
    user = db.scalar(select(User).where(User.account == account, User.role == 'bureau'))
    if user is None:
        raise ValueError('Bureau test account not found')
    region = lock_catalogue(db, user)
    rows = db.scalars(select(IndicatorConfig).where(IndicatorConfig.region_id == user.region_id)).all()
    selected = [r for r in fixtures(rows) if re.fullmatch(re.escape(tag)+r'[A-Z]+', r.code)]
    return install(db, user, region, rows, selected, seed=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--region', required=True)
    parser.add_argument('--actor', required=True, help='Existing bureau account, not a display name')
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--expected-revision', type=int)
    parser.add_argument('--backup', type=Path)
    args = parser.parse_args()
    with SessionLocal.begin() as db:
        user = db.scalar(select(User).where(User.account == args.actor, User.region_id == args.region, User.role == 'bureau'))
        if not user:
            raise SystemExit('Expected a bureau account in the requested region')
        region = lock_catalogue(db, user)
        rows = db.scalars(select(IndicatorConfig).where(IndicatorConfig.region_id == args.region)).all()
        archive = fixtures(rows)
        before = history_digest(db, args.region)
        if not args.apply:
            print(json.dumps(dict(region=args.region, revision=region.indicator_revision,
                current=dict(Counter(r.entity for r in rows if not r.payload.get('_archived'))),
                archive=len(archive), proposed=dict(Counter(r['entity'] for r in catalogue())), history=before), ensure_ascii=False))
            return
        if args.backup is None or args.expected_revision is None:
            raise SystemExit('--apply requires --backup and --expected-revision')
        revision_check(region.indicator_revision, args.expected_revision)
        backup = dict(region=args.region, revision=region.indicator_revision, history=before,
            configs=[{c.name: getattr(r, c.name) for c in r.__table__.columns} for r in rows])
        # Exclusive creation prevents overwriting the only copy of an earlier backup.
        with args.backup.open('x', encoding='utf-8') as out:
            json.dump(backup, out, ensure_ascii=False, indent=2, default=str)
        result = install(db, user, region, rows, archive)
        after = history_digest(db, args.region)
        if before != after:
            raise RuntimeError('History changed; rolling back catalogue maintenance')
        print(json.dumps({**result, 'historyUnchanged': True, 'history': after, 'backup': str(args.backup)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
