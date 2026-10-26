from pathlib import Path
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parents[1]/'学生发展监测与评价平台';out=Path(__file__).resolve().parent/'comparisons';screens=out.parent/'screenshots'
pairs=[('school-overview','学校管理员/学校管理员-学校总览.png'),('school-collection','学校管理员/学校管理员-数据填报.png'),('school-classes','学校管理员/学校管理员-班级监测中心.png'),('school-students','学校管理员/学校管理员-学生成长档案.png')]
pairs += [('teacher-'+page,'班主任:教师/班主任教师-'+label+'.png') for page,label in [('workbench','我的工作台'),('classes','班级管理'),('students','学生成长档案'),('analysis','分析评价'),('intervention','干预反馈'),('communication','家校沟通'),('tasks','任务中心')]]
pairs += [('student-'+page,'学生/学生-'+label+'.png') for page,label in [('overview','我的成长总览'),('archive','我的成长档案'),('academic','学业表现'),('literacy','综合素养'),('tasks','成长任务'),('feedback','互动反馈')]]
pairs += [('bureau-'+page,'教育局-'+label+'.png') for page,label in [('dashboard','首页驾驶舱'),('collection','数据采集'),('waves','波次管理'),('indicators','指标体系'),('students','学生成长档案'),('analysis','分析评价'),('intervention','干预反馈'),('governance','数据治理'),('settings','系统设置')]]
pairs += [('login','登录页.png')]
for name,source in pairs:
 render=screens/(name+'.png')
 if not render.exists():continue
 a=Image.open(root/source).convert('RGB');b=Image.open(render).convert('RGB');canvas=Image.new('RGB',(3344,981),'#e5eaf0');canvas.paste(a,(0,40));canvas.paste(b,(1672,40));d=ImageDraw.Draw(canvas);d.text((20,15),name+' SOURCE',(0,0,0));d.text((1692,15),'IMPLEMENTATION',(0,0,0));canvas.save(out/('compare-'+name+'.jpg'),quality=90)
for group in ['school','teacher','student','bureau']:
 files=sorted(out.glob('compare-'+group+'-*.jpg'));canvas=Image.new('RGB',(1672,len(files)*491),'white')
 for i,p in enumerate(files):canvas.paste(Image.open(p).resize((1672,491)),(0,i*491))
 canvas.save(out/('comparisons-'+group+'.jpg'),quality=90)
