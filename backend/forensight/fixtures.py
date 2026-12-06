"""Fixed teaching vectors and independently assigned expected outcomes."""
from dataclasses import dataclass
from math import dist, isfinite


@dataclass(frozen=True)
class Scenario:
    slug: str
    name: str
    description: str
    left: str
    right: str
    expected: str


VECTORS = {
    "SYN-014A": (0.24, 0.52, 0.31, 0.73),
    "SYN-014B": (0.26, 0.55, 0.29, 0.70),
    "SYN-027A": (0.86, 0.25, 0.79, 0.40),
    "SYN-032A": (0.43, 0.67, 0.40, 0.56),
    "SYN-040X": None,
}
SCENARIOS = {
    case.slug: case for case in (
        Scenario("near", "Repeat specimen", "Two constructed observations of the same fictional specimen.",
                 "SYN-014A", "SYN-014B", "Possible Match"),
        Scenario("far", "Different specimens", "Two constructed vectors from independently defined specimens.",
                 "SYN-014A", "SYN-027A", "No Match"),
        Scenario("boundary", "Ambiguous distance", "A deliberately ambiguous pair inside the uncertainty interval.",
                 "SYN-014A", "SYN-032A", "Inconclusive"),
        Scenario("invalid", "Incomplete specimen", "The second fictional specimen has a missing vector.",
                 "SYN-014A", "SYN-040X", "Processing Error"),
    )
}
THRESHOLDS = {"possible_max": 0.2, "no_match_min": 0.55}

SAMPLES = {
    "portrait": {
        "id": "portrait", "name": "Studio portrait", "file": "studio-portrait.jpg", "kind": "Image",
        "description": "A front-facing, computer-generated fictional subject under even lighting.",
        "provenance": "ImageGen synthetic 3D-rendered portrait with no source photograph.",
    },
    "clip": {
        "id": "clip", "name": "Scan sequence", "file": "scan-sequence.mp4", "kind": "Video",
        "description": "A six-second sequence with empty frames and a synthetic subject under varying exposure.",
        "provenance": "Procedural six-second clip derived from the studio portrait and generated patterns.",
    },
    "pattern": {
        "id": "pattern", "name": "Calibration grid", "file": "calibration-grid.png", "kind": "Image",
        "description": "A procedural geometric target for checking detection behavior on a face-free sample.",
        "provenance": "Procedural drawing created from flat shapes. Ground truth contains zero faces.",
    },
}


def compare(left: tuple | None, right: tuple | None) -> tuple[str, float | None]:
    valid = lambda vector: vector is not None and len(vector) == 4 and all(isfinite(v) and 0 <= v <= 1 for v in vector)
    if not (valid(left) and valid(right)):
        return "Processing Error", None
    distance = dist(left, right)
    if distance <= THRESHOLDS["possible_max"]:
        return "Possible Match", distance
    if distance >= THRESHOLDS["no_match_min"]:
        return "No Match", distance
    return "Inconclusive", distance


def simulate(scenario: Scenario) -> dict:
    left, right = VECTORS[scenario.left], VECTORS[scenario.right]
    outcome, distance = compare(left, right)
    return {
        "scenario_id": scenario.slug, "left_id": scenario.left, "right_id": scenario.right,
        "left_vector": left, "right_vector": right, "expected": scenario.expected, "outcome": outcome,
        "agreed": outcome == scenario.expected, "distance": round(distance, 6) if distance is not None else None,
        "thresholds": THRESHOLDS, "method": "Euclidean distance on four hand-authored features",
        "error": "The second fixture has no vector." if outcome == "Processing Error" else None,
    }
