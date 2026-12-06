import { useState } from "react";
import { Binary, FlaskConical, GitCompareArrows } from "lucide-react";
import { api, type Outcome, type Result, type Run, type Scenario, type Thresholds, type User } from "./api";
import { Busy, Heading, IconBox, Metric, Notice, PanelHeading, Tag, amount, message, useResource } from "./ui";

const tone: Record<Outcome, string> = {
  "Possible Match": "teal", "No Match": "slate", "Inconclusive": "amber", "Processing Error": "red",
};

export function MatchResult({ result }: { result: Result }) {
  return <div className="flow compact">
    <div className="comparison">
      <div><span>Expected outcome</span><Tag tone={result.expected ? tone[result.expected] : "neutral"}>{result.expected}</Tag></div>
      <div><span>Computed outcome</span><Tag tone={result.outcome ? tone[result.outcome] : "neutral"}>{result.outcome}</Tag></div>
      <Metric label="Euclidean distance" value={result.distance} />
    </div>
    <Notice tone={result.agreed ? "success" : "warning"}>{result.agreed ? "The computed outcome agrees with the predefined scenario." : "The computed outcome differs from the predefined scenario."}</Notice>
    {result.error && <Notice tone="warning">{result.error}</Notice>}
    <div className="vector-grid">
      {([{ id: result.left_id, vector: result.left_vector }, { id: result.right_id, vector: result.right_vector }]).map((entry, index) => <div className="vector" key={index}>
        <strong>{entry.id}</strong><code>{entry.vector?.map(value => value.toFixed(2)).join("  ·  ") ?? "Missing vector"}</code>
      </div>)}
    </div>
    {result.thresholds && <p className="muted">Possible Match at or below {amount(result.thresholds.possible_max)}, No Match at or above {amount(result.thresholds.no_match_min)}, and Inconclusive between these thresholds.</p>}
  </div>;
}

export function Matching({ user }: { user: User }) {
  const resource = useResource<{ scenarios: Scenario[]; thresholds: Thresholds }>("/scenarios");
  const [slug, setSlug] = useState("");
  const [run, setRun] = useState<Run>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selected = resource.data?.scenarios.find(item => item.slug === slug) ?? resource.data?.scenarios[0];

  async function execute() {
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    setRun(undefined);
    try {
      setRun(await api<Run>(`/scenarios/${selected.slug}/run`, { method: "POST" }));
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  return <div className="page flow">
    <Heading title="Synthetic Matching Lab" text="Compare a computed outcome with the expected result of a predefined fictional scenario." action={<Tag tone="violet">Simulation</Tag>} />
    <Notice>Each specimen has four hand-authored numeric features. Scenario agreement describes these teaching fixtures.</Notice>
    {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
    {error && <Notice tone="error">{error}</Notice>}
    {resource.loading && <Busy label="Loading scenarios" />}
    {resource.data && <div className="lab-layout">
      <section className="panel padded flow compact">
        <PanelHeading title="Scenario library" text="Select a pair of fictional specimens." />
        <div className="sample-list">
          {resource.data.scenarios.map(item => <button key={item.slug} className={`choice ${selected?.slug === item.slug ? "selected" : ""}`}
            aria-pressed={selected?.slug === item.slug} disabled={busy} onClick={() => { setSlug(item.slug); setRun(undefined); setError(""); }}>
            <IconBox icon={Binary} tone="violet" size="small" />
            <span><strong>{item.name}</strong><small>{item.left} / {item.right}</small></span>
          </button>)}
        </div>
      </section>
      <section className="panel padded flow compact">
        {selected && <>
          <PanelHeading title={selected.name} text={selected.description} action={<IconBox icon={FlaskConical} tone="violet" />} />
          <div className="vector-grid">
            <div className="vector"><span>Specimen A</span><strong>{selected.left}</strong></div>
            <div className="vector"><span>Specimen B</span><strong>{selected.right}</strong></div>
          </div>
          <div className="inline-meta"><span>Expected outcome</span><Tag tone={tone[selected.expected]}>{selected.expected}</Tag></div>
          {user.role === "operator"
            ? <button className="button primary align-start" onClick={execute} disabled={busy}><GitCompareArrows size={17} />{busy ? "Running scenario…" : "Run simulation"}</button>
            : <a className="button secondary align-start" href="#/history/synthetic">View simulation history</a>}
        </>}
      </section>
    </div>}
    {run && <section className="panel padded flow compact" aria-live="polite">
      <PanelHeading title="Simulation results" text={run.title} />
      <MatchResult result={run.result} />
      <a className="button secondary small align-start" href={`#/history/${run.id}`}>Open saved experiment</a>
    </section>}
  </div>;
}
