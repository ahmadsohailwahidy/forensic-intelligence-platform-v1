export type Role = "administrator" | "operator" | "analyst";
export type Mode = "live" | "offline" | "synthetic";
export type RunStatus = "completed" | "failed" | "interrupted";
export type Outcome = "Possible Match" | "No Match" | "Inconclusive" | "Processing Error";

export type User = {
  id: string;
  username: string;
  name: string;
  role: Role;
  active: boolean;
  created_at: string;
};

export type Frame = {
  time_s: number;
  faces: number;
  brightness: number;
  sharpness: number;
  inference_ms: number;
};

export type Result = {
  error?: string | null;
  reason?: string;
  width?: number;
  height?: number;
  duration_s?: number | null;
  samples?: number;
  detection_frames?: number;
  max_faces?: number;
  brightness?: number | null;
  sharpness?: number | null;
  inference_ms?: number | null;
  sampling_fps?: number | null;
  jitter_ms?: number | null;
  source_fps?: number | null;
  processing_ms?: number;
  detector?: string;
  sha256?: string;
  media_type?: string;
  frames?: Frame[];
  expected?: Outcome;
  outcome?: Outcome;
  agreed?: boolean;
  distance?: number | null;
  left_id?: string;
  right_id?: string;
  left_vector?: number[] | null;
  right_vector?: number[] | null;
  thresholds?: Thresholds;
  method?: string;
};

export type Review = { id: string; actor_name: string; note: string; created_at: string };
export type Run = {
  id: string;
  title: string;
  mode: Mode;
  kind: "measurement" | "simulation";
  status: RunStatus;
  source: string;
  actor_name: string;
  created_at: string;
  result: Result;
  reviews?: Review[];
};

export type Evidence = {
  id: string;
  title: string;
  filename: string;
  media_type: string;
  size: number;
  sha256: string;
  integrity: "registered" | "verified" | "mismatch" | "missing";
  provenance: string;
  last_verified_at: string | null;
  actor_name: string;
  created_at: string;
};

export type Sample = {
  id: string;
  name: string;
  file: string;
  kind: "Image" | "Video";
  description: string;
  provenance: string;
};

export type Scenario = { slug: string; name: string; description: string; left: string; right: string; expected: Outcome };
export type Thresholds = { possible_max: number; no_match_min: number };
export type Page<T> = { items: T[]; has_more: boolean };
export type Lab = { name: string; description: string; offline_model: boolean; database: string };
export type Dashboard = { counts: Record<Mode, number>; evidence: number; verified: number; reviews: number; recent: Run[] };
export type Audit = { id: string; action: string; actor: string; target: string; detail: string; created_at: string };
export type Report = {
  mode: Mode;
  kind: Run["kind"];
  generated_at: string;
  total: number;
  statuses: Partial<Record<RunStatus, number>>;
  metrics: Record<string, { mean: number; runs: number }>;
  outcomes: Partial<Record<Outcome, number>>;
  reviews: number;
  limitations: string;
  rows: (Run & { review_count: number })[];
};

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly runId?: string) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api" + path, init);
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !["/auth/login", "/auth/me"].includes(path)) {
      window.dispatchEvent(new Event("forensight:session-expired"));
    }
    const detail = payload?.detail;
    const issue = payload?.issues?.[0];
    const message = issue ? detail + " " + issue.message : typeof detail === "string" ? detail : detail?.message;
    throw new ApiError(response.status, message || "The laboratory could not complete the request.", detail?.run_id);
  }
  if (!payload) throw new Error("The laboratory returned an unreadable response.");
  return payload as T;
}

export function json(method: string, data: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}

export function downloadJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
