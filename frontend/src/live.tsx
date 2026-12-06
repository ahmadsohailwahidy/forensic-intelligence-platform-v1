import { useEffect, useRef, useState } from "react";
import { Camera, LockKeyhole, Play, Square, VideoOff } from "lucide-react";
import { api, json, type Result, type Run, type User } from "./api";
import { LiveMeasurements, frameQuality, openDetector, renderBoxes, type LivePayload, type Reason, type Source } from "./live-engine";
import { Busy, Heading, IconBox, Metric, Notice, PanelHeading, Status, Tag, message } from "./ui";

type Active = {
  id: string;
  source: Source;
  started: number;
  width: number;
  height: number;
  frameRequest: number;
  detector?: Awaited<ReturnType<typeof openDetector>>;
  stream?: MediaStream;
  measurements: LiveMeasurements;
  stage: HTMLVideoElement;
  overlay: HTMLCanvasElement;
};

function mediaMessage(error: unknown, source: Source) {
  if (error instanceof DOMException && error.name === "NotAllowedError") return "Camera access was denied. Allow camera access in your browser and try again.";
  if (error instanceof DOMException && error.name === "NotFoundError") return "The browser could not find a camera.";
  if (error instanceof DOMException && error.name === "NotReadableError") return "The camera is unavailable or another application is using it.";
  if (error instanceof DOMException && error.name === "OverconstrainedError") return "The camera cannot provide the requested video settings.";
  return source === "webcam" && !navigator.mediaDevices ? "Webcam access requires HTTPS or localhost." : message(error);
}

async function beginPlayback(video: HTMLVideoElement) {
  let timer: number | undefined;
  try {
    await Promise.race([
      video.play(),
      new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error("The video did not start within 12 seconds.")), 12_000); }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

export function Live({ user }: { user: User }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef<Active | null>(null);
  const mounted = useRef(true);
  const [stage, setStage] = useState<"idle" | "starting" | "active" | "saving">("idle");
  const [source, setSource] = useState<Source>("webcam");
  const [metrics, setMetrics] = useState<Result>({});
  const [faces, setFaces] = useState<number>();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Run>();
  const [pending, setPending] = useState<LivePayload>();
  const canRun = user.role === "operator";

  async function persist(payload: LivePayload, quietly = false) {
    if (mounted.current && !quietly) {
      setPending(payload);
      setStage("saving");
    }
    try {
      const result = await api<Run>("/live", { ...json("POST", payload), keepalive: true });
      if (mounted.current && !quietly) {
        setSaved(result);
        setPending(undefined);
      }
    } catch (failure) {
      if (mounted.current && !quietly) setError(message(failure));
    } finally {
      if (mounted.current && !quietly) setStage("idle");
    }
  }

  function finish(reason: Reason, quietly = false) {
    const active = activeRef.current;
    if (!active) return;
    activeRef.current = null;
    cancelAnimationFrame(active.frameRequest);
    const dimensions = { width: active.width || active.stage.videoWidth, height: active.height || active.stage.videoHeight };
    const duration = active.started ? Math.min(600, (performance.now() - active.started) / 1000) : 0;
    active.stream?.getTracks().forEach(track => track.stop());
    active.stage.pause();
    active.stage.srcObject = null;
    active.stage.removeAttribute("src");
    active.stage.load();
    renderBoxes(active.overlay, active.overlay.width, active.overlay.height, []);
    active.detector?.close();
    const values = { ...dimensions, duration_s: Number(duration.toFixed(2)), ...active.measurements.summary() };
    if (mounted.current && !quietly) setMetrics(values);
    return persist({ id: active.id, source: active.source, reason, ...values }, quietly);
  }

  useEffect(() => {
    mounted.current = true;
    const leave = () => finish("navigation", true);
    const signOut = (event: Event) => {
      (event as CustomEvent<{ saved?: Promise<void> }>).detail.saved = leave();
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("forensight:before-logout", signOut);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("forensight:before-logout", signOut);
      leave();
    };
  }, []);

  async function start(input: Source) {
    if (activeRef.current || pending || !canRun || !videoRef.current || !overlayRef.current) return;
    if (!window.isSecureContext) {
      setError("Open the lab on localhost or over HTTPS to start a session.");
      return;
    }
    const video = videoRef.current;
    const overlay = overlayRef.current;
    const active: Active = {
      id: crypto.randomUUID(), source: input, started: 0, width: 0, height: 0, frameRequest: 0,
      measurements: new LiveMeasurements(), stage: video, overlay,
    };
    activeRef.current = active;
    setSource(input);
    setMetrics({});
    setFaces(undefined);
    setError("");
    setSaved(undefined);
    setStage("starting");
    const stillActive = () => activeRef.current === active;
    try {
      if (input === "webcam") {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Webcam access requires HTTPS or localhost.");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 960 }, height: { ideal: 720 }, facingMode: "user" }, audio: false,
        });
        if (!stillActive()) { stream.getTracks().forEach(track => track.stop()); return; }
        active.stream = stream;
        for (const track of stream.getVideoTracks()) {
          track.addEventListener("ended", () => {
            if (!stillActive()) return;
            setError("The camera disconnected. This session ended early and its available measurements were saved.");
            finish("device_disconnected");
          }, { once: true });
        }
        video.srcObject = stream;
        video.loop = false;
      } else {
        video.src = "/samples/scan-sequence.mp4";
        video.loop = true;
      }
      await beginPlayback(video);
      if (!stillActive()) return;

      const detector = await openDetector();
      if (!stillActive()) { detector.close(); return; }
      active.detector = detector;
      const thumbnail = document.createElement("canvas");
      thumbnail.width = 160;
      thumbnail.height = 120;
      const context = thumbnail.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("This browser cannot measure image quality.");
      let lastSample = -Infinity;
      let lastTime = -1;
      active.started = performance.now();
      setStage("active");

      const tick = (clock: number) => {
        if (!stillActive()) return;
        if (clock - active.started >= 600_000) { finish("session_limit"); return; }
        if (clock - lastSample >= 100 && video.currentTime !== lastTime && video.readyState >= 2) {
          try {
            lastSample = clock;
            lastTime = video.currentTime;
            const width = active.width = video.videoWidth;
            const height = active.height = video.videoHeight;
            const t0 = performance.now();
            const detections = detector.detectForVideo(video, clock).detections;
            const inference_ms = performance.now() - t0;
            const boxes = detections.flatMap(detection => detection.boundingBox ? [detection.boundingBox] : []);
            context.drawImage(video, 0, 0, thumbnail.width, thumbnail.height);
            const quality = frameQuality(context.getImageData(0, 0, thumbnail.width, thumbnail.height).data, thumbnail.width, thumbnail.height);
            active.measurements.capture({ at: clock, faces: boxes.length, inference_ms, ...quality });
            renderBoxes(overlay, width, height, boxes);
            setFaces(boxes.length);
            setMetrics({ width, height, ...active.measurements.summary() });
          } catch {
            setError("Frame processing stopped. The measurements collected so far will be saved.");
            finish("processing_error");
            return;
          }
        }
        active.frameRequest = requestAnimationFrame(tick);
      };
      active.frameRequest = requestAnimationFrame(tick);
    } catch (failure) {
      if (!stillActive()) return;
      setError(mediaMessage(failure, input));
      finish("setup_error");
    }
  }

  const active = stage === "active";
  const busy = stage === "starting" || stage === "saving";

  return <div className="page flow">
    <Heading title="Real-Time Lab" text="Measure non-identifying face detection, image quality, and timing in a live video session." action={<Tag tone="teal">Measurement</Tag>} />
    {!canRun && <Notice>Operators can start video sessions. <a href="#/history/live">View recorded sessions</a>.</Notice>}
    <div className="lab-layout live-layout">
      <section className="panel padded flow compact">
        <PanelHeading title="Video workstation" text={source === "webcam" ? "Webcam input" : "Reference video input"}
          action={<Tag tone={active ? "teal" : "neutral"}><span className="status-dot" />{active ? "Processing" : stage === "starting" ? "Connecting" : "Idle"}</Tag>} />
        <div className="video-stage">
          <video ref={videoRef} muted playsInline aria-label="Real-time video preview" />
          <canvas ref={overlayRef} aria-hidden="true" />
          {!active && <div className="video-idle"><VideoOff size={32} strokeWidth={1.45} /><strong>{stage === "starting" ? "Preparing video and detector" : "Video preview is idle"}</strong></div>}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {canRun && <div className="actions">
          {active
            ? <button className="button primary" onClick={() => finish("operator_stop")}><Square size={15} />Stop and save</button>
            : <>
              <button className="button primary" onClick={() => void start("webcam")} disabled={busy || !!pending}><Camera size={17} />Start webcam</button>
              <button className="button secondary" onClick={() => void start("sample-feed")} disabled={busy || !!pending}><Play size={17} />Use sample feed</button>
              {stage === "starting" && <button className="button secondary" onClick={() => finish("operator_stop")}>Cancel</button>}
              {stage === "saving" && <Busy label="Saving session" />}
              {stage === "idle" && pending && <button className="button secondary" onClick={() => { setError(""); void persist(pending); }}>Retry saving</button>}
            </>}
        </div>}
        {saved && <div className="inline-meta"><a className="button secondary small" href={`#/history/${saved.id}`}>Open saved session</a><Status value={saved.status} /></div>}
      </section>
      <section className="panel padded flow compact">
        <PanelHeading title="Session measurements" text="Samples are taken at up to 10 Hz. Timing jitter is the variation between samples." />
        <div className="metrics-grid live-metrics">
          <Metric label="Faces in view" value={faces} />
          <Metric label="Samples measured" value={metrics.samples} />
          <Metric label="Sampling rate" value={metrics.sampling_fps} unit="fps" />
          <Metric label="Mean inference" value={metrics.inference_ms} unit="ms" />
          <Metric label="Mean brightness" value={metrics.brightness} unit="/255" />
          <Metric label="Sharpness index" value={metrics.sharpness} />
          <Metric label="Timing jitter" value={metrics.jitter_ms} unit="ms" />
          <Metric label="Detection coverage" value={metrics.samples ? metrics.detection_frames + " / " + metrics.samples : undefined} />
        </div>
        <div className="privacy"><IconBox icon={LockKeyhole} tone="teal" size="small" /><p>Video stays in your browser. Only session totals and quality measurements are saved.</p></div>
      </section>
    </div>
  </div>;
}
