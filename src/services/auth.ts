export type RoleId = 'bureau' | 'school' | 'teacher' | 'student';
export interface UserIdentity {
  id: string; account: string; name: string; role: RoleId;
  regionId: string; schoolId?: string; classIds: string[]; studentId?: string;
  organization: string; avatar: string;
}
export const ROLE_LABELS: Record<RoleId, string> = { bureau: '教育局管理员', school: '学校管理员', teacher: '班主任/教师', student: '学生' };
export const DEMO_ACCOUNTS: UserIdentity[] = [
  {id:'u-bureau',account:'bureau_demo',name:'张建国',role:'bureau',regionId:'westlake',classIds:[],organization:'西湖区教育局',avatar:'/assets/avatar.png'},
  {id:'u-school',account:'school_demo',name:'张建国',role:'school',regionId:'westlake',schoolId:'school-0',classIds:[],organization:'杭州市西湖区实验学校',avatar:'/assets/avatar.png'},
  {id:'u-teacher',account:'teacher_demo',name:'王丽',role:'teacher',regionId:'westlake',schoolId:'school-0',classIds:['class-6'],organization:'高一（3）班 · 班主任',avatar:'/assets/teacher-avatar.png'},
  {id:'u-student',account:'student_demo',name:'李梓涵',role:'student',regionId:'westlake',schoolId:'school-0',classIds:['class-6'],studentId:'student-6-0',organization:'高一（3）班',avatar:'/assets/student-avatar.png'},
];
import { request, setCsrfToken } from './http.ts';
export interface AuthService { login(account: string, password: string, challengeId?:string, code?:string): Promise<UserIdentity>; restore(): UserIdentity | null; me():Promise<UserIdentity|null>; captcha():Promise<{challengeId:string;image:string}>; logout():Promise<void>|void; }
const SESSION_KEY = 'edumetrics.session.v1';
let active: UserIdentity | null = null;
export const auth: AuthService = {
  async login(account, password, challengeId, code) {
    if(typeof window!=='undefined') {
      const result=await request<{user:UserIdentity;csrfToken:string}>('/auth/login',{method:'POST',body:JSON.stringify({account,password,challengeId,code})});
      active=result.user;setCsrfToken(result.csrfToken);return result.user;
    }
    const user = DEMO_ACCOUNTS.find(u => u.account === account.trim());
    if (!user || password !== '123456') throw new Error('账号或密码错误，请检查后重试');
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(SESSION_KEY, JSON.stringify({account:user.account}));
    active = structuredClone(user);
    return structuredClone(active);
  },
  restore() {
    if(typeof window!=='undefined')return null;
    if (typeof sessionStorage !== 'undefined') {
      try {
        const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
        active = structuredClone(DEMO_ACCOUNTS.find(u => u.account === saved?.account) || null);
      } catch { active = null; sessionStorage.removeItem(SESSION_KEY); }
    }
    return active ? structuredClone(active) : null;
  },
  async me() {
    if(typeof window==='undefined')return this.restore();
    try {const result=await request<{user:UserIdentity;csrfToken:string}>('/auth/me');active=result.user;setCsrfToken(result.csrfToken);return result.user;}
    catch {active=null;setCsrfToken('');return null;}
  },
  async captcha() {if(typeof window==='undefined')return {challengeId:'',image:''};return request('/auth/captcha');},
  async logout() {
    if(typeof window!=='undefined')try {await request('/auth/logout',{method:'POST'});}catch { /* The local identity still clears. */ }
    active = null;setCsrfToken('');if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SESSION_KEY);
  },
};
export function currentUser() { return active ? structuredClone(active) : null; }
export function requireUser(roles?: RoleId[]) {
  if (!active) throw new Error('请先登录');
  if (roles && !roles.includes(active.role)) throw new Error('当前角色无权执行此操作');
  return structuredClone(active);
}
