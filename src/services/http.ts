let csrfToken = '';
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export function setCsrfToken(value: string) { csrfToken = value; }
export type Page<T> = {items:T[];total:number;page:number;size:number};
export function params(values:Record<string,string|number|undefined>) {
  const query = new URLSearchParams();
  for (const [key,value] of Object.entries(values)) if(value!==undefined&&value!=='')query.set(key,String(value));
  return query.toString();
}
export async function request<T>(path:string,options:RequestInit={}):Promise<T> {
  const headers = new Headers(options.headers);
  if(options.body && !(options.body instanceof FormData))headers.set('Content-Type','application/json');
  if(options.method && !['GET','HEAD'].includes(options.method.toUpperCase()) && csrfToken)headers.set('X-CSRF-Token',csrfToken);
  let response:Response;
  try {response=await fetch(`/api/v1${path}`,{...options,credentials:'same-origin',headers});}
  catch {throw new Error('无法连接服务器，请检查网络或后端服务');}
  if(!response.ok){
    const payload=await response.json().catch(()=>null);
    const detail=payload?.detail;
    if(response.status===401&&typeof window!=='undefined')window.dispatchEvent(new Event('edumetrics:session-expired'));
    if(Array.isArray(detail)){const labels:Record<string,string>={account:'账号',name:'姓名',password:'密码',role:'角色',schoolId:'学校',classIds:'负责班级',studentId:'关联学生',expectedVersion:'数据版本'};throw new HttpError(response.status,detail.map((item:{loc?:string[];msg?:string})=>`${labels[item.loc?.at(-1)||'']||item.loc?.at(-1)||'输入'}：${item.msg||'请检查输入'}`).join('；'));}
    throw new HttpError(response.status,typeof detail==='string'?detail:typeof detail?.message==='string'?detail.message:`请求失败（${response.status}）`);
  }
  return response.json() as Promise<T>;
}
export async function download(path:string,filename:string) {
  const response=await fetch(`/api/v1${path}`,{credentials:'same-origin'});
  if(!response.ok)throw new Error(`导出失败（${response.status}）`);
  const url=URL.createObjectURL(await response.blob());
  const link=document.createElement('a');link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
