import { lazy, Suspense, useEffect, useState } from "react";
import { auth } from "./services/auth";
import type { UserIdentity } from "./services/auth";
import { homeFor, resolveRoute, indicatorResultsHref, resultsParentFromHash } from "./roles/config";
import { Icon } from "./components/ui";
import Login from "./Login";
const SettingsWorkspace = lazy(() => import("./SettingsWorkspace"));
const LiveApp = lazy(() => import("./LiveApp"));
const BureauApp = lazy(() => import("./BureauApp"));
const Workspace = lazy(() => import("./roles/Workspace"));
export default function App() {
  const mode =
    new URLSearchParams(location.search).get("mode") === "live"
      ? "live"
      : "prototype";
  const [user, setUser] = useState<UserIdentity | null>(null);
  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState(() => location.hash);
  const [warning, setWarning] = useState("");
  useEffect(() => {
    let active = true;
    auth.me().then((identity) => {
      if (active) {
        setUser(identity);
        setReady(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const expired = () => {
      setUser(null);
      setWarning("");
      location.hash = "login";
    };
    addEventListener("edumetrics:session-expired", expired);
    return () => removeEventListener("edumetrics:session-expired", expired);
  }, []);
  useEffect(() => {
    let acceptedHash = location.hash;
    const handle = () => {
      const next = location.hash;
      if (next === acceptedHash) return;
      const navigation = new CustomEvent('edumetrics:before-route', {cancelable:true, detail:{hash:next}});
      if (!window.dispatchEvent(navigation)) {
        history.replaceState(history.state, '', `${location.pathname}${location.search}${acceptedHash}`);
        return;
      }
      acceptedHash = next;
      setRoute(next);
    };
    addEventListener("hashchange", handle);
    return () => removeEventListener("hashchange", handle);
  }, []);
  useEffect(() => {
    if (!ready) return;
    if (!user) {
      if (location.hash !== "#login") location.hash = "login";
      return;
    }
    const result = resolveRoute(route, user.role, mode);
    const suffix =
      !result.denied && route.includes("?")
        ? route.slice(route.indexOf("?"))
        : "";
    const next = result.page === "indicator-results"
      ? indicatorResultsHref(user.role, Object.fromEntries(new URLSearchParams(suffix.slice(1))), resultsParentFromHash(user.role, route))
      : `#${user.role}/${result.page}${suffix}`;
    if (result.denied) setWarning("该页面不属于当前角色，已返回首页");
    if (location.hash !== next) location.hash = next;
  }, [ready, user, route, mode]);
  const logout = () => {
    void Promise.resolve(auth.logout()).then(() => {
      setUser(null);
      setWarning("");
      location.hash = "login";
    });
  };
  const login = (next: UserIdentity) => {
    setUser(next);
    setWarning("");
    location.hash = `${next.role}/${homeFor(next.role, mode)}`;
  };
  if (!ready)
    return (
      <div className="loading">
        <span />
        正在验证登录状态…
      </div>
    );
  if (!user) return <Login onLogin={login} />;
  const page = resolveRoute(route, user.role, mode).page;
  return (
    <Suspense
      fallback={
        <div className="loading">
          <span />
          正在加载工作空间…
        </div>
      }
    >
      {warning && (
        <div className="route-warning" role="status">
          {warning}
          <button aria-label="关闭提示" onClick={() => setWarning("")}>
            <Icon name="X" size={16} />
          </button>
        </div>
      )}
      {["settings", "waves", "indicators", "indicator-results", "collection"].includes(
        page,
      ) || (user.role === "student" && ["overview", "academic", "tasks", "feedback", "archive", "literacy"].includes(page)) || (["workbench", "classes", "students", "analysis", "intervention", "communication", "tasks"].includes(page) && user.role === "teacher") || (page === "overview" && user.role === "school") || (["classes", "reports"].includes(page) && user.role === "school") || (["students", "analysis", "intervention"].includes(page) && ["bureau", "school"].includes(user.role)) || (["dashboard", "students", "analysis", "intervention", "governance"].includes(page) && user.role === "bureau") ? (
        <SettingsWorkspace
          page={
            page as "academic" | "feedback" | "archive" | "literacy" | "settings" | "waves" | "indicators" | "indicator-results" | "collection" | "dashboard" | "students" | "analysis" | "intervention" | "governance" | "overview" | "classes" | "reports" | "workbench" | "communication" | "tasks"
          }
          key={user.id}
          user={user}
          mode={mode}
          onLogout={logout}
          onUserChange={setUser}
        />
      ) : mode === "live" ? (
        <LiveApp key={user.id} user={user} page={page} onLogout={logout} />
      ) : user.role === "bureau" ? (
        <BureauApp key={user.id} onLogout={logout} />
      ) : (
        <Workspace key={user.id} user={user} page={page} onLogout={logout} />
      )}
    </Suspense>
  );
}
