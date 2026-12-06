import { useEffect, useState, type ReactNode } from "react";
import {
  Activity, AlertCircle, Archive, Camera, CheckCircle2, ChevronLeft, ChevronRight, CircleHelp,
  FileWarning, GitCompareArrows, LoaderCircle, ScanLine, type LucideIcon,
} from "lucide-react";
import { api, type Mode, type Run } from "./api";

export const modes: Record<Mode, { name: string; icon: LucideIcon; tone: string; path: string }> = {
  live: { name: "Real-Time", icon: Camera, tone: "teal", path: "/live" },
  offline: { name: "Offline", icon: ScanLine, tone: "blue", path: "/offline" },
  synthetic: { name: "Synthetic Matching", icon: GitCompareArrows, tone: "violet", path: "/matching" },
};

export const modeList = Object.keys(modes) as Mode[];
export const roleLabels = { administrator: "Administrator", operator: "Operator", analyst: "Analyst / Reviewer" };

export const metricNames: Record<string, string> = {
  duration_s: "Duration",
  samples: "Samples",
  sampling_fps: "Sampling rate",
  jitter_ms: "Timing jitter",
  brightness: "Mean brightness",
  sharpness: "Sharpness index",
  inference_ms: "Mean inference",
  source_fps: "Source frame rate",
  processing_ms: "Processing time",
};

export const metricUnits: Record<string, string> = {
  duration_s: "s", sampling_fps: "fps", jitter_ms: "ms", brightness: "/255",
  inference_ms: "ms", source_fps: "fps", processing_ms: "ms",
};

export function message(error: unknown) {
  if (error instanceof TypeError) return "The laboratory server could not be reached. Try again.";
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

export function useResource<T>(path: string | null) {
  const [snapshot, setSnapshot] = useState<{ path: string; data?: T; error?: string }>();
  const [version, setVersion] = useState(0);
  const [settledVersion, setSettledVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setSnapshot({ path, data });
        setSettledVersion(version);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setSnapshot({ path, error: message(failure) });
        setSettledVersion(version);
      });
    return () => controller.abort();
  }, [path, version]);

  const value = snapshot?.path === path ? snapshot : undefined;
  return {
    data: value?.data,
    error: value?.error,
    loading: path !== null && (value === undefined || settledVersion !== version),
    reload: () => setVersion(previous => previous + 1),
  };
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function date(value: string) {
  return dateFormat.format(new Date(value));
}

export function amount(value?: number | null) {
  return value == null ? "–" : numberFormat.format(value);
}

export function bytes(value: number) {
  if (value < 1024) return amount(value) + " B";
  if (value < 1024 * 1024) return amount(value / 1024) + " KiB";
  return amount(value / (1024 * 1024)) + " MiB";
}

export function IconBox({ icon: Icon, tone = "teal", size = "normal" }: { icon: LucideIcon; tone?: string; size?: "small" | "normal" | "large" }) {
  return <span className={`icon-box tone-${tone} icon-${size}`}><Icon strokeWidth={1.8} aria-hidden="true" /></span>;
}

export function Heading({ name, title, text, action }: { name?: string; title: string; text?: string; action?: ReactNode }) {
  return <header className="page-heading">
    <div>
      {name && <p className="eyebrow">{name}</p>}
      <h1>{title}</h1>
      {text && <p className="page-description">{text}</p>}
    </div>
    {action}
  </header>;
}

export function PanelHeading({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return <header className="panel-heading"><div><h2>{title}</h2>{text && <p>{text}</p>}</div>{action}</header>;
}

export function Tag({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

export function runTone(status: string) {
  return { completed: "teal", failed: "red", interrupted: "amber", registered: "neutral", verified: "teal", mismatch: "red", missing: "red" }[status] ?? "neutral";
}

export function Status({ value }: { value: string }) {
  return <Tag tone={runTone(value)}>{value.charAt(0).toUpperCase() + value.slice(1)}</Tag>;
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "error" | "success" | "warning" }) {
  const Icon = { info: CircleHelp, error: AlertCircle, success: CheckCircle2, warning: FileWarning }[tone];
  return <div className={`notice notice-${tone}`} role={tone === "error" ? "alert" : undefined}>
    <Icon size={18} strokeWidth={1.8} aria-hidden="true" /><div>{children}</div>
  </div>;
}

export function Busy({ label = "Loading" }: { label?: string }) {
  return <div className="busy" role="status"><LoaderCircle size={18} className="spin" aria-hidden="true" />{label}</div>;
}

export function Empty({ icon = Archive, title, detail, action }: { icon?: LucideIcon; title: string; detail: string; action?: ReactNode }) {
  return <div className="empty">
    <IconBox icon={icon} tone="slate" />
    <h3>{title}</h3><p>{detail}</p>
    {action}
  </div>;
}

export function Pagination({ offset, limit, more, change }: { offset: number; limit: number; more: boolean; change: (offset: number) => void }) {
  if (!offset && !more) return null;
  return <div className="pagination" aria-label="Pagination">
    <button className="button icon-button" aria-label="Previous page" onClick={() => change(Math.max(0, offset - limit))} disabled={offset === 0}><ChevronLeft size={17} /></button>
    <span>Page {Math.floor(offset / limit) + 1}</span>
    <button className="button icon-button" aria-label="Next page" onClick={() => change(offset + limit)} disabled={!more}><ChevronRight size={17} /></button>
  </div>;
}

export function RunTable({ runs, dashboard = false }: { runs: Run[]; dashboard?: boolean }) {
  if (!runs.length) return <Empty icon={Activity} title="No experiments recorded" detail="Run a lab session or analyze a synthetic file to start a history." />;
  return <div className="table-wrap"><table>
    <thead><tr><th scope="col">Experiment</th><th scope="col">Mode</th><th scope="col">Status</th>{!dashboard && <th scope="col">Operator</th>}<th scope="col">Recorded</th></tr></thead>
    <tbody>{runs.map(run => {
      const mode = modes[run.mode];
      return <tr key={run.id}>
        <td><a className="table-link" href={`#/history/${run.id}`}><IconBox icon={mode.icon} tone={mode.tone} size="small" /><span>{run.title}</span></a></td>
        <td>{mode.name}</td><td><Status value={run.status} /></td>
        {!dashboard && <td>{run.actor_name}</td>}<td className="date-cell">{date(run.created_at)}</td>
      </tr>;
    })}</tbody>
  </table></div>;
}

export function Metric({ label, value, unit, detail }: { label: string; value?: number | string | null; unit?: string; detail?: string }) {
  return <div className="metric">
    <span>{label}</span>
    <strong>{typeof value === "string" ? value : amount(value)}{value != null && unit && <small>{unit}</small>}</strong>
    {detail && <small>{detail}</small>}
  </div>;
}
