import { amount, Metric, metricNames, metricUnits } from "./ui";
import type { Result } from "./api";

export function Measurements({ result, live = false }: { result: Result; live?: boolean }) {
  const keys = live
    ? ["sampling_fps", "inference_ms", "jitter_ms", "brightness", "sharpness", "duration_s"] as const
    : ["processing_ms", "inference_ms", "source_fps", "brightness", "sharpness", "duration_s"] as const;
  return <>
    <div className="metrics-grid">
      <Metric label="Resolution" value={result.width && result.height ? result.width + " × " + result.height : undefined} unit="px" />
      <Metric label={live ? "Detection coverage" : "Frames with faces"} value={result.samples ? result.detection_frames + " / " + result.samples : "0 / 0"} />
      <Metric label="Most faces in one frame" value={result.max_faces} />
      {keys.filter(key => key !== "source_fps" || result.source_fps != null).filter(key => key !== "duration_s" || result.duration_s != null).map(key =>
        <Metric key={key} label={metricNames[key]} value={result[key]} unit={metricUnits[key]} />
      )}
    </div>
    {result.frames && result.frames.length > 0 && <details className="frame-details">
      <summary>Sampled frame measurements ({result.frames.length})</summary>
      <div className="table-wrap"><table>
        <thead><tr><th scope="col">Time (s)</th><th scope="col">Faces</th><th scope="col">Brightness (/255)</th><th scope="col">Sharpness index</th><th scope="col">Inference (ms)</th></tr></thead>
        <tbody>{result.frames.map(frame => <tr key={frame.time_s}>
          <td>{amount(frame.time_s)}</td><td>{frame.faces}</td><td>{amount(frame.brightness)}</td><td>{amount(frame.sharpness)}</td><td>{amount(frame.inference_ms)}</td>
        </tr>)}</tbody>
      </table></div>
    </details>}
  </>;
}
