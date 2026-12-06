import { useState, type FormEvent } from "react";
import { Database, ListChecks, Settings2, UserPlus } from "lucide-react";
import { api, json, type Audit, type Lab, type Page, type Role, type User } from "./api";
import { Busy, Empty, Heading, IconBox, Notice, Pagination, PanelHeading, Status, Tag, date, message, roleLabels, useResource } from "./ui";

const PAGE_SIZE = 25;
const sections = [
  { id: "accounts", name: "Accounts" },
  { id: "audit", name: "Audit log" },
  { id: "settings", name: "Lab settings" },
];

function Roles({ initial = "operator" }: { initial?: Role }) {
  return <select name="role" id="account-role" defaultValue={initial}>{(Object.keys(roleLabels) as Role[]).map(value =>
    <option key={value} value={value}>{roleLabels[value]}</option>)}</select>;
}

function AccountForm({ user, update, cancel }: { user?: User; update: (changed: User) => void; cancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = new FormData(event.currentTarget);
    const password = String(input.get("password") ?? "");
    const payload = user
      ? { role: input.get("role"), active: input.get("active") === "on", ...(password ? { password } : {}) }
      : { username: input.get("username"), name: input.get("name"), role: input.get("role"), password };
    setBusy(true);
    setError("");
    try {
      update(await api<User>(user ? "/admin/users/" + user.id : "/admin/users", json(user ? "PATCH" : "POST", payload)));
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }
  return <form className="panel padded flow compact" onSubmit={save}>
    <PanelHeading title={user ? "Edit " + user.username : "Create lab account"} />
    {!user && <>
      <label className="field">Display name<input name="name" minLength={2} maxLength={80} required /></label>
      <label className="field">Username<input name="username" minLength={3} maxLength={40} pattern="[a-z0-9][a-z0-9_.\-]+" autoComplete="off" required /></label>
    </>}
    <label className="field" htmlFor="account-role">Role<Roles initial={user?.role} /></label>
    <label className="field">{user ? "New password (optional)" : "Password"}<input type="password" name="password" aria-label={user ? "New password" : "Password"} aria-describedby="account-password-rule" minLength={12} maxLength={128} autoComplete="new-password" required={!user} /><small id="account-password-rule">Use at least 12 characters.</small></label>
    {user && <label className="checkbox"><input type="checkbox" name="active" defaultChecked={user.active} /> Active account</label>}
    {error && <Notice tone="error">{error}</Notice>}
    <div className="actions"><button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save account"}</button><button className="button secondary" type="button" disabled={busy} onClick={cancel}>Cancel</button></div>
  </form>;
}

function Accounts({ current, onSessionChange }: { current: User; onSessionChange: () => void }) {
  const resource = useResource<User[]>("/admin/users");
  const [selected, setSelected] = useState<User | "new">();
  const [status, setStatus] = useState("");

  return <div className="flow">
    {status && <Notice tone="success">{status}</Notice>}
    <section className="panel activity-panel">
      <PanelHeading title="Lab accounts" text="Create accounts and manage their access to the laboratory."
        action={<button className="button primary small" onClick={() => { setSelected("new"); setStatus(""); }}><UserPlus size={17} />New account</button>} />
      {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
      {resource.loading && <Busy label="Loading accounts" />}
      {resource.data && <div className="table-wrap"><table>
        <thead><tr><th scope="col">Account</th><th scope="col">Role</th><th scope="col">Access</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{resource.data.map(user => <tr key={user.id}>
          <td><div className="name-cell"><strong>{user.name}</strong><small>{user.username}</small></div></td>
          <td>{roleLabels[user.role]}</td><td><Tag tone={user.active ? "teal" : "red"}>{user.active ? "Active" : "Disabled"}</Tag></td>
          <td><button className="button secondary small" onClick={() => { setSelected(user); setStatus(""); }} aria-label={"Edit " + user.username}>Edit</button></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    {selected && <AccountForm user={selected === "new" ? undefined : selected} key={selected === "new" ? "new" : selected.id}
      cancel={() => setSelected(undefined)} update={changed => {
        setSelected(undefined);
        setStatus("Account saved.");
        resource.reload();
        if (changed.id === current.id) onSessionChange();
      }} />}
  </div>;
}

function AuditLog() {
  const [offset, setOffset] = useState(0);
  const resource = useResource<Page<Audit>>(`/admin/audit?limit=${PAGE_SIZE}&offset=${offset}`);
  return <section className="panel activity-panel">
    <PanelHeading title="Audit log" text="Security, evidence, analysis, account, and review events." action={<IconBox icon={ListChecks} tone="slate" />} />
    {resource.loading && <Busy label="Loading audit entries" />}
    {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
    {resource.data && (resource.data.items.length ? <div className="table-wrap"><table>
      <thead><tr><th scope="col">Event</th><th scope="col">Actor</th><th scope="col">Target</th><th scope="col">Detail</th><th scope="col">Time</th></tr></thead>
      <tbody>{resource.data.items.map(row => <tr key={row.id}><td><code>{row.action}</code></td><td>{row.actor}</td><td className="audit-id">{row.target || "–"}</td><td>{row.detail || "–"}</td><td className="date-cell">{date(row.created_at)}</td></tr>)}</tbody>
    </table></div> : <Empty title="No audit events" detail="Events appear after accounts or experiments are used." />)}
    <Pagination offset={offset} limit={PAGE_SIZE} more={!!resource.data?.has_more} change={setOffset} />
  </section>;
}

function Settings({ lab, reload }: { lab?: Lab; reload: () => void }) {
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await api("/admin/settings", json("PUT", { name: data.get("name"), description: data.get("description") }));
      setStatus("Lab settings saved.");
      reload();
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }
  return <div className="lab-layout">
    <form className="panel padded flow compact" key={lab?.name} onSubmit={save}>
      <PanelHeading title="Workspace details" action={<IconBox icon={Settings2} tone="slate" />} />
      <label className="field">Lab name<input name="name" defaultValue={lab?.name} required minLength={2} maxLength={80} /></label>
      <label className="field">Overview description<textarea name="description" rows={4} defaultValue={lab?.description} maxLength={250} /></label>
      {status && <Notice tone="success">{status}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <button className="button primary align-start" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
    </form>
    <section className="panel padded flow compact">
      <PanelHeading title="Module status" action={<IconBox icon={Database} tone="slate" />} />
      {lab ? <dl className="status-list">
        <div><dt>Database</dt><dd><Tag tone="teal">{lab.database === "postgresql" ? "PostgreSQL" : "SQLite"}</Tag></dd></div>
        <div><dt>Offline detector</dt><dd><Status value={lab.offline_model ? "available" : "missing"} /></dd></div>
        <div><dt>Real-Time Lab</dt><dd><Tag>Browser runtime</Tag></dd></div>
        <div><dt>Synthetic Matching</dt><dd><Tag tone="violet">Built-in fixtures</Tag></dd></div>
      </dl> : <Busy label="Loading module status" />}
    </section>
  </div>;
}

export function Admin({ current, entry, lab, reload, onSessionChange }: { current: User; entry?: string; lab?: Lab; reload: () => void; onSessionChange: () => void }) {
  const selected = sections.some(section => section.id === entry) ? entry : "accounts";
  return <div className="page flow">
    <Heading title="Administration" text="Manage lab accounts, audit events, and workspace settings." />
    {current.role !== "administrator" ? <Notice tone="warning">This workspace area requires an administrator account.</Notice> : <>
      <nav className="segmented" aria-label="Administration sections">{sections.map(section => <a key={section.id}
        href={`#/admin/${section.id}`} aria-current={selected === section.id ? "page" : undefined}>{section.name}</a>)}</nav>
      {selected === "accounts" && <Accounts current={current} onSessionChange={onSessionChange} />}
      {selected === "audit" && <AuditLog />}
      {selected === "settings" && <Settings lab={lab} reload={reload} />}
    </>}
  </div>;
}
