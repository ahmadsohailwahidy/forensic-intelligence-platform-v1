import { useState, type FormEvent } from "react";
import { ClipboardList, Download, FileText } from "lucide-react";
import { api, downloadJson, json, type Mode, type Page, type Report, type Review, type Run, type User } from "./api";
import { MatchResult } from "./matching";
import { Measurements } from "./measurements";
import { Busy, Empty, Heading, IconBox, Metric, Notice, Pagination, PanelHeading, RunTable, Status, Tag, date, message, metricNames, metricUnits, modeList, modes, runTone, useResource } from "./ui";

const PAGE_SIZE = 20;
const reasons: Record<string, string> = {
  operator_stop: "Stopped by operator",
  device_disconnected: "Camera disconnected",
  navigation: "Page closed or changed",
  session_limit: "Session limit reached",
  setup_error: "Video or detector could not start",
  processing_error: "Frame processing failed",
};
const sources: Record<string, string> = {
  webcam: "Webcam", "sample-feed": "Reference video feed", upload: "Synthetic upload",
  sample: "Reference sample", evidence: "Registered evidence", fixture: "Predefined teaching fixture",
};

function ModeLinks({ prefix, selected, showAll }: { prefix: string; selected?: Mode; showAll?: boolean }) {
  return <nav className="segmented" aria-label="Filter experiments by mode">
    {showAll && <a href={`#/${prefix}`} aria-current={!selected ? "page" : undefined}>All experiments</a>}
    {modeList.map(mode => <a key={mode} href={`#/${prefix}/${mode}`} aria-current={selected === mode ? "page" : undefined}>{modes[mode].name}</a>)}
  </nav>;
}

function RunDetail({ id, user }: { id: string; user: User }) {
  const resource = useResource<Run>("/runs/" + encodeURIComponent(id));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = resource.data;

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || note.trim().length < 3) return;
    setBusy(true);
    setError("");
    try {
      await api<Review>(`/runs/${id}/reviews`, json("POST", { note }));
      setNote("");
      resource.reload();
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  return <div className="page flow">
    <Heading title={run?.title ?? "Experiment record"} text={run && modes[run.mode].name + " experiment"} action={<a href="#/history" className="button secondary">Experiment history</a>} />
    {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
    {resource.loading && !run && <Busy label="Loading experiment" />}
    {run && <>
      <section className="panel padded flow compact">
        <PanelHeading title={run.kind === "simulation" ? "Simulation result" : "Recorded measurements"}
          action={<div className="actions"><Tag tone={modes[run.mode].tone}>{run.kind === "simulation" ? "Simulation" : "Measurement"}</Tag><Status value={run.status} /></div>} />
        <dl className="record-grid">
          <div><dt>Source</dt><dd>{sources[run.source] ?? run.source}</dd></div>
          <div><dt>Recorded</dt><dd>{date(run.created_at)} · {run.actor_name}</dd></div>
          <div><dt>Experiment ID</dt><dd><code>{run.id}</code></dd></div>
          {run.result.reason && <div><dt>End reason</dt><dd>{reasons[run.result.reason] ?? run.result.reason}</dd></div>}
        </dl>
        {run.mode === "synthetic" ? <MatchResult result={run.result} /> : <>
          {run.result.error && <Notice tone="error">{run.result.error}</Notice>}
          {run.result.samples ? <Measurements result={run.result} live={run.mode === "live"} /> : !run.result.error && <p className="muted">No frames were measured in this session.</p>}
          {run.result.detector && <p className="muted">Detector · {run.result.detector}</p>}
          {run.result.sha256 && <div className="digest-inline"><strong>Input SHA-256</strong><code>{run.result.sha256}</code></div>}
        </>}
        <button type="button" className="button secondary small align-start" onClick={() => downloadJson(`forensight-${run.id}.json`, run)}><Download size={16} />Export experiment JSON</button>
      </section>
      <section className="panel padded flow compact">
        <PanelHeading title="Analyst review" text="Recorded observations and limitations for this experiment." action={<IconBox icon={ClipboardList} tone="violet" />} />
        {run.reviews?.length ? <div className="review-list">{run.reviews.map(review => <article className="review" key={review.id}>
          <header><strong>{review.actor_name}</strong><span>{date(review.created_at)}</span></header><p>{review.note}</p>
        </article>)}</div> : <p className="muted">No review has been added.</p>}
        {user.role === "analyst" && <form className="flow compact" onSubmit={addNote}>
          <label className="field">Review note<textarea rows={4} value={note} onChange={event => setNote(event.target.value)} minLength={3} maxLength={2000} required placeholder="Record observations and limitations." /></label>
          {error && <Notice tone="error">{error}</Notice>}
          <button className="button primary align-start" disabled={busy || note.trim().length < 3}>{busy ? "Saving review…" : "Save review"}</button>
        </form>}
      </section>
    </>}
  </div>;
}

export function History({ user, entry }: { user: User; entry?: string }) {
  const selected = modeList.find(mode => mode === entry);
  if (entry && !selected) return <RunDetail id={entry} user={user} key={entry} />;
  return <HistoryList selected={selected} key={selected ?? "all"} />;
}

function HistoryList({ selected }: { selected?: Mode }) {
  const [offset, setOffset] = useState(0);
  const resource = useResource<Page<Run>>(`/runs?limit=${PAGE_SIZE}&offset=${offset}${selected ? "&mode=" + selected : ""}`);
  return <div className="page flow">
    <Heading title="Experiment history" text="Inspect recorded measurements, simulation outcomes, and analyst notes." />
    <ModeLinks prefix="history" selected={selected} showAll />
    <section className="panel activity-panel">
      <PanelHeading title={selected ? modes[selected].name + " experiments" : "All experiments"} />
      {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
      {resource.loading && <Busy label="Loading experiments" />}
      {resource.data && <RunTable runs={resource.data.items} />}
      <Pagination offset={offset} limit={PAGE_SIZE} more={!!resource.data?.has_more} change={setOffset} />
    </section>
  </div>;
}

export function Reports({ selected, user }: { selected: Mode; user: User }) {
  const allowed = user.role !== "operator";
  const resource = useResource<Report>(allowed ? "/reports/" + selected : null);
  const data = resource.data;

  return <div className="page flow report-page">
    <Heading title="Research reports" text="Review each lab independently and export its recorded results." />
    {!allowed ? <Notice>Analysts and administrators can generate research reports. <a href="#/history">View experiment history</a>.</Notice> : <>
      <ModeLinks prefix="reports" selected={selected} />
      {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
      {resource.loading && <Busy label="Preparing report" />}
      {data && <>
        <section className="panel padded flow compact">
          <PanelHeading title={modes[selected].name + " report"} text={`Generated ${date(data.generated_at)}`}
            action={<Tag tone={modes[selected].tone}>{data.kind === "simulation" ? "Simulation" : "Measurement"}</Tag>} />
          <div className="metrics-grid four">
            <Metric label="Recorded experiments" value={data.total} />
            <Metric label="Completed" value={data.statuses.completed ?? 0} />
            <Metric label="Failed or interrupted" value={(data.statuses.failed ?? 0) + (data.statuses.interrupted ?? 0)} />
            <Metric label="Analyst reviews" value={data.reviews} />
          </div>
          {data.total > 0 && <div className="report-status">
            <div className="report-bar" aria-hidden="true">
              {Object.entries(data.statuses).map(([status, count]) => <span key={status} className={`bar-${runTone(status)}`} style={{ flexGrow: count }} />)}
            </div>
            <div className="actions">{Object.entries(data.statuses).map(([status, count]) => <Tag key={status} tone={runTone(status)}>{count} {status}</Tag>)}</div>
          </div>}
          <Notice>{data.limitations}</Notice>
          <div className="actions">
            <a className="button primary" href={`/api/reports/${selected}/csv`} download><Download size={16} />Export CSV</a>
            <button className="button secondary" onClick={() => downloadJson(`forensight-${selected}-report.json`, data)}><Download size={16} />Export JSON</button>
            <button className="button secondary" onClick={() => window.print()}><FileText size={16} />Print report</button>
          </div>
        </section>
        {(Object.keys(data.metrics).length > 0 || Object.keys(data.outcomes).length > 0) && <section className="panel padded flow compact">
          <PanelHeading title={selected === "synthetic" ? "Scenario outcomes" : "Run-level averages"}
            text={selected === "synthetic" ? "Counts from the recorded runs of predefined scenarios." : "Means across completed runs with the corresponding measured value."} />
          <div className="metrics-grid">
            {Object.entries(data.metrics).map(([key, value]) => <Metric key={key} label={metricNames[key] ?? key} value={value.mean} unit={metricUnits[key]} detail={value.runs + (value.runs === 1 ? " run" : " runs")} />)}
            {Object.entries(data.outcomes).map(([outcome, count]) => <Metric key={outcome} label={outcome} value={count} />)}
          </div>
        </section>}
        <section className="panel activity-panel">
          <PanelHeading title="Included experiments" />
          {data.rows.length ? <RunTable runs={data.rows} /> : <Empty icon={FileText} title="No runs for this mode" detail="A recorded experiment will appear in this report when it is saved." />}
        </section>
      </>}
    </>}
  </div>;
}
