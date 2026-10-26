"""Shared growth-review rules used by single and batch review paths."""
from fastapi import HTTPException
from .models import utcnow


def ensure_growth_review(task):
    if task.kind != 'growth' or task.collection_id:
        raise HTTPException(409, '仅成长任务支持此审核操作，本批未处理')
    if task.status in ('已完成', '已关闭', '草稿'):
        raise HTTPException(409, '任务已结束或尚未发布，不能审核')


def apply_growth_review(row, action, note, at=None):
    row.status = '已通过' if action == '审核通过' else '已退回'
    row.review_note = note
    row.version += 1
    row.updated_at = row.reviewed_at = at or utcnow()
