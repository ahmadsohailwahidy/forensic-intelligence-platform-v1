import { Activity, Camera, CircleDot, FlaskConical, GitCompareArrows, ScanLine, ShieldCheck } from "lucide-react";
import type { Dashboard, Lab, User } from "./api";
import { ScanVisual } from "./brand";
import { Busy, IconBox, Notice, PanelHeading, RunTable, Tag, useResource } from "./ui";

export function Overview({ user, lab }: { user: User; lab?: Lab }) {
  const resource = useResource<Dashboard>("/dashboard");
  const data = resource.data;
  const count = (value?: number) => value === undefined ? "–" : value.toLocaleString();
  const stats = [
    { label: "Real-Time Sessions", value: count(data?.counts.live), icon: Camera, tone: "teal", path: "/history/live" },
    { label: "Offline Analyses", value: count(data?.counts.offline), icon: ScanLine, tone: "blue", path: "/history/offline" },
    { label: "Simulation Runs", value: count(data?.counts.synthetic), icon: GitCompareArrows, tone: "violet", path: "/history/synthetic" },
    { label: "Evidence Records", value: count(data?.evidence), icon: ShieldCheck, tone: "amber", path: "/evidence" },
  ];
  return <div className="page flow">
    <header className="hero">
      <ScanVisual />
      <div className="hero-content">
        <p className="eyebrow"><FlaskConical size={15} /> {lab?.name ?? "ForenSight Research Lab"}</p>
        <h1>Research workspace</h1>
        <p>{lab?.description || "Analyze visual data, run controlled experiments, and verify synthetic evidence."}</p>
        <a className="button button-hero" href="#/dataset">Browse synthetic dataset</a>
      </div>
    </header>
    {resource.error && <Notice tone="error">{resource.error} <button className="text-button" onClick={resource.reload}>Retry</button></Notice>}
    <div className="stats-grid">
      {stats.map(({ label, value, icon, tone, path }) => <a className="panel stat-card" href={"#" + path} key={label}>
        <IconBox icon={icon} tone={tone} />
        <div><strong>{value}</strong><span>{label}</span></div>
      </a>)}
    </div>
    <section className="flow compact" aria-labelledby="analysis-labs">
      <div className="section-heading"><h2 id="analysis-labs">Analysis labs</h2><span>Two independent workflows</span></div>
      <div className="two-cols">
        <article className="panel lab-card">
          <div className="lab-card-top"><IconBox icon={Camera} tone="teal" size="large" /><Tag tone="teal">Live input</Tag></div>
          <h3>Real-Time Lab</h3>
          <p>Detect faces in a webcam stream and measure image quality and timing. Camera frames are processed on this device.</p>
          <a className="button primary" href="#/live">{user.role === "operator" ? "Open Real-Time Lab" : "View Real-Time Lab"}</a>
        </article>
        <article className="panel lab-card">
          <div className="lab-card-top"><IconBox icon={ScanLine} tone="blue" size="large" /><Tag tone="blue">Synthetic media</Tag></div>
          <h3>Offline Lab</h3>
          <p>Analyze a synthetic image or video with reproducible frame sampling. Inspect the measurements and processing time.</p>
          <a className="button primary" href="#/offline">{user.role === "operator" ? "Open Offline Lab" : "View Offline Lab"}</a>
        </article>
      </div>
    </section>
    <section className="panel activity-panel">
      <PanelHeading title="Recent experiments" text="Measurements and simulations recorded in this workspace." action={<a className="button secondary small" href="#/history">View history</a>} />
      {data ? <RunTable runs={data.recent} dashboard /> : resource.loading && <Busy label="Loading experiments" />}
      {!data && !resource.loading && !resource.error && <p className="muted">No experiments yet.</p>}
    </section>
    <footer className="workstation-footer">
      <span><CircleDot size={14} /> University research environment</span><span><Activity size={15} /> ForenSight 1.0</span>
    </footer>
  </div>;
}
