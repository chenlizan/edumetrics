"""Read-only, scoped history of completed review batches, including legacy batches."""
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session
from .db import get_db
from .models import Student, Submission, TaskReviewBatch, User
from .security import current_user, require_role
from .task_attachments import visible_task

router = APIRouter(prefix='/api/v1/tasks', tags=['task-review-history'])


def visible_submissions(db, user, task_id):
    from .main import submission_query
    require_role(user, 'teacher', 'school', 'bureau')
    visible_task(db, user, task_id)
    return set(db.scalars(submission_query(db, user).where(Submission.task_id == task_id).with_only_columns(Submission.id)))


def target_ids(targets):
    return {r['id'] for r in targets or [] if isinstance(r, dict) and isinstance(r.get('id'), str)}


def can_read(targets, permitted):
    ids = target_ids(targets)
    return bool(ids) and ids.issubset(permitted)


@router.get('/{task_id}/reviews/batches')
def batches(task_id: str, page: int = Query(1, ge=1), action: Literal['', '审核通过', '退回修改'] = '', user: User = Depends(current_user), db: Session = Depends(get_db)):
    permitted = visible_submissions(db, user, task_id)
    # Only project target IDs for permission filtering; never load every batch's text snapshots.
    query = select(TaskReviewBatch.id, TaskReviewBatch.payload['targets']).where(TaskReviewBatch.task_id == task_id)
    if action:
        query = query.where(TaskReviewBatch.payload['action'].as_string() == action)
    candidates = db.execute(query.order_by(TaskReviewBatch.created_at.desc(), TaskReviewBatch.id.desc())).all()
    visible = [(ident, len(target_ids(targets))) for ident, targets in candidates if can_read(targets, permitted)]
    counts = dict(visible[(page - 1) * 5:page * 5])
    rows = db.execute(select(TaskReviewBatch.id, TaskReviewBatch.created_at, TaskReviewBatch.payload['action'].as_string(),
                             TaskReviewBatch.result['actorName'].as_string(), User.name)
                      .join(User, User.id == TaskReviewBatch.actor_id).where(TaskReviewBatch.id.in_(counts))
                      .order_by(TaskReviewBatch.created_at.desc(), TaskReviewBatch.id.desc())).all() if counts else []
    return {'page': page, 'size': 5, 'total': len(visible), 'items': [
        {'id': ident, 'createdAt': at.isoformat() + 'Z', 'action': act, 'count': counts[ident],
         'actor': actor_snapshot if actor_snapshot is not None else current_name,
         'actorSource': 'snapshot' if actor_snapshot is not None else 'current'}
        for ident, at, act, actor_snapshot, current_name in rows]}


@router.get('/{task_id}/reviews/batches/{batch_id}')
def detail(task_id: str, batch_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    permitted = visible_submissions(db, user, task_id)
    batch = db.scalar(select(TaskReviewBatch).where(TaskReviewBatch.id == batch_id, TaskReviewBatch.task_id == task_id))
    if not batch or not can_read(batch.payload.get('targets'), permitted):
        raise HTTPException(404, '批次不存在或当前无权查看完整名单')
    ids = target_ids(batch.payload['targets'])
    # Current names are a labelled fallback for old rows, never a source for historical submission text.
    current = {row.id: (name, number) for row, name, number in db.execute(
        select(Submission, Student.name, Student.student_no).outerjoin(Student, Student.id == Submission.student_id)
        .where(Submission.id.in_(ids), Submission.task_id == task_id)).all()}
    versions = {r['id']: r['expectedVersion'] for r in batch.payload['targets']}
    items = []
    for saved in batch.result.get('items', []):
        if saved['id'] not in ids:
            continue
        name, number = current.get(saved['id'], (None, None))
        items.append({'id': saved['id'], 'name': saved.get('studentName', name or '历史提交对象'),
                      'studentNo': saved.get('studentNo', number or ''),
                      'nameSource': 'snapshot' if 'studentName' in saved else 'current',
                      'status': saved['status'], 'version': saved['version'], 'submittedVersion': versions[saved['id']],
                      'submittedNote': saved.get('submittedNote'), 'attachments':saved.get('attachments', [])})
    actor = db.get(User, batch.actor_id)
    return {'id': batch.id, 'createdAt': batch.created_at.isoformat() + 'Z', 'action': batch.payload['action'],
            'count': len(items), 'note': batch.payload['note'], 'taskVersion': batch.payload['expectedTaskVersion'],
            'actor': batch.result.get('actorName', actor.name if actor else '历史操作者'),
            'actorSource': 'snapshot' if 'actorName' in batch.result else 'current', 'items': items}
