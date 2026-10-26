from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent.parent
evidence = root / 'docs/product-design/evidence/bureau-ui-audit'
pages = {
    'dashboard': '首页驾驶舱',
    'collection': '数据采集',
    'waves': '波次管理',
    'indicators': '指标体系',
    'students': '学生成长档案',
    'analysis': '分析评价',
    'intervention': '干预反馈',
    'governance': '数据治理',
    'settings': '系统设置',
}
for route, label in pages.items():
    source = Image.open(root / 'ui-designs' / f'教育局-{label}.png').convert('RGB')
    actual = Image.open(evidence / f'prototype-1672-{route}.png').convert('RGB')
    if source.size != actual.size:
        raise ValueError(f'{route}: reference {source.size}, capture {actual.size}')
    sheet = Image.new('RGB', (source.width * 2 + 12, source.height + 26), '#e8f1fc')
    sheet.paste(source, (0, 26))
    sheet.paste(actual, (source.width + 12, 26))
    labels = ImageDraw.Draw(sheet)
    labels.text((8, 6), f'REFERENCE: {label}', fill='#17385f')
    labels.text((source.width + 20, 6), 'CURRENT: bureau_demo', fill='#17385f')
    sheet.save(evidence / f'compare-{route}.jpg', quality=92)
