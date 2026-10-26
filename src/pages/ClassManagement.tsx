import {HttpError} from '../services/http';
import {useState} from 'react';
import type {FormEvent} from 'react';
import {Button} from '../components/ui';
import {Ring} from '../roles/Charts';
import {Dialog,Pager,RemoteState,useRemote} from './Settings';
import {classManagement as api} from '../services/class-management';
import type {ClassManagement,ManagementAction,ManagementSave,Seating} from '../services/class-management';
import '../class-management.css';

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const labels={profile:'班级资料',groups:'学习分组',seats:'座位编排',history:'变更记录'};
const errorText=(e:unknown)=>e instanceof Error?e.message:'保存失败，请重试';

export function GroupDistribution({data}:{data:ClassManagement}){
 const grouped=data.groups.reduce((sum,g)=>sum+g.studentIds.length,0),unassigned=data.students.length-grouped;
 if(!data.students.length)return <p className="cm-empty">当前班级暂无学生</p>;
 return <div className="cm-group-distribution"><Ring values={[...data.groups.map(g=>g.studentIds.length),unassigned]} labels={[...data.groups.map(g=>g.name),'未分组']} center={`${data.students.length}人`} caption={`${data.groups.length} 个小组`}/></div>;
}

export function SeatGrid({seats,students,compact=false}:{seats:Seating;students:ClassManagement['students'];compact?:boolean}){
 const byPosition=new Map(seats.assignments.map(a=>[`${a.row}/${a.column}`,a.studentId]));
 const byStudent=new Map(students.map(s=>[s.id,s]));
 return <div className={`cm-seat-map ${compact?'compact':''}`}><div className="cm-platform">讲台</div><div className="cm-seat-scroll"><div className="cm-seat-grid" style={{gridTemplateColumns:`repeat(${seats.columns},minmax(${compact?25:65}px,1fr))`}}>
 {Array.from({length:seats.rows*seats.columns},(_,index)=>{const row=Math.floor(index/seats.columns)+1,column=index%seats.columns+1;const s=byStudent.get(byPosition.get(`${row}/${column}`)||'');return <div className={`cm-seat ${!s?'empty':s.risk==='正常'?'normal':'attention'}`} key={index} title={`${row}排${column}座 · ${s?`${s.name}（${s.studentNo}）`:'空座'}`} aria-label={`${index+1}号座位 ${s?.name||'空座'}`}><b>{index+1}</b>{!compact&&<span>{s?.name||'空座'}</span>}</div>;})}
 </div></div></div>;
}

export function SeatingOverview({data}:{data:ClassManagement}){
 if(!data.seats.rows)return <p className="cm-empty">尚未安排座位<br/><small>点击“编辑座位”设置排数与学生位置</small></p>;
 return <><SeatGrid seats={data.seats} students={data.students} compact/><small className="cm-seat-summary">已安排 {data.seats.assignments.length} 人 · 未安排 {data.students.length-data.seats.assignments.length} 人</small></>;
}

export default function ClassManagementDialog({data,action,onClose,onSaved}:{data:ClassManagement;action:ManagementAction|'history';onClose:()=>void;onSaved:()=>void}){
 const [base,setBase]=useState(data),[profile,setProfile]=useState(()=>structuredClone(data.profile)),[groups,setGroups]=useState(()=>structuredClone(data.groups)),[seats,setSeats]=useState<Seating>(()=>data.seats.rows?structuredClone(data.seats):{rows:6,columns:8,assignments:[]});
 const [reason,setReason]=useState(''),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[latest,setLatest]=useState<ClassManagement|null>(null),[pending,setPending]=useState<ManagementSave|null>(null),[search,setSearch]=useState(''),[checked,setChecked]=useState<string[]>([]),[target,setTarget]=useState('');
 const mark=()=>{setDirty(true);setPending(null);setError('');};
 const close=()=>{if(!dirty||window.confirm('修改尚未保存，确定放弃本次填写？'))onClose();};
 const students=base.students.filter(s=>!search||`${s.name} ${s.studentNo}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
 const groupOf=new Map(groups.flatMap(g=>g.studentIds.map(id=>[id,g.id] as const)));
 const assignGroup=(ids:string[],groupId:string)=>{const selected=new Set(ids);setGroups(gs=>gs.map(g=>({...g,studentIds:[...g.studentIds.filter(s=>!selected.has(s)),...(g.id===groupId?ids:[])]})));mark();};
 const adopt=()=>{
  if(!latest)return;
  const ids=new Set(latest.students.map(s=>s.id));
  setGroups(gs=>gs.map(g=>({...g,studentIds:g.studentIds.filter(s=>ids.has(s))})));
  setSeats(s=>({...s,assignments:s.assignments.filter(a=>ids.has(a.studentId))}));
  setBase(latest);setLatest(null);setChecked([]);setPending(null);setError('已合并最新名册并保留本次修改，请核对后重新保存。');
 };
 async function submit(e:FormEvent){
  e.preventDefault();if(action==='history'||busy||latest)return;
  if(!reason.trim()){setError('请填写变更说明。');return;}
  if(action==='groups'&&(groups.some(g=>!g.name.trim())||new Set(groups.map(g=>g.name.trim().toLocaleLowerCase())).size!==groups.length)){setError('小组名称不能为空或重复。');return;}
  const payload:ManagementSave=pending||{expectedVersion:base.version,rosterToken:base.rosterToken,requestId:crypto.randomUUID(),reason,...(action==='profile'?{profile}:action==='groups'?{groups}:{seats})};
  setBusy(true);setError('');setPending(payload);
  try{await api.save(base.classId,action,payload);onSaved();}
  catch(e){if(e instanceof HttpError&&e.status<500)setPending(null);setError(errorText(e)+'；本次修改已保留。');try{const current=await api.get(base.classId);if(current.version!==base.version||current.rosterToken!==base.rosterToken)setLatest(current);}catch{/* The original error and draft remain visible; same request can be retried. */}}
  finally{setBusy(false);}
 }
 return <Dialog title={`${data.className} · ${labels[action]}`} busy={busy} onClose={close}><div className="cm-dialog">
 {action==='history'?<ChangeHistory classId={data.classId}/>:<form onSubmit={submit}>
  <p className="cm-note">由当前负责教师共同维护 · 当前版本 {base.version} · 与测评波次无关</p>
  {error&&<p className="settings-error" role="alert">{error}</p>}
  {latest&&<section className="cm-conflict"><b>服务器最新版本 {latest.version} · 当前名册 {latest.students.length} 人</b><p>请核对下方最新内容。合并将保留你的当前编辑，移除调离学生，新增学生暂不分组或安排座位。</p><details><summary>查看服务器最新内容</summary>{action==='profile'?<p className="cm-text">建班日期：{latest.profile.foundedOn||'未登记'}<br/>口号：{latest.profile.motto||'未登记'}<br/>简介：{latest.profile.description||'未登记'}</p>:action==='groups'?latest.groups.map(g=><p key={g.id}>{g.name}：{g.studentIds.map(id=>latest.students.find(s=>s.id===id)?.name||'').join('、')||'暂无成员'}</p>):<SeatGrid seats={latest.seats.rows?latest.seats:{rows:1,columns:1,assignments:[]}} students={latest.students}/>}</details><div className="cm-actions"><Button small disabled={busy} onClick={adopt}>保留我的修改并合并最新名册</Button>{pending&&<Button small disabled={busy} onClick={()=>{setLatest(null);setError('再次点击保存，将重试原提交；已成功保存的请求不会重复写入。');}}>重试原提交</Button>}</div></section>}
  <fieldset disabled={busy}>
  {action==='profile'&&<><p className="cm-muted">名称、学段、年级和负责关系由学校名册管理。</p><label>建班日期<input aria-label="建班日期" type="date" max={today()} value={profile.foundedOn||''} onChange={e=>{setProfile({...profile,foundedOn:e.target.value||null});mark();}}/></label><label>班级口号<input aria-label="班级口号" maxLength={100} value={profile.motto} onChange={e=>{setProfile({...profile,motto:e.target.value});mark();}}/></label><label>班级简介<textarea aria-label="班级简介" rows={5} maxLength={1000} value={profile.description} onChange={e=>{setProfile({...profile,description:e.target.value});mark();}}/></label><small>{profile.description.length} / 1000 字；清空后显示未登记</small></>}
  {action==='groups'&&<><div className="cm-toolbar"><span>{groups.length} / 20 个小组 · 未分组 {base.students.length-groupOf.size} 人</span><Button small disabled={groups.length>=20} onClick={()=>{setGroups(gs=>[...gs,{id:crypto.randomUUID(),name:'',studentIds:[]}]);mark();}}>新增小组</Button></div><div className="cm-groups">{groups.map((g,index)=><div key={g.id}><input aria-label={`第${index+1}组名称`} placeholder="填写小组名称" maxLength={30} value={g.name} onChange={e=>{setGroups(gs=>gs.map(item=>item.id===g.id?{...item,name:e.target.value}:item));mark();}}/><span>{g.studentIds.length} 人</span><Button small onClick={()=>{if(g.studentIds.length&&!window.confirm(`删除“${g.name||'未命名小组'}”后，${g.studentIds.length}名成员将回到未分组。确定继续？`))return;setGroups(gs=>gs.filter(item=>item.id!==g.id));if(target===g.id)setTarget('');mark();}}>删除小组</Button></div>)}</div>
  <div className="cm-toolbar"><label className="cm-search">搜索学生<input aria-label="分组搜索学生" value={search} onChange={e=>setSearch(e.target.value)} placeholder="姓名或学号"/></label><label>批量分配至<select aria-label="批量分配至" value={target} onChange={e=>setTarget(e.target.value)}><option value="">未分组</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name||'未命名小组'}</option>)}</select></label><Button small disabled={!checked.length} onClick={()=>{assignGroup(checked,target);setChecked([]);}}>应用到已选 {checked.length} 人</Button></div>
  <div className="cm-table-scroll"><table><thead><tr><th><input type="checkbox" aria-label="选择当前搜索全部学生" checked={students.length>0&&students.every(s=>checked.includes(s.id))} onChange={e=>setChecked(e.target.checked?[...new Set([...checked,...students.map(s=>s.id)])]:checked.filter(id=>!students.some(s=>s.id===id)))}/></th><th>姓名 / 学号</th><th>学习小组</th></tr></thead><tbody>{students.map(s=><tr key={s.id}><td><input type="checkbox" aria-label={`选择${s.name}`} checked={checked.includes(s.id)} onChange={e=>setChecked(ids=>e.target.checked?[...ids,s.id]:ids.filter(id=>id!==s.id))}/></td><td>{s.name}<small>{s.studentNo}</small></td><td><select aria-label={`${s.name}的学习小组`} value={groupOf.get(s.id)||''} onChange={e=>assignGroup([s.id],e.target.value)}><option value="">未分组</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name||'未命名小组'}</option>)}</select></td></tr>)}</tbody></table>{!students.length&&<p className="cm-empty">暂无符合条件的学生</p>}</div></>}
  {action==='seats'&&<><div className="cm-toolbar">{(['rows','columns'] as const).map(key=><label key={key}>{key==='rows'?'排数':'每排列数'}<select aria-label={key==='rows'?'座位排数':'每排列数'} value={seats[key]} onChange={e=>{const value=Number(e.target.value);const removed=seats.assignments.filter(a=>(key==='rows'?a.row:a.column)>value);if(removed.length&&!window.confirm(`缩小布局将清除${removed.length}名学生的座位，确定继续？`))return;setSeats(s=>({...s,[key]:value,assignments:s.assignments.filter(a=>(key==='rows'?a.row:a.column)<=value)}));mark();}}>{Array.from({length:12},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label>)}<span>已安排 {seats.assignments.length} / {base.students.length} 人</span><Button small disabled={!seats.assignments.length} onClick={()=>{if(window.confirm('确定清空全部座位安排？保存后生效。')){setSeats(s=>({...s,assignments:[]}));mark();}}}>清空全部座位</Button></div>
  <SeatGrid seats={seats} students={base.students}/><p className="cm-muted">按讲台方向从左至右编号。已占用座位需先清空再安排其他学生。</p><label className="cm-search">搜索学生<input aria-label="座位搜索学生" value={search} onChange={e=>setSearch(e.target.value)} placeholder="姓名或学号"/></label><div className="cm-table-scroll"><table><thead><tr><th>姓名 / 学号</th><th>座位</th></tr></thead><tbody>{students.map(s=>{const assigned=seats.assignments.find(a=>a.studentId===s.id);return <tr key={s.id}><td>{s.name}<small>{s.studentNo}</small></td><td><select aria-label={`${s.name}的座位`} value={assigned?`${assigned.row}/${assigned.column}`:''} onChange={e=>{const [row,column]=e.target.value.split('/').map(Number);setSeats(v=>({...v,assignments:[...v.assignments.filter(a=>a.studentId!==s.id),...(e.target.value?[{studentId:s.id,row,column}]:[])]}));mark();}}><option value="">未安排</option>{Array.from({length:seats.rows*seats.columns},(_,i)=>{const row=Math.floor(i/seats.columns)+1,column=i%seats.columns+1;const used=seats.assignments.some(a=>a.row===row&&a.column===column&&a.studentId!==s.id);return <option key={i} value={`${row}/${column}`} disabled={used}>{i+1}号 · {row}排{column}座{used?'（已占用）':''}</option>;})}</select></td></tr>;})}</tbody></table>{!students.length&&<p className="cm-empty">暂无符合条件的学生</p>}</div></>}
  <label>变更说明<textarea aria-label="变更说明" required rows={2} maxLength={300} value={reason} onChange={e=>{setReason(e.target.value);mark();}} placeholder="说明本次调整原因，保存后留存审计"/></label>
  </fieldset><div className="cm-footer"><Button disabled={busy} onClick={close}>取消</Button><Button primary type="submit" disabled={busy||!!latest}>{busy?'正在保存…':'保存修改'}</Button></div>
 </form>}
 </div></Dialog>;
}

function ChangeHistory({classId}:{classId:string}){
 const [page,setPage]=useState(1),remote=useRemote(()=>api.events(classId,page),`${classId}/${page}`);
 return <><p className="cm-muted">按保存版本倒序展示操作人与说明，历史名册和配置快照不在此公开。</p><RemoteState remote={remote}>{remote.data?.items.map(e=><article className="cm-event" key={e.id}><b>版本 {e.version} · {labels[e.action]}</b><small>{e.actor} · {new Date(e.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</small><p className="cm-text">{e.reason}</p></article>)}{remote.data?.total===0&&<p className="cm-empty">暂无变更记录</p>}</RemoteState>{remote.data&&<Pager page={page} size={10} total={remote.data.total} onChange={setPage}/>}</>;
}
