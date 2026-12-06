import { useEffect, useState, type FormEvent } from "react";
import { Archive, FileVideo, Image as ImageIcon, ScanLine, UploadCloud } from "lucide-react";
import { ApiError, api, type Evidence, type Page, type Run, type Sample, type User } from "./api";
import { Measurements } from "./measurements";
import { Busy, Heading, IconBox, Notice, PanelHeading, Status, Tag, bytes, message, useResource } from "./ui";

const FORMATS = ".png,.jpg,.jpeg,.mp4,.webm";
type Selection = { type: "upload"; file: File } | { type: "sample" | "evidence"; id: string };

export function MediaTile({ sample }: { sample: Sample }) {
  const source = sample.kind === "Video" ? "studio-portrait.jpg" : sample.file;
  return <div className="media-tile">
    <img loading="lazy" src={"/samples/" + source} alt={sample.kind === "Video" ? "Synthetic subject from the scan sequence" : sample.name} />
    <Tag tone="neutral">{sample.kind === "Video" ? <FileVideo size={13} /> : <ImageIcon size={13} />}{sample.kind}</Tag>
  </div>;
}

export function Dataset({ user }: { user: User }) {
  const samples = useResource<Sample[]>("/samples");
  return <div className="page flow">
    <Heading title="Synthetic dataset" text="Use these reference files for repeatable lab sessions and offline measurements." action={<Tag tone="teal">Synthetic data</Tag>} />
    {samples.error && <Notice tone="error">{samples.error} <button className="text-button" onClick={samples.reload}>Retry</button></Notice>}
    {samples.loading && <Busy label="Loading synthetic dataset" />}
    <div className="dataset-grid">{samples.data?.map(sample => <article className="panel dataset-card" key={sample.id}>
      <MediaTile sample={sample} />
      <div><h2>{sample.name}</h2><p>{sample.description}</p>
        <p className="dataset-provenance">{sample.provenance}</p>
        <div className="actions">
          {user.role === "operator" && <a className="button primary small" href={`#/offline/${sample.id}`}>Use in Offline Lab</a>}
          <a className="button secondary small" download href={"/samples/" + sample.file}>Download</a>
        </div>
      </div>
    </article>)}</div>
    <section className="panel callout">
      <IconBox icon={Archive} tone="amber" /><div><h2>Registered lab files</h2><p>Add your own synthetic media with provenance in the evidence vault.</p></div>
      <a className="button secondary" href="#/evidence">Evidence vault</a>
    </section>
  </div>;
}

export function Offline({ user, initial }: { user: User; initial?: string }) {
  const samples = useResource<Sample[]>("/samples");
  const evidence = useResource<Page<Evidence>>("/evidence?limit=200");
  const initialEvidence = useResource<Evidence>(initial?.startsWith("evidence-") ? "/evidence/" + initial.slice(9) : null);
  const [selection, setSelection] = useState<Selection | null>(
    initial ? initial.startsWith("evidence-") ? { type: "evidence", id: initial.slice(9) } : { type: "sample", id: initial } : null,
  );
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [failure, setFailure] = useState<{ message: string; id?: string }>();
  const [result, setResult] = useState<Run>();
  const [objectUrl, setObjectUrl] = useState("");
  const upload = selection?.type === "upload" ? selection.file : undefined;
  const sample = selection?.type === "sample" ? samples.data?.find(item => item.id === selection.id) : undefined;
  const evidenceItem = selection?.type === "evidence" && (evidence.data?.items.find(item => item.id === selection.id) ?? initialEvidence.data);
  const canRun = user.role === "operator";

  useEffect(() => {
    if (!upload) return;
    const url = URL.createObjectURL(upload);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [upload]);

  function choose(item: Selection) {
    if (busy) return;
    setFailure(undefined);
    setResult(undefined);
    setConfirmed(false);
    if (item.type === "upload" && item.file.size > 32 * 1024 * 1024) {
      setSelection(null);
      setFailure({ message: "Choose a file up to 32 MiB." });
      return;
    }
    setSelection(item);
  }

  async function analyze(event: FormEvent) {
    event.preventDefault();
    if (!selection || busy || !canRun || (upload && !confirmed)) return;
    setBusy(true);
    setFailure(undefined);
    setResult(undefined);
    try {
      if (selection.type === "upload") {
        const form = new FormData();
        form.append("file", selection.file);
        form.append("synthetic", "true");
        setResult(await api<Run>("/offline", { method: "POST", body: form }));
      } else {
        const catalog = selection.type === "sample" ? "samples" : "evidence";
        setResult(await api<Run>(`/offline/${catalog}/${encodeURIComponent(selection.id)}`, { method: "POST" }));
      }
    } catch (error) {
      setFailure({ message: message(error), id: error instanceof ApiError ? error.runId : undefined });
    } finally {
      setBusy(false);
    }
  }

  const preview = sample ? "/samples/" + sample.file : upload ? objectUrl : "";
  const isVideo = sample?.kind === "Video" || (upload && /\.(mp4|webm)$/i.test(upload.name));
  const selectedName = sample?.name ?? upload?.name ?? (evidenceItem && evidenceItem.title);

  return <div className="page flow">
    <Heading title="Offline Lab" text="Evaluate synthetic images and prerecorded clips with repeatable face detection and quality measurements." action={<Tag tone="blue">Measurement</Tag>} />
    {!canRun && <Notice>Operators can submit files for analysis. <a href="#/history/offline">View recorded analyses</a>.</Notice>}
    <div className="lab-layout">
      <form className="panel padded flow compact" onSubmit={analyze}>
        <PanelHeading title="Select media" text="Choose a reference sample, registered evidence, or upload a synthetic file." />
        {canRun && <>
          <label className={`drop-zone ${dragging ? "dragging" : ""}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }}
            onDragLeave={() => setDragging(false)} onDrop={event => {
              event.preventDefault(); setDragging(false);
              const file = event.dataTransfer.files.item(0);
              if (file) choose({ type: "upload", file });
            }}>
            <input type="file" accept={FORMATS} aria-label="Upload synthetic media" disabled={busy} onChange={event => {
              const file = event.currentTarget.files?.item(0);
              if (file) choose({ type: "upload", file });
              event.currentTarget.value = "";
            }} />
            <IconBox icon={UploadCloud} tone="blue" />
            <strong>Drop a synthetic file or browse</strong>
            <span>JPEG, PNG, MP4, WebM · Up to 32 MiB · Video up to 2 min</span>
          </label>
          {upload && <label className="checkbox"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} /> I confirm this media is fully synthetic.</label>}
        </>}
        {samples.error && <Notice tone="error">{samples.error}</Notice>}
        {samples.loading ? <Busy label="Loading reference files" /> : <div className="sample-list">
          {samples.data?.map(item => {
            const active = selection?.type === "sample" && selection.id === item.id;
            return <button key={item.id} type="button" aria-pressed={active} className={`choice ${active ? "selected" : ""}`}
              onClick={() => choose({ type: "sample", id: item.id })} disabled={busy}>
              <IconBox icon={item.kind === "Video" ? FileVideo : ImageIcon} tone="blue" size="small" />
              <span><strong>{item.name}</strong><small>{item.kind} · Reference sample</small></span>
            </button>;
          })}
        </div>}
        {evidence.error && <Notice tone="error">{evidence.error}</Notice>}
        {(!!evidence.data?.items.length || initialEvidence.data) && <label className="field">Registered evidence
          <select value={selection?.type === "evidence" ? selection.id : ""} onChange={event => {
            if (event.target.value) choose({ type: "evidence", id: event.target.value });
            else setSelection(null);
          }} disabled={busy}>
            <option value="">Choose a record</option>
            {initialEvidence.data && !evidence.data?.items.some(item => item.id === initialEvidence.data?.id) &&
              <option value={initialEvidence.data.id}>{initialEvidence.data.title}</option>}
            {evidence.data?.items.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>}
        {failure && <Notice tone="error">{failure.message} {failure.id && <a href={`#/history/${failure.id}`}> View failed run</a>}</Notice>}
        {canRun && <button className="button primary" disabled={busy || !selectedName || (!!upload && !confirmed)}><ScanLine size={17} />{busy ? "Analyzing media…" : "Analyze media"}</button>}
      </form>
      <section className="panel padded flow compact">
        <PanelHeading title="Media preview" />
        {selectedName ? <>
          {preview ? <div className="preview-box">
            {isVideo ? <video controls playsInline key={preview} src={preview} aria-label={selectedName} /> : <img src={preview} alt={selectedName} />}
          </div> : <div className="preview-box preview-placeholder"><IconBox icon={Archive} tone="blue" /><span>Registered file</span></div>}
          <div className="selected-file"><strong>{selectedName}</strong><small>{sample?.provenance ?? (upload ? bytes(upload.size) : evidenceItem && evidenceItem.provenance)}</small></div>
        </> : <div className="preview-box preview-placeholder"><IconBox icon={ImageIcon} tone="slate" /><span>Choose media to view its details</span></div>}
        {busy && <Busy label="Decoding and measuring frames" />}
      </section>
    </div>
    {result && <section className="panel padded flow compact" aria-live="polite">
      <PanelHeading title="Offline measurements" text={result.title} action={<Status value={result.status} />} />
      <Measurements result={result.result} />
      <a className="button secondary small align-start" href={`#/history/${result.id}`}>Open saved experiment</a>
    </section>}
  </div>;
}
