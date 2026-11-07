import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { Presentation, PresentationFile } from '@oai/artifact-tool';
import { finalizePresentation } from '/Users/chenlizan/.codex/plugins/cache/openai-primary-runtime/presentations/26.1026.10807/skills/Presentations/container_tools/artifact_tool_utils.mjs';

const root='/Users/chenlizan/Documents/EduMetrics';
const work=path.join(root,'docs/product-design/exports/platform-introduction');
const build=path.join(work,'.build/v6');
await fs.mkdir(build,{recursive:true});
const assets=path.join(work,'assets/v6');
await fs.mkdir(assets,{recursive:true});
const skill='/Users/chenlizan/.codex/plugins/cache/openai-primary-runtime/presentations/26.1026.10807/skills/Presentations';
const font='Arial Unicode MS';
const navy='#11264B', blue='#245EEA', muted='#52647F';
const p=Presentation.create({slideSize:{width:1280,height:720}});
function text(s,t,x,y,w,h,size=25,color=navy,bold=false){
 const o=s.shapes.add({geometry:'textbox',position:{left:x,top:y,width:w,height:h},fill:'none',line:{fill:'none',width:0}});
 o.text=t; o.text.style={typeface:font,fontSize:size,color,bold,insets:0,verticalAlignment:'top',autoFit:'none'};return o;
}
function page(title,number,bg='#FFFFFF'){
 const s=p.slides.add();s.background.fill=bg;
 text(s,title,62,48,1145,64,44,navy,true);
 text(s,String(number).padStart(2,'0'),1170,667,48,25,16,muted);
 return s;
}
async function img(s,file,x,y,w,h){const b=await fs.readFile(file);s.images.add({blob:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),contentType:'image/png',alt:path.basename(file),fit:'contain',position:{left:x,top:y,width:w,height:h}});}
function notes(s,body,sources){s.speakerNotes.text=body+'\n\n来源：\n'+sources.map(v=>path.join(root,v)).join('\n')+'\n演示数据均为虚构功能样本，不代表真实学校业务成效。';}
async function crop(name,file,rect){const out=path.join(assets,name+'.png');await sharp(path.join(root,file)).extract(rect).png().toFile(out);return out;}
const evidence='docs/product-design/evidence/presentation-refresh-20261103/';
const campus=await crop('campus','public/assets/login/campus-full-background.webp',{left:1060,top:0,width:612,height:869});
const shotFiles={};
for(const [name,rect] of Object.entries({indicators:{left:228,top:64,width:1412,height:1020},collection:{left:228,top:125,width:1412,height:880},waves:{left:228,top:64,width:1412,height:830},dashboard:{left:228,top:64,width:1412,height:728},students:{left:228,top:64,width:1412,height:830},intervention:{left:228,top:64,width:1412,height:830},governance:{left:228,top:64,width:1412,height:830}})){
 const f=evidence+`bureau-${name}-1672.jpg`;const meta=await sharp(path.join(root,f)).metadata();rect.height=Math.min(rect.height,meta.height-rect.top);shotFiles[name]=await crop(name,f,rect);
}

// 01 Cover: complete login artwork
{
 const s=p.slides.add();s.background.fill='#E5F3FF';
 const coverBytes=await sharp(path.join(root,'public/assets/login/campus-full-background.webp')).toColorspace('srgb').png().toBuffer();
 await fs.writeFile(path.join(assets,'campus-full-background.png'),coverBytes);
 s.images.add({blob:coverBytes.buffer.slice(coverBytes.byteOffset,coverBytes.byteOffset+coverBytes.byteLength),contentType:'image/png',alt:'登录页完整校园主视觉',fit:'contain',position:{left:0,top:0,width:1280,height:720}});
 text(s,'学生发展监测与评价平台',64,61,1152,86,58,navy,true);
 text(s,'平台介绍与功能介绍',68,155,800,44,30,navy);
 text(s,'2026年11月',70,211,400,28,20,muted);
 notes(s,'封面使用项目登录页的完整校园主视觉，保持原图比例。画面内图表与分数属于登录页插画示意，不是实际业务统计。本次汇报介绍平台现有业务能力及其应用边界。',['docs/product-design/README.md','public/assets/login/campus-full-background.webp']);
}
// 02 Overview
{
 const s=page('平台定位与业务范围',2,'#F5F8FD');
 text(s,'围绕学生发展，连接区域管理与学校日常工作',64,151,1130,100,42,navy,true);
 text(s,'以测评波次组织数据，以成长档案记录变化，由教师持续跟进与指导。',64,270,1110,68,28,muted);
 const items=[['01','组织监测','指标版本、目标名单与采集任务'],['02','形成记录','测评结果、成长任务与日常表现'],['03','分析与跟进','区域对比、个体档案与支持行动'],['04','保留依据','报告快照、处理记录与修改历史']];
 items.forEach(([n,h,d],i)=>{const x=64+i*298;text(s,n,x,401,240,60,48,blue,true);text(s,h,x,478,260,43,29,navy,true);text(s,d,x,541,245,84,24,muted);});
 notes(s,'介绍平台的业务组织方式，不将功能描述等同于已经产生的教育成效。平台当前仅面向桌面端。',['docs/product-design/README.md','docs/product-design/exports/教育局管理员使用说明书.md']);
}
// 03 Role table
{
 const s=page('四类角色的职责与数据范围',3);
 text(s,'区域统筹，学校落实，教师执行，学生参与',64,132,1100,45,28,muted);
 const values=[['角色','主要职责','可见范围'],['教育局','配置指标与波次，发布区域任务，查看分析与治理','本区域授权数据'],['学校','组织班级填报，审核与汇总，跟进本校情况','本校授权数据'],['教师','负责班级填报、成长任务、日常记录与学生跟进','负责班级与授权学生'],['学生','查看本人结果，完成成长任务，记录自主成长','本人资料与任务']];
 const t=s.tables.add({rows:5,columns:3,left:64,top:210,width:1152,height:375,columnWidths:[170,645,337],values});
 t.borders.assign({fill:'#DBE4F1',width:1,style:'solid'});
 t.cells.block({row:0,column:0,rowCount:5,columnCount:3}).assign({textStyle:{typeface:font,fontSize:24,color:navy},margins:{left:18,right:16,top:15,bottom:14},anchor:'center'});
 for(let r=0;r<5;r++){t.rows[r].height=75;for(let c=0;c<3;c++){t.getCell(r,c).fill=r===0?navy:(r%2?'#F4F7FC':'#FFFFFF');t.getCell(r,c).text.style={typeface:font,fontSize:24,color:r===0?'#FFFFFF':navy,bold:r===0||c===0};}}
 text(s,'学生私人自主记录仅本人可见。教育局查看教师成长跟进汇总，不读取正文。',64,617,1100,34,22,muted);
 notes(s,'权限以实际账号授权为准。教育局不代替学校执行班级审核。教师内部跟进与学生私人记录有不同可见范围。',['docs/product-design/README.md','docs/product-design/student-growth-archive.md','docs/product-design/teacher-student-archives.md']);
}
// Indicator system introduction
{
 const s=page('指标体系：统一评价内容与计分口径',4);
 await img(s,shotFiles.indicators,64,157,718,490);
 const items=[
  ['主题、维度与指标','主题划分发展领域，维度细分内容，指标明确具体测什么及如何记录。'],
  ['三类指标分工','核心指标参与汇总计分，诊断指标辅助解释，背景变量不参与计分。'],
  ['工具与发布版本','工具登记采集依据。发布固定规则，波次绑定版本，后续修改不改变历史。']
 ];
 items.forEach(([h,d],i)=>{text(s,h,824,160+i*158,392,40,29,blue,true);text(s,d,824,210+i*158,392,103,24,muted);});
 text(s,'当前演示目录：6个主题、18项指标、6个工具。测试发布不代表正式评价验证。',64,661,1100,28,21,muted);
 notes(s,'指标体系由教育局管理本区域配置。六主题为学业能力、学习动力、社会情感、身心健康、社会责任、发展背景。一个指标属于一个维度，维度属于一个主题；指标可按需关联工具。维度仅分类，不单独计算维度分。核心指标在主题内按权重汇总，主题权重用于综合分；诊断指标显示原值与换算分但不参加综合分；背景变量不计分。工具只登记名称、适用范围和采集依据，不表示已经提供在线题库。发布版本保存规则快照，修改当前库不重算历史。当前已观察到测试版本EDU_2026_V1，发布于2026-11-02，包含2项指标；18项当前配置不等于18项均已发布。截图来自2026-11-03当前运行页面。',['docs/product-design/indicator-system.md',evidence+'bureau-indicators-1672.jpg',evidence+'capture-manifest.json']);
}


// 04 Collection
{
 const s=page('数据采集与学校审核',5);
 const pairs=[['任务发布','教育局确认波次、学校与班级范围'],['逐级协作','教师提交说明，学校审核并汇总'],['独立检查成绩','填报审核进度与测评完成率分别统计']];
 pairs.forEach(([h,d],i)=>{text(s,h,64,174+i*140,335,38,29,blue,true);text(s,d,64,220+i*140,335,75,25,muted);});
 await img(s,shotFiles.collection,430,153,786,490);
 text(s,'2026年11月3日运行页面 · 虚构演示数据',430,649,740,24,17,muted);
 notes(s,'用户当前页面为教育局数据采集管理。流程为发布任务、教师说明填报、学校审核、学校汇总。截止日期提示逾期，仍可补报。任务或波次关闭后停止相关写入。采集完成不等于成绩齐全。配图于2026-11-03从当前运行的5173页面重新截取。',['docs/product-design/data-collection.md',evidence+'bureau-collection-1672.jpg']);
}
// 05 Wave and indicators
{
 const s=page('测评波次管理',6);
 await img(s,shotFiles.waves,64,160,780,458);
 text(s,'统一测评口径',884,174,330,42,29,blue,true);
 text(s,'动态指标绑定已发布版本，历史成绩沿用原版本。',884,224,330,100,25,muted);
 text(s,'固定目标范围',884,355,330,42,29,blue,true);
 text(s,'发布时冻结学生名单。波次进度以冻结名单为分母。',884,405,330,100,25,muted);
 text(s,'缺测保留为空，0分作为有效数值。跨期比较需保持模式与版本一致。',64,636,1110,34,23,navy);
 notes(s,'固定六维成绩与动态指标成绩使用不同模板。发布波次不会自动创建采集任务。关闭后保留实际进度且不支持重开。当前已有EDU_2026_V1测试指标发布版本，发布于2026-11-02，包含2项指标。测试版本不表示完成正式测量验证。',['docs/product-design/wave-management.md','docs/product-design/indicator-system.md',evidence+'bureau-waves-1672.jpg']);
}
// 06 dashboard
{
 const s=page('区域驾驶舱与分析评价',7);
 text(s,'按学校、学段和波次查看覆盖、完成情况及同口径差异',64,126,1120,45,27,muted);
 await img(s,shotFiles.dashboard,174,190,930,480);
 text(s,'虚构演示数据。均分按有效样本计算，小于5人的样本隐藏。',64,675,1080,25,18,muted);
 notes(s,'驾驶舱支持区域筛选、学校对比、趋势和维度展示。分析评价支持描述统计、配对变化及不可变报告快照。驾驶舱使用当前名册分母，波次管理使用发布冻结名单，不能混用。地图边界和市级基准尚未接入。截图中的预警为名单关注标记，不表示自动心理风险预测。',['docs/product-design/bureau-dashboard.md','docs/product-design/analysis-evaluation.md',evidence+'bureau-dashboard-1672.jpg']);
}
// 07 Archive
{
 const s=page('学生成长档案',8);
 await img(s,shotFiles.students,64,170,790,465);
 const pairs=[['连续查看','在授权范围内查看学生历次监测与成长轨迹'],['同口径比较','同模式、同版本结果才计算跨期变化'],['关联日常工作','结合成长任务、日常记录与人工支持情况']];
 pairs.forEach(([h,d],i)=>{text(s,h,895,164+i*158,318,38,29,blue,true);text(s,d,895,211+i*158,318,90,25,muted);});
 notes(s,'档案用于查看基础资料、本次监测、完整历史及授权支持记录。缺少当前波次成绩时，不借用其他波次替代。对比群体采用同学段同年级、同波次授权样本。截图为虚构演示学生。',['docs/product-design/student-archives.md','docs/product-design/student-growth-archive.md',evidence+'bureau-students-1672.jpg']);
}
// 08 Intervention
{
 const s=page('支持方案与干预跟踪',9);
 text(s,'方案、行动、复核和结案均保留过程记录',64,132,1100,45,28,muted);
 await img(s,shotFiles.intervention,440,205,778,456);
 const items=[['方案制定','明确负责人、措施和截止日期'],['持续跟踪','记录实际行动，按流程提交复核'],['人工评估','依据证据判断效果，并保留历史']];
 items.forEach(([h,d],i)=>{text(s,h,64,215+i*145,330,40,29,blue,true);text(s,d,64,264+i*145,330,78,25,muted);});
 notes(s,'状态依次为未制定、方案已制定、跟踪中、待复核、待结案、已结案。复核可以退回跟踪。学生个案方案仅当前负责教师可在允许状态调整，需说明原因，学校与教育局读取修改历史。测评分数变化不能证明干预因果效果。',['docs/product-design/intervention-feedback.md','docs/product-design/teacher-intervention.md',evidence+'bureau-intervention-1672.jpg']);
}
// 09 Governance
{
 const s=page('数据质量与历史可追溯',10);
 await img(s,shotFiles.governance,64,175,785,461);
 text(s,'导入前',890,167,320,38,29,blue,true);
 text(s,'模板校验与预览，错误清除后整批确认',890,211,320,88,25,muted);
 text(s,'入库后',890,331,320,38,29,blue,true);
 text(s,'检查源数据，处理问题，再次核验',890,375,320,88,25,muted);
 text(s,'过程留存',890,495,320,38,29,blue,true);
 text(s,'报告快照、操作记录和修改历史可查询',890,539,320,88,25,muted);
 notes(s,'治理检查不替代导入校验。自动修复只处理允许的非关键文本首尾空格，不修改编码、归属、版本或测评分数。历史未保存的正文与附件不反推补造。报告为固定快照，后续数据变化不会覆盖已有报告。',['docs/product-design/data-governance.md','docs/product-design/analysis-evaluation.md',evidence+'bureau-governance-1672.jpg']);
}
// 10 Boundary
{
 const s=page('当前能力与应用边界',11,'#F5F8FD');
 text(s,'现有业务能力',64,177,510,48,34,blue,true);
 text(s,'四角色授权与桌面工作台\n\n监测组织、采集审核与成绩导入\n\n区域分析、成长档案与人工跟进\n\n治理检查、报告快照与历史查询',64,254,545,350,27,navy);
 text(s,'正式应用前需明确',694,177,520,48,34,blue,true);
 text(s,'正式指标与评价口径的验证\n\n真实业务数据与运行环境验收\n\n组织职责及报告签发制度\n\n试点范围与成效评估方法',694,254,520,350,27,navy);
 text(s,'当前样本为2所虚构高中、4个班级、96名学生，仅用于功能演示。',64,645,1120,35,23,muted);
 notes(s,'右侧为应用准备事项，不构成已确认的新需求或已经完成的上线条件。2026-11-03页面核对：已有EDU_2026_V1测试发布版本，含2项指标；测试发布不等于正式评价验证。平台的配对变化属于描述统计，不是已验证的因果增值模型，关注标记不构成心理诊断。当前仅面向桌面端。',['docs/product-design/README.md','docs/product-design/indicator-system.md','docs/product-design/analysis-evaluation.md']);
}

await fs.mkdir(path.join(build,'renders'),{recursive:true});
for(const [i,s] of p.slides.items.entries()){
 const blob=await p.export({slide:s,format:'png',scale:1});await fs.writeFile(path.join(build,'renders',`slide-${i+1}.png`),new Uint8Array(await blob.arrayBuffer()));
}
await fs.writeFile(path.join(build,'presentation.json'),JSON.stringify(p.toProto()));
const candidatePath=path.join(build,'candidate.pptx');await(await PresentationFile.exportPptx(p)).save(candidatePath);
const out=await finalizePresentation({explicitTotalSlideCount:11,workspaceDir:work,candidatePath,finalPath:path.join(work,'output','学生发展监测与评价平台_平台介绍与功能介绍_修订版.pptx'),pythonExecutable:'/Users/chenlizan/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3',integrityValidatorPath:path.join(skill,'container_tools/inspect_presentation_package_integrity.py'),layoutValidatorPath:path.join(skill,'container_tools/inspect_presentation_layout_geometry.py'),layoutArgs:['--expected-slide-size-emu','12192000,6858000','--validate-bullet-geometry','--validate-heading-fit','--require-native-table-slide','3'],requiredNativeTableOwnerSlides:[3],requiredNativeChartOwnerSlides:[],fontPolicy:{basis:'design',families:[font]},verifyArtifactToolImport:true,receiptPath:path.join(build,'validation.json')});
console.log(JSON.stringify(out));
