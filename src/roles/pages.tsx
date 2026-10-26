import { waveSummary, reportSummary } from '../services/pageSummaries';
import type { Metric } from '../data/mock';
import type { RoleContext } from './common';
import { average, percent, taskRows, numbers, meanValues, scoreChange, literacyChange } from '../services/platform';
import { SchoolOverview, TeacherWorkbench, CollectionPage, WavesPage, ClassPage, ArchivePage, AnalysisPage, InterventionPage, ReportsPage } from './management';
import { PersonalOverview, PersonalArchive, AcademicPage, LiteracyPage } from './personal';
import { TasksPage } from './tasks';
import { CommunicationPage } from './communication';
import { done, overdue } from './common';
export type { RoleContext } from './common';
const make=(label:string,value:unknown,icon:string,color='blue',unit=''):Metric=>({label,value:String(value??'—'),icon,color,unit,foot:'当前筛选范围 · 演示样本'});
export function pageMetrics(ctx:RoleContext):Metric[] {
  const {data,page}=ctx;
  if(['tasks','communication','feedback','analysis','settings'].includes(page))return [];
  if(page==='waves')return waveSummary(data.assignments,data.submissions);
  if(page==='reports')return reportSummary(data.reports);
  if(page==='classes')return [make(ctx.user.role==='school'?'监测班级数':'班级学生数',ctx.user.role==='school'?data.classes.length:data.pupils.length,'Users','blue',ctx.user.role==='school'?'个':'人'),make('重点关注学生',data.pupils.filter(p=>p.risk==='重点关注').length,'TriangleAlert','red','人'),make('平均发展指数',average(data.pupils),'ChartNoAxesColumn','purple'),make('学业平均分',meanValues(data.pupils.flatMap(p=>numbers(p,'subjects'))),'GraduationCap','green'),make('待办任务',taskRows(data).filter(t=>!done(t.status)).length,'ClipboardList','orange','项')];
  if(page==='students')return [make('监测学生',data.pupils.length,'GraduationCap','blue','人'),make('重点关注学生',data.pupils.filter(p=>p.risk==='重点关注').length,'TriangleAlert','red','人'),make('成长记录',data.growth.length,'FileText','green','条'),make('平均发展指数',average(data.pupils),'ChartNoAxesColumn','purple'),make('待复核',data.cases.filter(c=>c.status==='待复核').length,'ClipboardList','orange','项')];
  if(page==='collection') {
    const tasks=taskRows(data).filter(t=>t.kind==='report'),submissions=data.submissions.filter(s=>tasks.some(t=>t.id===s.assignmentId));
    return [make('本校采集任务',tasks.length,'ClipboardList','blue','项'),make('已汇总任务',tasks.filter(t=>done(t.status)).length,'CircleCheck','green','项'),make('待审核记录',submissions.filter(s=>s.status==='待审核').length,'Hourglass','orange','条'),make('审核通过率',`${percent(submissions.filter(s=>s.status==='已通过').length,submissions.length)}%`,'PieChart','purple'),make('逾期未完成',tasks.filter(t=>overdue(t,data.today)).length,'TriangleAlert','red','项')];
  }
  if(page==='intervention') return [make('预警学生',data.cases.length,'Users','blue','人'),make('已结案',data.cases.filter(c=>c.status==='已结案').length,'CircleCheck','green','人'),make('逾期未结案',data.cases.filter(c=>overdue(c,data.today)).length,'Clock','orange','人'),make('待复核',data.cases.filter(c=>c.status==='待复核').length,'Hourglass','purple','人'),make('结案率',`${percent(data.cases.filter(c=>c.status==='已结案').length,data.cases.length)}%`,'ChartNoAxesColumn','red')];
  if(ctx.user.role==='student') {
    const pupil=data.pupils[0],records=data.growth;
    if(page==='archive')return [make('成长档案完整度',pupil?'100%':'—','FileText'),make('本学期成长记录',records.filter(r=>r.type!=='教师寄语').length,'CircleCheck','green','项'),make('成长徽章',pupil?6:0,'Star','purple','枚'),make('教师评语更新',records.filter(r=>r.type==='教师寄语').length,'FileText','orange','次'),make('互动记录',data.messages.length,'Users','red','条')];
    if(page==='academic')return [make('学科平均分',meanValues(numbers(pupil,'subjects')),'GraduationCap'),make('最高学科成绩',pupil?numbers(pupil,'subjects').filter(Number.isFinite).length?Math.max(...numbers(pupil,'subjects').filter(Number.isFinite)):'—':'—','Star','green','分'),make('进步学科数',pupil?numbers(pupil,'subjects').filter((v,i)=>Number.isFinite(v)&&Number.isFinite(numbers(pupil,'previousSubjects')[i])&&v>numbers(pupil,'previousSubjects')[i]).length:0,'ChartNoAxesColumn','purple','门'),make('优势学科',pupil?numbers(pupil,'subjects').filter(v=>v>=90).length:0,'Star','orange','门'),make('学习记录',records.filter(g=>/阅读|学习/.test(g.name+g.type)).length,'FileText','red','条')];
    if(page==='literacy')return [make('综合素养得分',meanValues(numbers(pupil)),'ChartNoAxesColumn'),make('优势维度',pupil?numbers(pupil).filter(v=>v>=85).length:0,'Star','green','项'),make('成长活动记录',records.filter(r=>r.type!=='教师寄语').length,'FileText','purple','次'),make('本月实践经历',records.filter(g=>g.type==='社会实践').length,'CircleCheck','orange','次'),make('素养平均变化',literacyChange(pupil),'ChartNoAxesColumn','orange')];
  }
  return data.metrics;
}
export function PageView({ctx}:{ctx:RoleContext}) {
  const page=ctx.page,role=ctx.user.role;
  if(!ctx.data.pupils.length&&['overview','workbench','archive','academic','literacy','students','analysis'].includes(page))return <p className="role-empty" role="status">当前筛选范围暂无监测样本，请调整筛选条件。</p>;
  if(role==='student') {switch(page){case 'overview':return <PersonalOverview ctx={ctx}/>;case 'archive':return <PersonalArchive ctx={ctx}/>;case 'academic':return <AcademicPage ctx={ctx}/>;case 'literacy':return <LiteracyPage ctx={ctx}/>;case 'tasks':return <TasksPage ctx={ctx}/>;case 'feedback':return <CommunicationPage ctx={ctx}/>;}}
  switch(page){case 'overview':return <SchoolOverview ctx={ctx}/>;case 'workbench':return <TeacherWorkbench ctx={ctx}/>;case 'collection':return <CollectionPage ctx={ctx}/>;case 'waves':return <WavesPage ctx={ctx}/>;case 'classes':return <ClassPage ctx={ctx}/>;case 'students':return <ArchivePage ctx={ctx}/>;case 'analysis':return <AnalysisPage ctx={ctx}/>;case 'intervention':return <InterventionPage ctx={ctx}/>;case 'reports':return <ReportsPage ctx={ctx}/>;case 'communication':return <CommunicationPage ctx={ctx}/>;case 'tasks':return <TasksPage ctx={ctx}/>;}
  return <p>页面不存在</p>;
}
