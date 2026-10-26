import { ensureAssessmentHistory } from '../services/assessment.ts';
import type { RecordRow } from './mock.ts';
export const SCHOOL_NAME = '杭州市西湖区实验学校';
export const DIMENSIONS = ['思想品德','学业能力','实践创新','身心健康','人文素养','社会责任'];
export const SUBJECTS = ['语文','数学','英语','物理','化学','生物'];
export const WAVE_NAME = '2024年秋季监测（第2次）';
export type DomainResource = 'classes'|'pupils'|'assignments'|'submissions'|'cases'|'messages'|'growth'|'appointments'|'teachers'|'schoolInfo'|'reports';
export type DomainData = Record<DomainResource,RecordRow[]>;
const names = ['李梓涵','张子轩','李雨桐','王浩然','陈思妍','刘宇航','赵欣怡','孙悦','周晨','吴梦琪','郑嘉欣','林一诺','徐梓辰','何文博','朱若曦','高宇轩'];
export function makeRoleFixtures():DomainData {
  const classes:RecordRow[] = ['一年级','二年级','三年级','初一','初二','初三','高一','高二','高三','高一'].map((grade,i)=>({id:`class-${i}`,name:`${grade}（${i===6?3:1}）班`,schoolId:i===9?'school-1':'school-0',regionId:'westlake',school:i===9?'文一中学':SCHOOL_NAME,stage:i<3?'小学':i<6?'初中':'高中',grade,class:`${grade}（${i===6?3:1}）班`,teacher:i===6?'王丽':['陈敏','李芳','王强'][i%3],teacherId:i===6?'u-teacher':`teacher-${i}`,status:'正常',capacity:48}));
  const pupils:RecordRow[] = classes.flatMap((c,ci)=>Array.from({length:48},(_,i)=>{
    const base = i===0&&ci===6?85.2: +(70 + ((i*7+ci*3)%180)/10).toFixed(1);
    const scores = [base+1,base+2,base-3,base-5,base,base-2].map(v=>+v.toFixed(1));
    const academic = i===0&&ci===6?[86,92,90,88,84,87]:[0,2,4,6,8,10].map(v=>Math.min(98,Math.round(base+v-4)));
    const id=`student-${ci}-${i}`;
    return {id,studentId:id,name:i<names.length?names[i]:`${['陈','杨','黄','周','吴','林'][i%6]}${['思远','欣然','子涵','嘉宁','明轩','雨晴'][Math.floor(i/6)%6]}`,schoolId:c.schoolId,regionId:'westlake',school:c.school,stage:c.stage,classId:c.id,class:c.name,grade:c.grade,sid:i===0&&ci===6?'20240118':String(20241000+ci*100+i),gender:i%2?'男':'女',birthday:'2008-06-12',risk:i>0&&i<7?'重点关注':'正常',score:base,previous: +(base-3.1).toFixed(1),scores:JSON.stringify(scores),subjects:JSON.stringify(academic),previousSubjects:JSON.stringify(academic.map(v=>v-4)),status:'在校',wave:WAVE_NAME,year:'2024',attendance:96.8,avatar:'/assets/student-avatar.png',tags:i%2?'责任心强,乐于助人,思维活跃':'学习主动,英语优秀,责任心强',phone:'138****6218'};
  }));
  pupils.forEach(ensureAssessmentHistory);
  const assignment=(id:string,name:string,kind:string,status:string,ownerRole:string,extra:Partial<RecordRow>={}):RecordRow=>({id,name,kind,status,ownerRole,schoolId:'school-0',regionId:'westlake',classId:'class-6',grade:'高一',stage:'高中',school:SCHOOL_NAME,class:'高一（3）班',dueDate:'2024-11-25',date:'2024-11-20',wave:WAVE_NAME,year:'2024',theme:'全部主题',owner:'王丽',note:'请按要求完成，并提交过程记录。',...extra});
  const assignments:RecordRow[] = [
    assignment('report-1','学生发展监测数据填报','report','已发布','bureau',{dueDate:'2024-11-22',note:'核对本班学生学业、体质与综合素养数据后提交学校审核。'}),
    assignment('report-2','体质健康数据补充','report','已发布','bureau',{dueDate:'2024-11-18',theme:'身心健康'}),
    assignment('report-3','综合素质评价确认','report','已发布','bureau',{dueDate:'2024-11-26',theme:'思想品德'}),
    ...['完成生涯规划阅读与思考','数学错题整理（第3章）','参加校园志愿服务活动','体育锻炼打卡（本周3次）','阅读经典书目《平凡的世界》','本周学习计划','社会实践心得','时间管理练习'].map((name,i)=>assignment(`growth-task-${i}`,name,'growth','已发布','teacher',{type:['阅读习惯','学业能力','社会责任','身心健康'][i%4],dueDate:i===4?'2024-11-18':`2024-11-${22+i}`,note:['完成阅读并记录自己的感想。','整理三道错题并说明解题思路。','记录活动过程与收获。','完成锻炼并提交记录。'][i%4]})),
    ...['召开班级学情分析会','组织主题班会：心理健康教育','提交班级月度工作总结'].map((name,i)=>assignment(`work-${i}`,name,'work',i===2?'已完成':'待开始','teacher',{dueDate:`2024-11-${20+i}`,type:'班级事务'})),
  ];
  const submissions:RecordRow[] = [
    ...classes.filter(c=>c.schoolId==='school-0').flatMap((c,i)=>['report-1','report-2','report-3'].map((task,j)=>({id:`submission-${task}-${c.id}`,name:`${c.name}填报`,assignmentId:task,schoolId:c.schoolId,regionId:'westlake',classId:c.id,class:c.name,grade:c.grade,stage:c.stage,status:i===6?'待提交':(i+j)%4===0?'待审核':'已通过',note:'已核对学生名单与指标数据',date:'2024-11-19',progress:i===6?35:100}))),
    ...pupils.filter(s=>s.classId==='class-6').flatMap((s,i)=>['growth-task-0','growth-task-1','growth-task-2','growth-task-3'].map((task,j)=>({id:`submission-${task}-${s.id}`,name:s.name,assignmentId:task,studentId:s.id,schoolId:s.schoolId,regionId:'westlake',classId:s.classId,status:i===0?(['进行中','已通过','待开始','已通过'][j]):i%3===0?'待审核':i%2?'已通过':'待开始',note:i===0&&j===1?'整理了二次函数错题，理解了图像与性质。':'成长记录已提交',date:'2024-11-19',progress:i===0&&j===0?45:i%2?100:0}))),
  ];
  const cases:RecordRow[] = pupils.filter(s=>s.risk==='重点关注').map((s,i)=>({id:`case-${s.id}`,name:s.name,studentId:s.id,schoolId:s.schoolId,regionId:'westlake',classId:s.classId,class:s.class,grade:s.grade,stage:s.stage,risk:i%3===0?'高风险':'中风险',type:['学业预警','心理关怀','行为表现'][i%3],status:['未制定','方案已制定','跟踪中','待复核','待结案','已结案'][i%6],owner:classes.find(c=>c.id===s.classId)?.teacher||'待分配',dueDate:i%3===0?'2024-11-18':'2024-11-25',note:['多科成绩连续下降','近期情绪波动，需要持续关怀','课堂纪律需要关注'][i%3],beforeRisk:82.1,afterRisk:64.3,beforeMotivation:76.8,afterMotivation:68.5,history:'2024-11-15｜建立预警档案',plan:'每周开展一次学习支持和个别沟通，跟踪学生状态。',theme:i%3?'身心健康':'学业能力',wave:WAVE_NAME,year:'2024'}));
  const messages:RecordRow[] = [
    {id:'message-1',name:'王老师',threadId:'thread-student',senderId:'u-teacher',recipientId:'u-student',studentId:'student-6-0',classId:'class-6',schoolId:'school-0',regionId:'westlake',channel:'student',note:'这次数学单元测验进步很大，尤其是应用题的思路更清晰了。继续保持这种认真踏实的学习态度！',date:'2024-11-18 14:20',status:'未读',avatar:'/assets/teacher-avatar.png'},
    {id:'message-2',name:'李梓涵',threadId:'thread-student',senderId:'u-student',recipientId:'u-teacher',studentId:'student-6-0',classId:'class-6',schoolId:'school-0',regionId:'westlake',channel:'student',note:'谢谢老师的鼓励！我会继续努力，争取在下次考试中取得更好的成绩！',date:'2024-11-18 16:05',status:'已读',avatar:'/assets/student-avatar.png'},
    ...['李梓涵爸爸','张子轩妈妈','李雨桐妈妈','王浩然爸爸','陈思妍妈妈'].map((name,i)=>({id:`parent-message-${i}`,name,threadId:`thread-parent-${i}`,senderId:`parent-${i}`,recipientId:'u-teacher',studentId:`student-6-${i}`,classId:'class-6',schoolId:'school-0',regionId:'westlake',channel:'parent',note:['关于孩子近期学习状态的咨询','想了解期中考试后的改进建议','感谢老师的耐心指导','孩子最近情绪有些波动','周末活动安排的咨询'][i],date:`2024-11-${20-i} 09:24`,status:i<3?'未读':'已读',avatar:i%2?'/assets/avatar.png':'/assets/teacher-avatar.png'})),
  ];
  const parentThread=messages.find(m=>m.id==='parent-message-0')!;messages.push({...parentThread,id:'parent-reply-0',name:'王丽',senderId:'u-teacher',recipientId:'parent-0',note:'孩子最近课堂参与积极，我会继续关注学习节奏，也建议每天保持阅读。',date:'2024-11-20 09:30',status:'已读',avatar:'/assets/teacher-avatar.png'},{...parentThread,id:'parent-followup-0',note:'谢谢老师，我们会配合在家做好阅读和作息安排。',date:'2024-11-20 09:40',status:'未读'});
  const studentThread = messages[0];
  messages.splice(2,0,
    {...studentThread,id:'message-3',note:'遇到困难也不用着急，可以多和老师、同学交流。我相信你会越来越好！',date:'2024-11-18 19:30'},
    {...studentThread,id:'message-4',name:'李梓涵',senderId:'u-student',recipientId:'u-teacher',note:'好的老师！我会继续加油，也会多向同学请教。',date:'2024-11-18 20:12',status:'已读',avatar:'/assets/student-avatar.png'},
    {...studentThread,id:'message-academic',threadId:'thread-academic',name:'王老师 · 学科反馈',note:'课堂上思路清晰，作业也很认真！请继续记录错题和自己的思考。',date:'2024-11-19 19:36'},
    {...studentThread,id:'message-growth',threadId:'thread-growth',name:'王老师 · 成长建议',note:'本周的成长记录很充实，继续保持阅读和锻炼的好习惯。',date:'2024-11-20 09:15'},
  );
  const growth:RecordRow[] = [
    ...['校园志愿服务','阅读分享《平凡的世界》','科技节创新作品','本周体育锻炼'].map((name,i)=>({id:`growth-${i}`,name,studentId:'student-6-0',schoolId:'school-0',regionId:'westlake',classId:'class-6',type:['社会实践','阅读记录','实践创新','身心健康'][i],note:['帮助同学与服务校园，在实践中感受责任。','分享阅读收获，思考人物成长。','团队合作完成节能模型。','坚持锻炼，养成健康习惯。'][i],date:`2024-11-${18-i}`,status:'已确认',author:'李梓涵'})),
    {id:'comment-1',name:'老师寄语',studentId:'student-6-0',schoolId:'school-0',regionId:'westlake',classId:'class-6',type:'教师寄语',note:'梓涵同学，你学习目标明确，课堂上积极思考，作业完成认真。希望你继续保持良好的学习习惯，积极参加社会实践活动，成为更优秀的自己！',date:'2024-11-18',status:'已确认',author:'王丽'},
  ];
  const appointments:RecordRow[] = ['班主任面谈','家长电话沟通','心理老师咨询'].map((name,i)=>({id:`appointment-${i}`,name,studentId:'student-6-0',schoolId:'school-0',regionId:'westlake',classId:'class-6',date:`2024-11-${20+i}`,time:['15:30 - 16:00','19:00 - 19:30','14:00 - 14:40'][i],note:['行政楼3楼 · 班主任办公室','沟通本月学习状态','心理辅导中心'][i],status:i?'待进行':'进行中'}));
  const teachers:RecordRow[] = classes.filter(c=>c.schoolId==='school-0').map(c=>({id:String(c.teacherId),name:String(c.teacher),schoolId:'school-0',regionId:'westlake',classId:c.id,class:c.name,grade:c.grade,stage:c.stage,subject:c.id==='class-6'?'语文':['数学','英语','科学'][Number(c.id.slice(-1))%3],status:'启用',phone:'139****2816'}));
  const schoolInfo:RecordRow[] = [{id:'school-0',name:SCHOOL_NAME,schoolId:'school-0',regionId:'westlake',address:'杭州市西湖区文三路',principal:'张建国',phone:'0571-88001234',status:'正常',stage:'小学、初中、高中'}];
  const reports:RecordRow[] = ['学校学生发展监测报告','年级学业质量分析报告','重点学生干预进展报告','综合素养专题报告'].map((name,i)=>({id:`report-document-${i}`,name,schoolId:'school-0',regionId:'westlake',wave:WAVE_NAME,type:['监测报告','学业分析','干预报告','专题报告'][i],status:'已生成',date:'2024-11-20',owner:'张建国'}));
  return {classes,pupils,assignments,submissions,cases,messages,growth,appointments,teachers,schoolInfo,reports};
}
