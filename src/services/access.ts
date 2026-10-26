import type { RecordRow } from '../data/mock.ts';
import { requireUser } from './auth.ts';
import type { UserIdentity } from './auth.ts';
export function inScope(row:RecordRow,user:UserIdentity) {
  if(row.regionId!==user.regionId) return false;
  if(user.role==='bureau') return true;
  if(row.schoolId!==user.schoolId) return false;
  if(user.role==='school') return true;
  if(user.role==='teacher') return user.classIds.includes(String(row.classId));
  return row.studentId===user.studentId || row.id===user.studentId;
}
export function assertScope(row:RecordRow) {
  if(!inScope(row,requireUser())) throw new Error('无权访问此范围的数据');
}
