# ForenSight requirements and design

Version 1.0 implements the core of the Kabul Polytechnic University undergraduate proposal. The proposal's webcam and offline workflows have equal priority. Both create records labelled as measurements. The matching module creates records labelled as simulations.

## Functional requirements and use cases

| ID | Actor | Trigger and result |
| --- | --- | --- |
| R1 | All roles | Sign in with a lab account. The server issues an expiring, revocable session. Administered accounts have a single role. |
| R2 | Operator | Start webcam capture with browser permission, view face boxes and aggregate quality, stop or recover from a disconnect, and save session totals. |
| R3 | Operator | Select an included reference, submit explicitly synthetic JPEG, PNG, MP4, or WebM media, or choose registered evidence. Inspect results and failed runs in history. |
| R4 | Operator | Choose a fictional vector pair, compute its outcome, and compare it with the fixture's independently assigned expected outcome. |
| R5 | Operator | Register a synthetic file with provenance. The record receives a UUID and SHA-256 digest. Authenticated lab users can verify stored content and download intact files. |
| R6 | All roles | Read the dashboard and filter history by mode. Open an individual run and inspect its source, results, and notes. |
| R7 | Analyst | Add an attributed review note to a saved run. Export independent mode reports as CSV or JSON or print them. Administrators can also view and export reports. |
| R8 | Administrator | Create, disable, reassign, or reset other lab accounts. Inspect the audit log, lab settings, and module status. |

## Constraints

- Browser video requires permission and a secure context such as localhost or HTTPS. Live input is processed in browser memory. The API accepts aggregate metrics, resolution, duration, and a stop reason.
- Synthetic uploads require operator attestation. Each upload is capped at 32 MiB. Images and sampled video frames are limited to 12 megapixels and videos to 120 seconds. Original offline upload bytes are normally deleted after analysis. Explicit evidence registration preserves an independent original and its registered digest.
- Report computations keep Real-Time, Offline, and Synthetic Matching runs separate. Processing errors appear in history. Completed-run means are computed only for runs that recorded the corresponding value.
- The research prototype covers face presence, quality measurements, and fictional vectors. Operational surveillance, identification, alerts, and forensic analyses for fingerprint or DNA are outside this release.

## Architecture

```mermaid
flowchart LR
  User["Researcher"] --> UI["React workspace"]
  Camera["Webcam or reference stream"] --> Browser["Browser detector and quality measures"]
  Browser -->|"Aggregates only"| API["FastAPI modular monolith"]
  UI -->|"Synthetic files, reviews, and queries"| API
  API --> Auth["Authentication and roles"]
  API --> Labs["Offline engine and synthetic scenarios"]
  API --> Evidence["Evidence storage and integrity"]
  API --> Reports["Reports and audit"]
  Auth --> DB[("PostgreSQL")]
  Labs --> DB
  Evidence --> DB
  Evidence --> Files[("Local synthetic files")]
  Reports --> DB
```

React renders the workspace. FastAPI routes define authorization and application workflows. `vision.py` handles file validation, decode, and frame metrics. `fixtures.py` owns the versioned teaching scenarios. `models.py` and Alembic maintain relational data. `evidence.py` owns file registration, integrity checks, and retrieval. Adding a new research mode requires its own input contract, results, acceptance cases, and report semantics.

### Data and authorization

`users` authenticate through Argon2 password hashes. `web_sessions` contains SHA-256 digests of opaque session tokens with expiry. Browser cookies are HttpOnly and SameSite Strict. Account role or credential changes revoke existing sessions. Authentication failures and administrative state changes are audited.

`runs` stores the research mode, source, completion state, actor and measured or simulated fields. `reviews` links attributed analyst observations to runs. `evidence` links an immutable expected digest and provenance to a file named by UUID in private storage. `audit_events` stores operations and timestamps. `lab_settings` holds the workspace display name and description.

## Measurement methods

- The browser runs MediaPipe BlazeFace short-range v1 with a confidence floor of 0.50 and a sampling cap of 10 Hz. Processing rate is calculated between the first and last sampled frames. Jitter is the population standard deviation of the measured inter-sample intervals. Inference time includes the browser detector call and excludes rendering.
- The offline engine opens the input with Pillow or OpenCV/FFmpeg and checks its declared size and decoded dimensions. A still uses one frame. A video uses up to 24 uniformly spaced frame indices. At the detector input, offline frames longer than 720 pixels on an edge are resized while preserving aspect ratio.
- Mean luma and the variance of a four-neighbor Laplacian are evaluated on a 160 × 120 luma image. The resulting sharpness index is sensitive to scene structure, so values should be compared on equivalent inputs. Different transports and live versus offline preprocessing can affect direct comparisons.
- Matching uses Euclidean distance over four hand-authored features. Distance at or below 0.20 yields Possible Match. Distance at or above 0.55 yields No Match. Values inside the gap produce Inconclusive. A missing or invalid vector produces Processing Error.
- Evidence verification recomputes SHA-256 over stored bytes. The comparison detects changed or missing content relative to the recorded digest. Local storage and the audit table are administered by the lab.

## Sources

- Face detection, recognition, and evaluation terminology. [NIST Face Technology Evaluations](https://pages.nist.gov/frvt/)
- Browser permissions and video capture. [MDN getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- Detection runtime, inputs, and assets. [MediaPipe Face Detector](https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector)
- Application security requirements used as design references. [OWASP ASVS](https://asvs.owasp.org/)
