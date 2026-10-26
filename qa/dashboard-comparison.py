from PIL import Image, ImageOps, ImageDraw
from pathlib import Path
root=Path(__file__).resolve().parent.parent
folder=root/'docs/product-design/evidence/bureau-dashboard'
source=Image.open(root/'ui-designs/教育局-首页驾驶舱.png').convert('RGB')
actual=Image.open(folder/'prototype-1672.png').convert('RGB').crop((0,0,1672,941))
for name,box in [('full',(0,0,1672,941)),('header-cards',(0,0,1672,313)),('charts',(228,313,1654,784)),('activity',(228,793,1654,941))]:
 a=source.crop(box);b=actual.crop(box);out=Image.new('RGB',(a.width*2+12,a.height+26),'#e3ebf5');out.paste(a,(0,26));out.paste(b,(a.width+12,26));draw=ImageDraw.Draw(out);draw.text((8,6),'REFERENCE',fill='#223355');draw.text((a.width+20,6),'IMPLEMENTATION - real test-region data',fill='#223355');out.save(folder/f'comparison-{name}.jpg',quality=92)
