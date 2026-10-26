"""Combine source and captured analysis screens at 1:1 pixels (requires Pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw

folder = Path(__file__).resolve().parents[1] / 'docs/product-design/evidence/intervention-feedback'
source = Image.open(folder.parents[3] / 'ui-designs/教育局-干预反馈.png').convert('RGB')
for filename, name in [('prototype-1672.png', 'comparison-initial'), ('prototype-closed.png', 'comparison-closed')]:
    rendered = Image.open(folder / filename).convert('RGB').crop((0, 0, 1672, 941))
    result = Image.new('RGB', (3344, 971), '#f0f4f9')
    result.paste(source, (0, 30)); result.paste(rendered, (1672, 30))
    draw = ImageDraw.Draw(result)
    draw.text((15, 8), 'SOURCE / supplied design', fill='black')
    draw.text((1687, 8), name + ' / rendered 1672 x 941', fill='black')
    result.save(folder / f'{name}.png')
    for label, box in [('filters', (222, 137, 1653, 296)), ('details', (884, 304, 1653, 778)), ('list', (222, 304, 880, 778))]:
        left, right = source.crop(box), rendered.crop(box)
        detail = Image.new('RGB', (left.width, left.height * 2 + 40), 'white')
        detail.paste(left, (0, 20)); detail.paste(right, (0, left.height + 40))
        draw = ImageDraw.Draw(detail)
        draw.text((8, 3), 'SOURCE', fill='black'); draw.text((8, left.height + 23), 'RENDERED', fill='black')
        detail.save(folder / f'{name}-{label}.png')
