import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { auth } from './services/auth';
import type { UserIdentity } from './services/auth';
import { Icon } from './components/ui';
import RoleModal from './roles/Modal';
import './login.css';

const PREFERENCE_KEY = 'edumetrics.login-pref.v1';
const englishName = 'Student Core Competency Development Monitoring Platform';
const information: Record<string, string[]> = {
  '平台介绍': ['学生核心素养发展监测平台连接教育局、学校、教师与学生，汇聚成长记录、分析评价与教育支持。', '教育局关注区域，学校关注年级与班级，教师关注所负责学生，学生查看自己的成长。'],
  '功能特色': ['成长监测：汇聚学生档案、学业表现与综合素养。', '数据分析：按相同筛选范围计算统计、比较与报告。', '智能评价：结合数据变化发现进步与需要关注的方面。'],
  '使用指南': ['使用管理员分配的账号和密码登录。访问范围由账号所属区域、学校、班级或学生身份确定。'],
  '忘记密码？': ['请联系本校或区域系统管理员重置密码。'],
  '帮助中心': ['登录后从左侧菜单进入已开放的业务页面。验证码由服务端生成，失效后可点击刷新。'],
  '隐私政策': ['账号、学生档案和业务记录保存在系统数据库中，访问受角色与数据范围限制。', '浏览器只保留登录账号偏好，不保存密码；正式部署需提供本单位适用的完整隐私政策。'],
  '技术支持': ['请联系本单位系统管理员。'],
};
function readPreference() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCE_KEY) || 'null');
    return saved?.remember && typeof saved.account==='string' ? {account: saved.account, remember: true} : null;
  } catch { return null; }
}

export default function Login({onLogin}: {onLogin: (user: UserIdentity) => void}) {
  const [preference] = useState(readPreference);
  const [account, setAccount] = useState(preference?.account || (import.meta.env.DEV ? 'bureau_demo' : ''));
  const [password, setPassword] = useState(import.meta.env.DEV && (!preference || preference.account === 'bureau_demo') ? 'DemoPass123!' : '');
  const [remember, setRemember] = useState(Boolean(preference));
  const [visible, setVisible] = useState(false);
  const [challenge, setChallenge] = useState<{challengeId:string;image:string}|null>(null);
  const [verification, setVerification] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState('');
  const refreshCaptcha=async()=>{try {setChallenge(await auth.captcha());setVerification('');}catch(err){setError(err instanceof Error?err.message:'验证码加载失败');}};
  useEffect(()=>{void refreshCaptcha();},[]);
  return <div className="entry-page">
    <header className="entry-header">
      <img className="entry-header-logo" src="/assets/brand/product-logo.png" alt="平台标志" />
      <div className="entry-header-brand"><strong>学生核心素养发展监测平台</strong><span>{englishName}</span></div>
      <nav aria-label="平台信息">{['平台介绍','功能特色','使用指南'].map(title => <button key={title} onClick={() => setHelp(title)}>{title}</button>)}</nav>
    </header>
    <main className="entry-main">
      <div className="entry-scenery" aria-hidden="true">
        <img className="entry-campus" src="/assets/login/campus-full-background.webp" alt="" />
      </div>
      <section className="entry-intro" aria-label="平台特色">
        <h1>让数据看见成长，让评价促进发展</h1>
        <p>以数据驱动的综合评价，助力每一位学生发现更好的自己</p>
        <div className="entry-features">{[
          {image:'growth',title:'成长监测',description:'多维数据，全程记录'},
          {image:'analysis',title:'数据分析',description:'科学分析，精准洞察'},
          {image:'evaluation',title:'智能评价',description:'多元评价，个性发展'},
        ].map(item => <button key={item.title} onClick={() => setHelp('功能特色')}><img src={`/assets/login/${item.image}.png`} alt=""/><span><b>{item.title}</b><small>{item.description}</small></span></button>)}</div>
      </section>
      <section className="entry-card" aria-label="登录">
        <div className="entry-card-brand"><img src="/assets/brand/product-logo.png" alt=""/><h2>学生核心素养发展监测平台</h2><p>{englishName}</p></div>
        <form className="entry-form" onSubmit={async event => {
          event.preventDefault(); setError(''); setNotice('');
          if(!challenge){setError('验证码尚未加载');return;}
          setBusy(true);
          try {
            const user = await auth.login(account, password, challenge.challengeId, verification);
            try {
              if (remember) localStorage.setItem(PREFERENCE_KEY, JSON.stringify({account:user.account,remember:true}));
              else localStorage.removeItem(PREFERENCE_KEY);
            } catch { /* Preference storage must not prevent an authenticated session. */ }
            onLogin(user);
          } catch (reason) {setError(reason instanceof Error ? reason.message : '登录失败，请重试'); setBusy(false);void refreshCaptcha();}
        }}>
          <div className="entry-field"><label htmlFor="entry-account">账号/手机号</label><div className="entry-input"><Icon name="User" size={21}/><input id="entry-account" name="account" autoComplete="username" placeholder="请输入账号" required value={account} disabled={busy} onChange={event => {setAccount(event.target.value);setError('');setNotice('');}} /></div></div>
          <div className="entry-field"><label htmlFor="entry-password">密码</label><div className="entry-input"><Icon name="Lock" size={21}/><input id="entry-password" name="password" autoComplete="current-password" type={visible ? 'text' : 'password'} placeholder="请输入密码" required value={password} disabled={busy} onChange={event => {setPassword(event.target.value);setError('');setNotice('');}}/><button type="button" aria-label={visible?'隐藏密码':'显示密码'} aria-pressed={visible} onClick={() => setVisible(value => !value)}>{visible?<Eye size={21}/>:<EyeOff size={21}/>}</button></div></div>
          <div className="entry-field entry-verification"><label htmlFor="entry-verification">验证码</label><div className="entry-verification-row"><div className="entry-input"><Icon name="ShieldCheck" size={21}/><input id="entry-verification" name="verification" autoComplete="off" placeholder="请输入验证码" required maxLength={5} value={verification} disabled={busy} onChange={event => {setVerification(event.target.value);setError('');setNotice('');}}/></div>{challenge?<img className="entry-captcha" src={challenge.image} alt="验证码图片"/>:<span className="entry-captcha">加载中</span>}<button className="entry-refresh" type="button" aria-label="刷新验证码" disabled={busy} onClick={()=>{void refreshCaptcha();setError('');}}><Icon name="RefreshCw" size={23}/></button></div></div>
          <div className="entry-options"><label><input type="checkbox" checked={remember} disabled={busy} onChange={event => setRemember(event.target.checked)}/>记住账号</label><button type="button" onClick={() => setHelp('忘记密码？')}>忘记密码？</button></div>
          {error && <p className="entry-error" role="alert"><Icon name="Info" size={16}/>{error}</p>}
          <button className="entry-submit" type="submit" disabled={busy}>{busy?'登录中…':'登录系统'}</button>
          <p className="entry-notice" role="status">{notice}</p>
        </form>
        <nav className="entry-support" aria-label="登录帮助">{['帮助中心','隐私政策','技术支持'].map(title => <button key={title} onClick={() => setHelp(title)}>{title}</button>)}</nav>
      </section>
      <footer>© 2026 Student Core Competency Development Monitoring Platform 版权所有</footer>
    </main>
    {help && <RoleModal spec={{title:help,content:<div className="entry-help">{information[help]?.map(text => <p key={text}>{text}</p>)}</div>}} onClose={() => setHelp('')} onSuccess={() => setHelp('')}/>}
  </div>;
}
