export function addFlowSlides({p,page,text,notes,font,navy,blue,muted}) {
 const source='docs/product-design/exports/platform-introduction/references/user-workflow.png';
 const node=(s,label,x,y,w,h=72,color=blue,fill='#EEF4FF')=>{
  const o=s.shapes.add({geometry:'roundRect',position:{left:x,top:y,width:w,height:h},fill,line:{fill:color,width:1.2},borderRadius:10});
  o.text=label;o.text.style={typeface:font,fontSize:22,color:navy,alignment:'center',verticalAlignment:'middle',insets:10,autoFit:'none'};return o;
 };
 const link=(s,a,b,from='right',to='left',dash=false)=>s.shapes.connect(a,b,{kind:from==='right'&&to==='left'?'straight':'elbow',fromSide:from,toSide:to,line:{fill:dash?'#C27020':'#7285A3',width:2,style:dash?'dashed':'solid'},tail:{type:'triangle',width:'sm',length:'sm'}});
 const loop=(s,a,b,y,label)=>{
  const aX=a.position.left+a.position.width/2,bX=b.position.left+b.position.width/2;
  const down=s.shapes.add({geometry:'connector',kind:'straight',position:{left:aX,top:a.position.top+a.position.height,width:0,height:y-a.position.top-a.position.height},line:{fill:'#C27020',width:2,style:'dashed'}});
  const across=s.shapes.add({geometry:'connector',kind:'straight',position:{left:bX,top:y,width:aX-bX,height:0},line:{fill:'#C27020',width:2,style:'dashed'}});
  s.shapes.add({geometry:'connector',kind:'straight',position:{left:bX,top:b.position.top+b.position.height,width:0,height:y-b.position.top-b.position.height},line:{fill:'#C27020',width:2,style:'dashed'},head:{type:'triangle',width:'sm',length:'sm'}});
  text(s,label,bX+12,y+6,aX-bX-12,27,19,'#A45A16');
 };
 // 04 Overall: entry, setup and business branches
 {
  const s=page('总体业务流程',4);
  const login=node(s,'账号、密码、验证码登录',64,142,330);
  const home=node(s,'按角色进入首页／总览／工作台',459,142,465);
  link(s,login,home);text(s,'按账号授权\n访问业务范围',974,152,242,66,23,muted);
  text(s,'基础准备',64,261,240,35,27,blue,true);
  const org=node(s,'教育局\n依次导入学校、班级、学生',64,313,345,88);
  const accounts=node(s,'教育局／学校\n配置账号与教师负责班级',467,313,345,88);
  const classes=node(s,'学校／教师\n查看班级与学生名单',870,313,345,88);
  link(s,org,accounts);link(s,accounts,classes);
  text(s,'进入相应业务',64,451,400,35,27,blue,true);
  const monitor=node(s,'区域监测\n指标与波次、采集与成绩',64,504,345,96);
  const tasks=node(s,'成长任务\n教师发布、学生提交、教师审核',467,504,345,96);
  const talk=node(s,'师生沟通\n建立会话，发送与回复消息',870,504,345,96);
  link(s,org,monitor,'bottom','top');link(s,accounts,tasks,'bottom','top');link(s,classes,talk,'bottom','top');
  text(s,'基础组织与账号配置为业务提供授权关系。成长任务与师生会话可独立开展。',64,642,1148,34,22,muted);
  notes(s,'按用户原始流程图拆分重绘。基础数据依学校、班级、学生顺序导入。底部连线表达基础准备对相应业务的支撑，不表示学校导入会自动创建任务或会话。师生会话受有效接收账号和教师负责班级授权约束。',[source,'docs/product-design/system-settings.md','docs/product-design/teacher-communication.md']);
 }
 // 05 Monitoring: independent description and results paths
 {
  const s=page('监测采集与成绩导入流程',5);
  const dynamic=node(s,'动态指标：主题、维度、工具\n指标配置及版本发布',64,143,378,84);
  const fixed=node(s,'固定成绩：选择固定测评模式',64,249,378,62);
  const draft=node(s,'教育局：新建波次草稿\n设置范围、日期与测评模式',500,192,320,84);
  const pub=node(s,'教育局：预览目标名单\n确认发布波次',878,192,338,84);
  link(s,dynamic,draft,'right','left');link(s,fixed,draft,'right','left');link(s,draft,pub);
  text(s,'说明填报与审核',64,341,440,32,26,blue,true);
  const xs=[64,302,540,778,1016],w=200;
  const a=[node(s,'教育局／学校\n发布采集任务',xs[0],386,w),node(s,'教师\n提交班级说明',xs[1],386,w),node(s,'学校\n逐班审核',xs[2],386,w),node(s,'全部班级通过\n学校汇总提交',xs[3],386,w),node(s,'各目标学校汇总\n采集任务完成',xs[4],386,w)];
  a.slice(1).forEach((v,i)=>link(s,a[i],v));loop(s,a[2],a[1],478,'退回修改后重新提交');
  text(s,'成绩文件与测评结果',64,528,440,32,26,blue,true);
  const b=[node(s,'教育局\n下载波次模板',xs[0],572,w),node(s,'填写并上传\n成绩文件',xs[1],572,w),node(s,'预览校验\n核对行列错误',xs[2],572,w),node(s,'校验通过\n确认导入成绩',xs[3],572,w),node(s,'按授权查看结果\n档案与学业表现',xs[4],572,w)];
  b.slice(1).forEach((v,i)=>link(s,b[i],v));loop(s,b[2],b[1],659,'校验失败：修改重试');
  text(s,'发布后分别开展',910,294,300,28,20,muted);
  notes(s,'两条流程均以已发布波次为前提，互相独立。波次发布不会自动生成采集任务，审核通过不代替成绩。学校全部班级通过后汇总，全部目标学校汇总后采集任务完成。教育局和学校可查看波次进度与日程，成绩写入后按权限查看结果；进度以冻结目标名单为分母。未通过校验不确认导入。',[source,'docs/product-design/data-collection.md','docs/product-design/wave-management.md']);
 }
 // 06 Student tasks and case closure
 {
  const s=page('学生成长任务与支持流程',6);
  text(s,'成长任务',64,140,400,34,27,blue,true);
  const a=[node(s,'教师发布\n成长任务',64,194,240,80),node(s,'学生开始任务\n提交记录',368,194,240,80),node(s,'教师审核',672,194,240,80),node(s,'审核通过\n成长任务完成',976,194,240,80)];
  a.slice(1).forEach((v,i)=>link(s,a[i],v));loop(s,a[2],a[1],302,'退回修改后重新提交');
  text(s,'学生支持个案',64,371,460,34,27,blue,true);
  const b=[node(s,'查看结果与档案\n按权限建立个案',64,430,200,90),node(s,'教师制定方案\n开始跟踪',302,430,200,90),node(s,'教师记录行动\n提交复核',540,430,200,90),node(s,'学校复核',778,430,200,90),node(s,'复核通过\n学校结案',1016,430,200,90)];
  b.slice(1).forEach((v,i)=>link(s,b[i],v));loop(s,b[3],b[2],551,'退回跟踪后重新提交');
  text(s,'师生可通过授权会话沟通。教师执行个案支持，学校承担复核与结案。',64,621,1130,35,23,muted);
  notes(s,'图示为学生个案闭环，区别于教育局学校或班级群体方案。教师只执行负责班级学生个案，不能独立复核或结案。学校复核通过后进入待结案，再由学校结案。已结案不重开。教师任务审核与学校个案复核是两个独立流程。',[source,'docs/product-design/teacher-tasks.md','docs/product-design/teacher-intervention.md']);
 }
}
