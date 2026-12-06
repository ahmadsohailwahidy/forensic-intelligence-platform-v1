# ForenSight

ForenSight is a local undergraduate research laboratory for non-identifying face detection, controlled synthetic experiments, and digital evidence integrity. It includes a React and TypeScript interface, a FastAPI application, PostgreSQL with Alembic, and an optional SQLite mode for one-computer demonstrations.

## Start the lab

### Local release

Install Python 3.12 and extract the project archive. The release includes the built web interface and model.

```sh
python -m venv .venv
```

Activate with `source .venv/bin/activate` on macOS or Linux. On Windows PowerShell, use `.\.venv\Scripts\Activate.ps1`. Then run

```sh
python -m pip install -r backend/requirements.txt
python scripts/run_lab.py --demo
```

Open [http://localhost:3000](http://localhost:3000) after the server starts. The sign-in page has buttons for Operator, Analyst, and Administrator. The local launcher uses SQLite unless `FORENSIGHT_DATABASE_URL` points to PostgreSQL. If port 3000 is occupied, pass `--port 3001` and use that port in the browser.

### PostgreSQL with Docker Compose

Install the Python dependencies from the local release steps, then start PostgreSQL with Docker and Compose.

```sh
docker compose up -d --wait
```

Set the database URL and run the same launcher. For macOS or Linux, use

```sh
export FORENSIGHT_DATABASE_URL=postgresql+psycopg://forensight:forensight-local-database@127.0.0.1:5438/forensight
python scripts/run_lab.py --demo
```

For Windows PowerShell, use

```powershell
$env:FORENSIGHT_DATABASE_URL = "postgresql+psycopg://forensight:forensight-local-database@127.0.0.1:5438/forensight"
python scripts/run_lab.py --demo
```

The launcher applies the schema migration, initializes the demo accounts, and serves the built interface on port 3000. `docker compose down` stops PostgreSQL and keeps its data volume. You can change the PostgreSQL port and password in a local copy of `.env.example` named `.env`. Use those same settings in the database URL. Set `FORENSIGHT_DATA_DIR` to locate the application files in a separate directory when needed.

The classroom accounts use fixed demo passwords and the launcher binds to loopback. For a non-demo lab, start with a fresh database and evidence directory, omit `--demo`, and set `FORENSIGHT_ADMIN_PASSWORD` to a unique password with at least 12 characters. Set a unique database password before initializing a PostgreSQL volume. If serving a lab over HTTPS, enable `FORENSIGHT_SECURE_COOKIE=1`. Keep the database and the application evidence directory together when backing up or restoring a lab.

### Rebuild the frontend

Install Node.js 22.12 or later and run `npm ci` followed by `npm run build`. The build stages the bundled samples, detector model and browser WebAssembly files into `frontend/dist`.

For development, run `python scripts/run_lab.py --demo --port 3100` and `npm run dev` in separate terminals. The Vite frontend at port 3000 proxies requests to the local API at 3100. API definitions are available at `/openapi.json`.

## Demonstrate the project

1. Sign in as **Operator**. Open **Real-Time Lab** and select **Use sample feed** for a repeatable demonstration or **Start webcam** to use your own camera. Wait for measurements, stop the session, and open the saved record.
2. In **Offline Lab**, analyze **Studio portrait**, **Scan sequence**, and **Calibration grid**. Open the video frame table to inspect sampled timestamps. For a file-validation exercise, use a text file named `invalid.png` and confirm it is a synthetic test input.
3. Open **Matching Lab** and run each predefined scenario. Compare each expected outcome with the computed outcome.
4. Download a file from **Synthetic Dataset**. Register it in **Evidence Vault**, enter its provenance, and select **Verify SHA-256**. Save the evidence ID.
5. Sign out and choose **Analyst**. Open an experiment in **Experiment History**, add a review, and export the separate reports. Switch to **Administrator** to inspect the audit log and manage accounts.

## Included documentation

- [Requirements, design and use cases](docs/Requirements-and-Design.md)
- [Evaluation and acceptance results](docs/Evaluation.md)
- [گزارش نهایی به دری](docs/ForenSight-Final-Report-Dari.pdf)
- [Asset provenance](assets/ATTRIBUTION.md)

## Verify a build

```sh
python -m pip install -r backend/requirements-dev.txt
python -m pytest --import-mode=importlib -o pythonpath=backend backend/tests
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The browser suite requires a running demo workspace at port 3000. Use a separate test database or data directory because the suite writes records. Set `FORENSIGHT_TEST_URL` for another local port. The default browser test uses a simulated video device. For a repeatable synthetic webcam stream, use FFmpeg to convert the sample to Y4M and set `FORENSIGHT_TEST_CAMERA` to that file's absolute path. See the evaluation guide for the benchmark commands and findings.
