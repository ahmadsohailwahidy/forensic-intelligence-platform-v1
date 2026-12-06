import { useState, type FormEvent } from "react";
import { Archive, ClipboardCopy, Download, FilePlus2, Fingerprint, ShieldCheck } from "lucide-react";
import { api, type Evidence, type Page, type User } from "./api";
import { Busy, Empty, Heading, IconBox, Notice, Pagination, PanelHeading, Status, Tag, bytes, date, message, useResource } from "./ui";

const PAGE_SIZE = 20;

function RegisterEvidence() {
  const [file, setFile] = useState<File>();
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !confirmed || busy) return;
    if (file.size > 32 * 1024 * 1024) { setError("Choose a file up to 32 MiB."); return; }
    const form = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const item = await api<Evidence>("/evidence", { method: "POST", body: form });
      location.hash = "/evidence/" + item.id;
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  return <div className="page flow">
    <Heading title="Register evidence" text="Create a reference for a synthetic file and record its original SHA-256 digest." action={<a className="button secondary" href="#/evidence">Evidence vault</a>} />
    <form className="panel padded flow compact form-width" onSubmit={submit}>
      <PanelHeading title="File and provenance" />
      <label className="field">Title<input name="title" placeholder="e.g. Calibration grid, run 1" minLength={2} maxLength={120} required disabled={busy} /></label>
      <label className="field">Provenance<textarea name="provenance" placeholder="Describe how this synthetic file was created." rows={4} minLength={5} maxLength={400} required disabled={busy} /></label>
      <label className="drop-zone">
        <input type="file" name="file" aria-label="Evidence file" accept=".png,.jpg,.jpeg,.mp4,.webm" required disabled={busy} onChange={event => setFile(event.target.files?.[0])} />
        <IconBox icon={FilePlus2} tone="amber" />
        <strong>{file?.name || "Choose a synthetic file"}</strong>
        <span>{file ? bytes(file.size) : "JPEG, PNG, MP4 or WebM · Up to 32 MiB"}</span>
      </label>
      <label className="checkbox"><input type="checkbox" name="synthetic" value="true" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} /> I confirm this file is fully synthetic.</label>
      {error && <Notice tone="error">{error}</Notice>}
      <button className="button primary align-start" disabled={!file || !confirmed || busy}><ShieldCheck size={17} />{busy ? "Registering evidence…" : "Register evidence"}</button>
    </form>
  </div>;
}

function EvidenceDetail({ id, user }: { id: string; user: User }) {
  const resource = useResource<Evidence>("/evidence/" + encodeURIComponent(id));
  const [verified, setVerified] = useState<{ evidence: Evidence; observed_sha256: string | null }>();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const item = verified?.evidence ?? resource.data;

  async function verify() {
    setError("");
    setBusy(true);
    try {
      setVerified(await api("/evidence/" + encodeURIComponent(id) + "/verify", { method: "POST" }));
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  async function copy() {
    if (!item) return;
    try {
      await navigator.clipboard.writeText(item.sha256);
      setCopied(true);
    } catch { setError("The browser could not copy the digest. Select the digest to copy it."); }
  }

  async function download() {
    if (!item) return;
    setError("");
    try {
      const response = await fetch("/api/evidence/" + item.id + "/download");
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.detail || "File download failed.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = item.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setError(message(failure)); }
  }

  return <div className="page flow">
    <Heading title={item?.title ?? "Evidence record"} text={item?.filename} action={<a className="button secondary" href="#/evidence">Evidence vault</a>} />
    {resource.loading && <Busy label="Loading evidence record" />}
    {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
    {item && <>
      <section className="panel padded flow compact">
        <PanelHeading title="File integrity" text="Recompute SHA-256 over the stored bytes and compare it with the registered digest." action={<Status value={item.integrity} />} />
        <div className="digest-box">
          <IconBox icon={Fingerprint} tone="teal" />
          <div><strong>Registered SHA-256</strong><code>{item.sha256}</code></div>
          <button className="button secondary small" type="button" onClick={() => void copy()}><ClipboardCopy size={16} />{copied ? "Copied" : "Copy"}</button>
        </div>
        {verified && <Notice tone={item.integrity === "verified" ? "success" : "warning"}>
          {item.integrity === "verified" ? "The stored file matches the registered digest." : item.integrity === "missing" ? "The stored file is missing." : <>Digest mismatch. Observed <code>{verified.observed_sha256}</code></>}
        </Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="actions">
          <button type="button" className="button primary" onClick={() => void verify()} disabled={busy}><ShieldCheck size={17} />{busy ? "Verifying…" : "Verify SHA-256"}</button>
          <button type="button" className="button secondary" onClick={() => void download()}><Download size={17} />Download file</button>
          {user.role === "operator" && <a className="button secondary" href={`#/offline/evidence-${item.id}`}>Analyze in Offline Lab</a>}
        </div>
      </section>
      <section className="panel padded flow compact">
        <PanelHeading title="Record details" />
        <dl className="record-grid">
          <div><dt>Evidence ID</dt><dd><code>{item.id}</code></dd></div>
          <div><dt>Registered</dt><dd>{date(item.created_at)} · {item.actor_name}</dd></div>
          <div><dt>Media</dt><dd>{item.media_type} · {bytes(item.size)}</dd></div>
          <div><dt>Last verified</dt><dd>{item.last_verified_at ? date(item.last_verified_at) : "Awaiting verification"}</dd></div>
          <div className="full"><dt>Provenance</dt><dd>{item.provenance}</dd></div>
        </dl>
      </section>
    </>}
  </div>;
}

export function EvidenceVault({ user, entry }: { user: User; entry?: string }) {
  const [offset, setOffset] = useState(0);
  const resource = useResource<Page<Evidence>>(entry ? null : `/evidence?limit=${PAGE_SIZE}&offset=${offset}`);
  if (entry === "new" && user.role === "operator") return <RegisterEvidence />;
  if (entry) return <EvidenceDetail key={entry} id={entry} user={user} />;
  return <div className="page flow">
    <Heading title="Evidence vault" text="Register synthetic media, inspect its provenance, and verify file integrity." action={user.role === "operator" && <a className="button primary" href="#/evidence/new"><FilePlus2 size={17} />Register evidence</a>} />
    <section className="panel activity-panel">
      <PanelHeading title="Evidence records" action={<Tag tone="teal">SHA-256</Tag>} />
      {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
      {resource.loading && <Busy label="Loading evidence records" />}
      {resource.data && (resource.data.items.length ? <div className="table-wrap"><table>
        <thead><tr><th scope="col">Evidence</th><th scope="col">Media type</th><th scope="col">Size</th><th scope="col">Integrity</th><th scope="col">Registered</th></tr></thead>
        <tbody>{resource.data.items.map(item => <tr key={item.id}>
          <td><a href={`#/evidence/${item.id}`} className="table-link"><IconBox icon={Archive} tone="amber" size="small" /><span>{item.title}<small>{item.filename}</small></span></a></td>
          <td>{item.media_type}</td><td>{bytes(item.size)}</td><td><Status value={item.integrity} /></td><td className="date-cell">{date(item.created_at)}</td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No evidence registered" detail="Register a synthetic file to preserve its provenance and original digest." />)}
      <Pagination offset={offset} limit={PAGE_SIZE} more={!!resource.data?.has_more} change={setOffset} />
    </section>
  </div>;
}
