# ForenSight evaluation

The release was tested on Linux x86-64 with three visible logical CPUs on an AMD EPYC 9V74 host, Python 3.12.14, Node.js 24, and Chromium 156.0.8078.79. The browser suite used a running FastAPI server backed by PostgreSQL 16. Python tests used isolated SQLite databases. The reference media and raw records in [results](results/) support repetition.

## Acceptance results

| Requirement | Verification | Result |
| --- | --- | --- |
| R1. Login and access | Valid and invalid credentials, cookies, logout, rejected cross-origin write, role changes and session revocation | Passed |
| R2. Real-Time Lab | Reference video detected a face. Browser camera APIs exercised with a simulated camera, including permission denial and a dispatched disconnect. Saved payload contains no raw frames. | Passed in Chromium with simulated input |
| R3. Offline Lab | Valid JPEG, PNG, MP4 and WebM processed. The sample clip produced 24 measured frames. A mismatched file signature was rejected and recorded. | Passed |
| R4. Matching Lab | Near, far, uncertain and invalid pairs returned their predefined outcomes. Boundary cases were tested at 0.20 and 0.55. | Passed |
| R5. Evidence integrity | A registered file matched the original digest. A one-byte change and a missing file were detected. Retrieval and analysis rejected changed content. | Passed |
| R6. Dashboard and history | Mode selection, saved runs, viewports, and activity records. | Passed |
| R7. Analyst review and reports | The analyst saved an attributed note and downloaded an offline report containing offline rows. Operator report access was refused. | Passed |
| R8. Administration and audit | Account creation, disabled or changed role flow, last-administrator protection, and audit visibility. | Passed |
| Database | Alembic upgraded a fresh PostgreSQL 16 database. The browser suite persisted records in it. | Passed |

Automated suites passed **9 Pytest cases**, **3 Vitest cases**, and **6 Playwright workflows**. TypeScript checking and the Vite production build also passed.

## Offline measurements

Five measured repetitions per input followed one warm-up per input. Wall time covers the decoder, detector initialization, and sampled analysis. CPU time is the process-wide time consumed by the same operation. Peak resident memory was 179.53 MiB for the offline benchmark process.

| Sample | Frames with a detected face / sampled frames | Median wall time (ms) | Median CPU time (ms) |
| --- | ---: | ---: | ---: |
| Studio portrait | 1 / 1 | 15.49 | 15.23 |
| Scan sequence (MP4) | 16 / 24 | 521.35 | 774.62 |
| Calibration grid | 0 / 1 | 10.47 | 10.67 |

The WebM compatibility check used a VP9 transcode of the same reference clip and returned 16 detections across 24 sampled frames. [Offline trial records](results/offline.json)

## Real-Time measurements

The built-in MP4 was played through the browser's live-processing path in three sessions. The loop collects fresh decoded video frames at up to 10 samples per second. Each run started measurement after loading the local model. Live inference includes the timed detector call and excludes drawing. The simulated browser camera verified permission, capture, and session cleanup separately.

| Trial | Duration (s) | Detected / sampled | Sampling rate (fps) | Mean inference (ms) | Timing jitter (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 6.45 | 39 / 62 | 9.56 | 15.14 | 10.50 |
| 2 | 6.28 | 40 / 62 | 9.73 | 9.79 | 6.13 |
| 3 | 6.28 | 38 / 61 | 9.70 | 11.11 | 6.42 |

Live CPU and memory were outside this benchmark. Hardware webcam behavior and timing on the team's Windows machine remain to be measured. Browser refresh, power loss, or a network failure can prevent delivery of the last live summary. From an open page, a failed save can be retried with the original session ID. [Real-Time trial records](results/live.json)

## Simulation results

| Scenario | Distance | Expected and computed outcome |
| --- | ---: | --- |
| Repeat specimen | 0.0510 | Possible Match |
| Different specimens | 0.8925 | No Match |
| Ambiguous distance | 0.3092 | Inconclusive |
| Incomplete specimen | Unavailable | Processing Error |

The agreement refers to four fixed teaching fixtures. Face counts in the media tests report detector behavior on the supplied examples. The evaluation measures these examples and timings in the stated environment. A larger annotated collection and a device-specific benchmark would be required for a broader study.

## Reproduce the results

Run the automated suites and a demo server from the [setup guide](../README.md). Run these commands from the project root.

```sh
python scripts/benchmark_offline.py --runs 5
node scripts/benchmark_live.mjs
```

`FORENSIGHT_TEST_URL` and `FORENSIGHT_CHROMIUM` can point the browser scripts to a different local server or Chromium binary. To repeat the camera-input test with the included clip, use the path of the generated file for `FORENSIGHT_TEST_CAMERA`.

```sh
ffmpeg -i assets/samples/scan-sequence.mp4 -vf scale=360:360,fps=12 -pix_fmt yuv420p forensight-camera.y4m
```
