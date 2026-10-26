"""Save faithful 1:1 source/rendered comparison and focused crops using Pillow."""
from pathlib import Path
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parents[1]
folder=root/'docs/product-design/evidence/data-governance'
source=Image.open(root/'ui-designs/教育局-数据治理.png').convert('RGB')
for mode in ['prototype','live']:
    rendered=Image.open(folder/f'{mode}-1672.png').convert('RGB').crop((0,0,1672,941))
    result=Image.new('RGB',(3344,971),'#f0f4f9');result.paste(source,(0,30));result.paste(rendered,(1672,30))
    draw=ImageDraw.Draw(result);draw.text((15,8),'SOURCE / supplied design',fill='black');draw.text((1687,8),mode+' / real API / 1672 x 941',fill='black');result.save(folder/f'comparison-{mode}.png')
    for name,box in [('filters',(216,74,1653,297)),('tables',(216,305,1042,941)),('quality',(1050,305,1653,804))]:
        left,right=source.crop(box),rendered.crop(box);pair=Image.new('RGB',(left.width,left.height*2+40),'white');pair.paste(left,(0,20));pair.paste(right,(0,left.height+40))
        draw=ImageDraw.Draw(pair);draw.text((8,3),'SOURCE',fill='black');draw.text((8,left.height+23),'RENDERED',fill='black');pair.save(folder/f'comparison-{mode}-{name}.png')
