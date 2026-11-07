import { useEffect, useState } from "react";
import { Icon } from "./components/ui";
import type { UserIdentity } from "./services/auth";
import { ROLE_LABELS } from "./services/auth";
import { liveRolePages, rolePages, resultsParentFromHash } from "./roles/config";
import AssessmentTabs from './components/AssessmentTabs';
import TeacherTasks from './pages/TeacherTasks';
import TeacherCommunication from './pages/TeacherCommunication';
import StudentPortal from "./pages/StudentPortal";
import Settings from "./pages/Settings";
import IndicatorManagement from "./pages/IndicatorManagement";
import IndicatorResults from "./pages/IndicatorResults";
import CollectionManagement from "./pages/CollectionManagement";
import BureauDashboard from "./pages/BureauDashboard";
import DataGovernance from "./pages/DataGovernance";
import InterventionFeedback from "./pages/InterventionFeedback";
import AnalysisEvaluation from "./pages/AnalysisEvaluation";
import SchoolIntervention from "./pages/SchoolIntervention";
import SchoolAnalysisEvaluation from "./pages/SchoolAnalysisEvaluation";
import StudentArchives from "./pages/StudentArchives";
import TeacherWorkbench from "./pages/TeacherWorkbench";
import TeacherClasses from "./pages/TeacherClasses";
import SchoolReports from "./pages/SchoolReports";
import SchoolOverview from "./pages/SchoolOverview";
import SchoolClassMonitoring from "./pages/SchoolClassMonitoring";
import WaveManagement from "./pages/WaveManagement";

export default function SettingsWorkspace({
  user,
  mode,
  page = "settings",
  onLogout,
  onUserChange,
}: {
  user: UserIdentity;
  mode: "prototype" | "live";
  page?: "academic" | "feedback" | "archive" | "literacy" | "settings" | "waves" | "indicators" | "indicator-results" | "collection" | "dashboard" | "students" | "analysis" | "intervention" | "governance" | "overview" | "classes" | "reports" | "workbench" | "communication" | "tasks";
  onLogout: () => void;
  onUserChange: (user: UserIdentity) => void;
}) {
  const [accountOpen, setAccountOpen] = useState(false);
  const [archiveSearch, setArchiveSearch] = useState("");
  useEffect(() => {
    const clear = () => setArchiveSearch("");
    window.addEventListener("edumetrics:dashboard-search-reset", clear);
    return () => window.removeEventListener("edumetrics:dashboard-search-reset", clear);
  }, []);
  const pages = (mode === "live" ? liveRolePages : rolePages)[user.role];
  const activePage = page === "indicator-results" ? resultsParentFromHash(user.role, location.hash) : page;
  return (
    <div className={`app role-app role-${user.role} settings-workspace ${user.role === "student" ? "student-portal-shell" : page === "overview" ? "dashboard-shell school-overview-shell" : page === "classes" ? "school-class-shell" : page === "dashboard" ? "dashboard-shell" : page === "students" ? "archive-workspace" : page === "analysis" ? "analysis-workspace" : page === "intervention" ? "intervention-shell" : page === "governance" ? "governance-shell" : ""}`}>
      <header className="app-header">
        <a className="brand" href={`#${user.role}/${pages[0].id}`}>
          <img src="/assets/brand/product-logo.png" alt="平台标志" />
          <span>学生核心素养发展监测平台</span>
        </a>
        <div className="header-role">
          <span>当前角色：</span>
          <b>{ROLE_LABELS[user.role]}</b>
        </div>
        {(user.role === "student" || ["workbench", "overview", "classes", "dashboard", "students", "analysis", "intervention", "governance"].includes(page)) && <div className="archive-region"><Icon name="MapPin" size={19}/><b>{user.organization}</b></div>}
        <div className="header-spacer" />
        {page === "workbench" && <form className="archive-header-search" onSubmit={e=>{e.preventDefault();dispatchEvent(new CustomEvent("edumetrics:teacher-search",{detail:archiveSearch}));}}><Icon name="Search" size={17}/><input aria-label="全局搜索关注学生" placeholder="搜索关注学生姓名或学号…" value={archiveSearch} onChange={e=>setArchiveSearch(e.target.value)}/><button aria-label="全局搜索" type="submit"><Icon name="ArrowRight" size={15}/></button></form>}
        {user.role !== "student" && ["overview", "classes", "dashboard", "students", "analysis", "intervention", "governance"].includes(page) && <form className="archive-header-search" onSubmit={e=>{e.preventDefault();dispatchEvent(new CustomEvent(page === "overview" ? "edumetrics:school-search" : page === "classes" ? (user.role === "teacher" ? "edumetrics:teacher-class-search" : "edumetrics:school-class-search") : page === "dashboard" ? "edumetrics:dashboard-search" : page === "governance" ? "edumetrics:governance-search" : page === "analysis" ? (["school","teacher"].includes(user.role) ? "edumetrics:school-analysis-search" : "edumetrics:analysis-search") : page === "intervention" ? "edumetrics:intervention-search" : "edumetrics:archive-search",{detail:archiveSearch}));}}><Icon name="Search" size={17}/><input aria-label={page === "overview" || (page === "classes" && user.role !== "teacher") || (page === "analysis" && ["school","teacher"].includes(user.role)) ? "全局搜索班级" : page === "governance" ? "全局搜索质量问题" : page === "intervention" ? "全局搜索预警对象" : ["dashboard","analysis"].includes(page) ? "全局搜索学校" : "全局搜索学生"} placeholder={page === "overview" || (page === "classes" && user.role !== "teacher") || (page === "analysis" && ["school","teacher"].includes(user.role)) ? (user.role === "teacher" ? "搜索负责班级…" : "搜索本校班级…") : page === "governance" ? "搜索对象、字段或问题…" : page === "intervention" ? (["school","teacher"].includes(user.role) ? "搜索学生姓名或学号…" : "搜索预警对象或学校…") : ["dashboard","analysis"].includes(page) ? "搜索学校名称…" : "搜索学生姓名或学号…"} value={archiveSearch} onChange={e=>setArchiveSearch(e.target.value)}/><button aria-label="全局搜索" type="submit"><Icon name="ArrowRight" size={15}/></button></form>}
        <div className="account">
          <button
            onClick={() => setAccountOpen((v) => !v)}
            aria-expanded={accountOpen}
          >
            <img src={user.avatar} alt="" />
            <span>
              <b>{user.name}</b>
              <small>{user.organization}</small>
            </span>
            <Icon name="ChevronDown" size={16} />
          </button>
          {accountOpen && (
            <div className="header-popover">
              <h3>{user.name}</h3>
              <p>{ROLE_LABELS[user.role]}</p>
              <button onClick={onLogout}>
                <Icon name="LogOut" />
                退出登录
              </button>
            </div>
          )}
        </div>
      </header>
      <aside className="sidebar" aria-label="主导航">
        <nav>
          {pages.map((item) => (
            <a
              key={item.id}
              href={`#${user.role}/${item.id}`}
              className={item.id === activePage ? "active" : ""}
              aria-current={item.id === activePage ? "page" : undefined}
            >
              <Icon name={item.icon} size={24} />
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
      </aside>
      <main>
        {user.role === "teacher" && page === "students" && <AssessmentTabs role="teacher" parent="students" />}
        {user.role === "student" && page !== "indicator-results" ? (
          <StudentPortal key={page} page={page} user={user} />
        ) : page === "workbench" ? (
          <TeacherWorkbench />
        ) : page === "reports" ? (
          <SchoolReports />
        ) : page === "overview" ? (
          <SchoolOverview />
        ) : page === "classes" ? (
          user.role === "teacher" ? <TeacherClasses /> : <SchoolClassMonitoring />
        ) : page === "dashboard" ? (
          <BureauDashboard />
        ) : page === "governance" ? (
          <DataGovernance />
        ) : page === "intervention" ? (
          ["school","teacher"].includes(user.role) ? <SchoolIntervention teacher={user.role === "teacher"} /> : <InterventionFeedback />
        ) : page === "analysis" ? (
          ["school","teacher"].includes(user.role) ? <SchoolAnalysisEvaluation teacher={user.role === "teacher"} /> : <AnalysisEvaluation />
        ) : page === "students" ? (
          <StudentArchives userRole={user.role} />
        ) : page === "tasks" ? (
          <TeacherTasks />
        ) : page === "communication" ? (
          <TeacherCommunication user={user} />
        ) : page === "collection" ? (
          <CollectionManagement user={user} />
        ) : page === "indicators" ? (
          <IndicatorManagement user={user} />
        ) : page === "indicator-results" ? (
          <IndicatorResults key={location.hash} user={user} />
        ) : page === "waves" ? (
          <WaveManagement user={user} />
        ) : (
          <Settings
            user={user}
            onLogout={onLogout}
            onUserChange={onUserChange}
          />
        )}
      </main>
    </div>
  );
}
