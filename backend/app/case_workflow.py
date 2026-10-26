"""Shared state rules for legacy student cases and bureau group plans."""
from fastapi import HTTPException

CASE_RULES = {'未制定': {'制定方案': '方案已制定'}, '方案已制定': {'开始跟踪': '跟踪中'}, '跟踪中': {'提交复核': '待复核'}, '待复核': {'退回跟踪': '跟踪中', '复核通过': '待结案'}, '待结案': {'结案': '已结案'}}


def apply_transition(row, body, user):
    if row.version != body.expectedVersion:
        raise HTTPException(409, '状态已变化，请刷新后重试')
    if (user.role == 'teacher' and body.action in ('退回跟踪', '复核通过', '结案')) or (user.role == 'school' and body.action in ('制定方案', '开始跟踪', '提交复核')):
        raise HTTPException(403, '当前角色无权执行此操作')
    status = row.status if body.action == '记录行动' and row.status != '已结案' else CASE_RULES.get(row.status, {}).get(body.action)
    if not status or not body.note.strip():
        raise HTTPException(409, '请检查当前状态并填写处理说明')
    if body.action == '制定方案':
        if not body.owner or not body.owner.strip() or not body.plan or not body.plan.strip() or not body.dueDate:
            raise HTTPException(422, '请填写责任人、截止日期与支持方案')
        row.owner, row.plan, row.due_date = body.owner.strip(), body.plan.strip(), body.dueDate.isoformat()
    row.status, row.version = status, row.version + 1
