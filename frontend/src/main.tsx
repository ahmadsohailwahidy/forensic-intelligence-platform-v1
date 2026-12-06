import { StrictMode, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Camera, ChevronRight, CircleUserRound, FileBarChart2, FlaskConical, GitCompareArrows,
  History as HistoryIcon, LayoutDashboard, LibraryBig, LockKeyhole, LogOut, Menu, ScanLine,
  Settings2, ShieldCheck, X, type LucideIcon,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "./styles.css";
import { ApiError, api, json, type Lab, type User } from "./api";
import { Admin } from "./admin";
import { Brand, ScanVisual } from "./brand";
import { Overview } from "./dashboard";
import { EvidenceVault } from "./evidence";
import { History, Reports } from "./history";
import { Live } from "./live";
import { Matching } from "./matching";
import { Dataset, Offline } from "./offline";
import { Busy, Notice, Tag, message, modeList, roleLabels, useResource } from "./ui";

type Destination = { id: string; name: string; icon: LucideIcon };
const destinations: Destination[] = [
  { id: "", name: "Overview", icon: LayoutDashboard },
  { id: "live", name: "Real-Time Lab", icon: Camera },
  { id: "offline", name: "Offline Lab", icon: ScanLine },
  { id: "matching", name: "Matching Lab", icon: GitCompareArrows },
  { id: "dataset", name: "Synthetic Dataset", icon: LibraryBig },
  { id: "evidence", name: "Evidence Vault", icon: ShieldCheck },
  { id: "history", name: "Experiment History", icon: HistoryIcon },
  { id: "reports", name: "Research Reports", icon: FileBarChart2 },
  { id: "admin", name: "Administration", icon: Settings2 },
];

function pathFromHash() {
  return location.hash.replace(/^#\/?/, "").split("/", 2);
}

const demoCredentials = {
  operator: "ForenSight-Operator!", analyst: "ForenSight-Analyst!", admin: "ForenSight-Admin!",
};

function SignIn({ demo, signIn }: { demo: boolean; signIn: (user: User) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function authenticate(username: string, password: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { signIn(await api<User>("/auth/login", json("POST", { username: username.trim().toLowerCase(), password }))); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void authenticate(String(fields.get("username")), String(fields.get("password")));
  }

  return <main className="signin">
    <section className="signin-visual">
      <Brand />
      <ScanVisual />
      <div className="signin-copy">
        <p className="eyebrow"><FlaskConical size={17} /> University research laboratory</p>
        <h1>ForenSight</h1>
        <p>Visual analysis and controlled forensic experiments.</p>
      </div>
    </section>
    <section className="signin-panel">
      <div className="signin-inner flow">
        <div className="signin-mobile-brand"><Brand /></div>
        <div className="signin-heading">
          <h2>Sign in to ForenSight</h2>
          <p>Use your lab account to open the research workspace.</p>
        </div>
        <form className="flow compact" onSubmit={submit}>
          <label className="field">Username<input name="username" autoComplete="username" placeholder="Your lab username" required maxLength={40} disabled={busy} /></label>
          <label className="field">Password<input name="password" type="password" autoComplete="current-password" placeholder="Your password" required maxLength={128} disabled={busy} /></label>
          {error && <Notice tone="error">{error}</Notice>}
          <button className="button primary signin-button" disabled={busy}><LockKeyhole size={17} />{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        {demo && <div className="demo-roles flow compact">
          <header><strong>Explore a demo role</strong><small>Use the preconfigured accounts for the local lab.</small></header>
          <div className="actions">
            {(["operator", "analyst", "admin"] as const).map(role => <button className="button secondary small" key={role} disabled={busy}
              onClick={() => void authenticate(role, demoCredentials[role])}>{role === "admin" ? "Administrator" : role === "analyst" ? "Analyst" : "Operator"}</button>)}
          </div>
        </div>}
      </div>
    </section>
  </main>;
}

function Shell({ user, path, demo, logout, reloadSession }: { user: User; path: string[]; demo: boolean; logout: () => void; reloadSession: () => void }) {
  const [navOpen, setNavOpen] = useState(false);
  const lab = useResource<Lab>("/lab");
  const [route, entry] = path;
  const current = destinations.find(destination => destination.id === route);
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join("");

  useEffect(() => {
    setNavOpen(false);
    window.scrollTo(0, 0);
    document.title = (current?.name ?? "Workspace") + " · ForenSight";
  }, [route, entry, current?.name]);

  let content: ReactNode;
  switch (route) {
    case "": content = <Overview user={user} lab={lab.data} />; break;
    case "live": content = <Live user={user} />; break;
    case "offline": content = <Offline user={user} initial={entry} key={entry} />; break;
    case "matching": content = <Matching user={user} />; break;
    case "dataset": content = <Dataset user={user} />; break;
    case "evidence": content = <EvidenceVault user={user} entry={entry} />; break;
    case "history": content = <History user={user} entry={entry} />; break;
    case "reports": content = <Reports user={user} selected={modeList.find(mode => mode === entry) ?? "live"} />; break;
    case "admin": content = <Admin current={user} entry={entry} lab={lab.data} reload={lab.reload} onSessionChange={reloadSession} />; break;
    default: content = <div className="page"><Notice tone="warning">This view could not be found. <a href="#/">Return to the overview</a>.</Notice></div>;
  }

  function navItems(items: Destination[]) {
    return items.map(({ id, name, icon: Icon }) =>
      <a href={"#/" + id} key={id} aria-current={route === id ? "page" : undefined} onClick={() => setNavOpen(false)}>
        <Icon size={19} strokeWidth={1.75} aria-hidden="true" /><span>{name}</span>
      </a>
    );
  }

  return <div className="shell">
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById("main-content")?.focus(); }}>Skip to content</a>
    {navOpen && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}
    <aside className={`sidebar ${navOpen ? "sidebar-open" : ""}`}>
      <div className="sidebar-top">
        <a className="brand-link" href="#/" aria-label="ForenSight overview"><Brand /></a>
        <button className="sidebar-close icon-button" aria-label="Close navigation" onClick={() => setNavOpen(false)}><X size={21} /></button>
      </div>
      <nav className="navigation" id="main-navigation" aria-label="Main navigation">
        <div><p>Workspace</p>{navItems(destinations.slice(0, 4))}</div>
        <div><p>Data & review</p>{navItems(destinations.slice(4, user.role === "operator" ? 7 : 8))}</div>
        {user.role === "administrator" && <div><p>System</p>{navItems(destinations.slice(8))}</div>}
      </nav>
      <div className="sidebar-user">
        <div className="avatar" aria-hidden="true">{initials || <CircleUserRound size={20} />}</div>
        <div><strong>{user.name}</strong><small>{roleLabels[user.role]}</small></div>
        <button className="signout icon-button" title="Sign out" aria-label="Sign out" onClick={logout}><LogOut size={18} /></button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="mobile-menu button icon-button" aria-controls="main-navigation" aria-expanded={navOpen} aria-label="Open navigation" onClick={() => setNavOpen(true)}><Menu size={21} /></button>
        <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} aria-hidden="true" /><strong>{current?.name ?? "View"}</strong></div>
        <div className="topbar-status"><Tag tone="teal"><span className="status-dot" />{demo ? "Local demo" : "Research workspace"}</Tag></div>
      </header>
      <main id="main-content" tabIndex={-1}>{content}</main>
    </div>
  </div>;
}

function App() {
  const [path, setPath] = useState(pathFromHash);
  const [user, setUser] = useState<User | null>(null);
  const [demo, setDemo] = useState(false);
  const [checking, setChecking] = useState(true);
  const [failure, setFailure] = useState("");

  async function loadSession() {
    try { setUser(await api<User>("/auth/me")); }
    catch (error) {
      if (error instanceof ApiError && error.status === 401) setUser(null);
      else setFailure(message(error));
    }
  }

  async function initialize() {
    setFailure("");
    setChecking(true);
    try {
      const config = await api<{ demo: boolean }>("/auth/config");
      setDemo(config.demo);
      await loadSession();
    } catch (error) { setFailure(message(error)); }
    finally { setChecking(false); }
  }

  useEffect(() => {
    void initialize();
    const navigate = () => setPath(pathFromHash());
    const expired = () => { setFailure(""); setUser(null); };
    window.addEventListener("hashchange", navigate);
    window.addEventListener("forensight:session-expired", expired);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("forensight:session-expired", expired);
    };
  }, []);

  async function logout() {
    try {
      const detail: { saved?: Promise<void> } = {};
      window.dispatchEvent(new CustomEvent("forensight:before-logout", { detail }));
      await detail.saved;
      await api("/auth/logout", { method: "POST" });
      location.hash = "/";
      setUser(null);
    } catch (error) { if (!(error instanceof ApiError && error.status === 401)) setFailure(message(error)); }
  }

  if (checking) return <div className="app-loading"><Brand /><Busy label="Connecting to the laboratory" /></div>;
  if (failure) return <div className="app-loading"><Brand /><Notice tone="error">{failure}</Notice><button className="button primary" onClick={() => void initialize()}>Reconnect</button></div>;
  return user ? <Shell user={user} path={path} demo={demo} logout={() => void logout()} reloadSession={() => void loadSession()} /> : <SignIn demo={demo} signIn={setUser} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
