"""Run a repeatable warm-process offline benchmark and print JSON."""
import argparse
import json
from pathlib import Path
import platform
from statistics import median
import sys
from time import process_time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from forensight.config import ASSETS
from forensight.experiments import sample_media
from forensight.fixtures import SAMPLES
from forensight.vision import analyze


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=5)
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("Use at least one repetition.")

    results = []
    for sample in SAMPLES.values():
        filename = sample["file"]
        media = sample_media(ASSETS / "samples" / filename, filename)
        analyze(media)
        observations = []
        for _ in range(args.runs):
            cpu_start = process_time()
            result = analyze(media)
            cpu_ms = (process_time() - cpu_start) * 1000
            observations.append({
                "wall_ms": result["processing_ms"], "cpu_ms": round(cpu_ms, 2),
                "mean_inference_ms": result["inference_ms"],
                "sampled_frames": result["samples"], "detection_frames": result["detection_frames"],
            })
        results.append({
            "sample": filename, "sha256": media.digest,
            "median_wall_ms": round(median(run["wall_ms"] for run in observations), 2),
            "median_cpu_ms": round(median(run["cpu_ms"] for run in observations), 2),
            "runs": observations,
        })
    peak_mib = None
    if platform.system() in {"Linux", "Darwin"}:
        import resource

        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        peak_mib = round(peak / (1024 if platform.system() == "Linux" else 1024 ** 2), 2)
    print(json.dumps({
        "architecture": platform.machine(), "python": platform.python_version(),
        "peak_process_rss_mib": peak_mib, "results": results,
    }, indent=2))


if __name__ == "__main__":
    main()
