# THE FIRELINE

THE FIRELINE is a local planning prototype for exploring wildfire response scenarios. It is intended for hackathon demonstrations, interface development, and technical evaluation. It is not an operational decision tool.

The app keeps two approaches separate: a deterministic rule-based demonstration for stepping through a fire grid, and an experimental trained model that accepts a complete set of gridded inputs. The simulator does not feed the AI model, and the AI forecast does not silently fall back to the simulator.

## What you can do

- **Overview** summarizes the selected run, its current grid, calculated run metrics, and the separate rule-based forward forecast when a run is available.
- **Live Simulation** starts a documented synthetic demo or a compatible run, submits its inputs to the simulation API, and lets you inspect and step through the frames returned by the backend. Completed versioned runs can be saved to Reports.
- **Scenarios** compares response-plan runs from the same starting grid and conditions. Only explicitly supplied contained cells vary by plan. Results are simulation outputs, not recommendations.
- **Dataset Inspector** reads uploaded CSV or JSON contents and displays fields, types, dimensions, missing-value counts, and sample values. Inspection and field mapping do not send data to the simulator or AI model.
- **AI Forecast** accepts a JSON file containing every required 64×64 input grid, validates it, and calls the trained-model endpoint. It displays uncalibrated scores and a thresholded mask from the API response.
- **Reports** lists saved versioned simulation runs and available legacy reports. Versioned reports are stored locally by the backend; AI forecasts are not represented as simulation results.
- **Settings** shows rule-based demo settings and the backend/model health response. AI status is reported by the backend; no browser API key is needed.

## How the parts fit together

The React/Vite frontend calls a local FastAPI service. The versioned simulation endpoints use a deterministic rule-based simulator. The AI endpoint loads the packaged PyTorch SmallUNet artifact and its matching metadata, applies the preprocessing recorded by the project, and returns scores and a threshold mask. The AI model and rule-based simulator are separate services and are not interchangeable.

Saved versioned reports and legacy reports are JSON files on the local machine under `data/reports/`. Dataset uploads are kept under `data/uploads/`. Those directories are intentionally ignored by Git. The project does not include the U.S. training dataset.

## Run on Fedora or Linux

Install the system tools:

```bash
sudo dnf install -y git python3 python3-devel gcc gcc-c++ nodejs npm
```

Clone the private repository and install the backend dependencies:

```bash
git clone https://github.com/Saifullah007df/the-fireline-ooty.git
cd the-fireline-ooty
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt
```

In a terminal opened at the project root, start FastAPI:

```bash
source .venv/bin/activate
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

In a second terminal, start the frontend:

```bash
cd the-fireline-ooty/frontend
npm ci
cp ../.env.example .env.local
npm run dev -- --host 127.0.0.1
```

Open <http://127.0.0.1:5173>. The backend API documentation is at <http://127.0.0.1:8000/docs>. `.env.example` only sets the frontend's local backend URL. Backend options, including model paths and allowed browser origins, are documented in `backend/.env.example`. Keep real secrets out of frontend configuration.

The API defaults to the model files in `model/`. To override them, set `FIRELINE_MODEL_PATH` and `FIRELINE_MODEL_METADATA_PATH` in the backend process environment. `FIRELINE_ALLOWED_ORIGINS` controls allowed browser origins. If the artifact or metadata cannot be loaded, health reports the model as unavailable and AI forecast requests fail clearly; the app does not substitute demo predictions.

## AI forecast input

A request needs `observed_at`, `grid_size: 64`, and exactly 12 named, row-major grids, each with 64 rows and 64 columns. Provide real, spatially aligned values from a suitable source; do not use the blank template as data. The feature names and order come from `model/fireline_model_metadata.json`:

1. `NDVI`
2. `PrevFireMask`
3. `elevation`
4. `erc`
5. `pdsi`
6. `population`
7. `pr`
8. `sph`
9. `th`
10. `tmmn`
11. `tmmx`
12. `vs`

This is the blank-template shape. Its empty grids are placeholders and the file is **not** ready to submit. Fill every named grid with 64 rows of 64 numeric values (or `null` only for individual missing cells), and provide a verified timestamp with a timezone.

```json
{
  "observed_at": "",
  "grid_size": 64,
  "grids": {
    "NDVI": [],
    "PrevFireMask": [],
    "elevation": [],
    "erc": [],
    "pdsi": [],
    "population": [],
    "pr": [],
    "sph": [],
    "th": [],
    "tmmn": [],
    "tmmx": [],
    "vs": []
  }
}
```
The AI Forecast page downloads this same blank structure. The endpoint rejects it until the timestamp and all 12 real grids are supplied. A synthetic timestamp used by an automation fixture is test metadata, not an observed date.

The response includes a raw score grid and a binary fire mask derived using the saved metadata threshold. Scores are **uncalibrated** and must not be read as probabilities. The packaged model was trained on the U.S. Next Day Wildfire Spread dataset from 2012–2020. It has not been validated for Ooty/Nilgiris or operational firefighting. A meaningful local assessment needs complete, aligned grids with verified units, genuine observation timestamps, and local observed outcomes for evaluation.

## Automated end-to-end tests

The Playwright suite is in `tests/e2e`. It exercises the browser UI and local APIs and writes a report, logs, traces, screenshots, and videos to a new run folder. Install its dependencies once:

```bash
cd tests/e2e
npm ci
npx playwright install chromium
```

The suite expects the test services on ports 5174/5175 and 8765/8766. Use an isolated project copy and isolated report storage for test backends; do not point test runs at personal report data. Set `E2E_AI_FILE` to a complete schema-valid grid JSON file to exercise a successful AI request. Invalid-input and model-unavailable checks do not require that file. Then run:

```bash
E2E_ARTIFACT_DIR="../../artifacts/e2e/$(date -u +%Y%m%dT%H%M%SZ)" \
E2E_AI_FILE="/path/to/verified-grid-input.json" \
npm test
```

The test runner writes `TEST_REPORT.md`, videos, and supporting evidence into the selected artifact directory. Test outputs are ignored by Git. The latest checked-in-workspace report at preparation time is `artifacts/e2e/20261220T010407Z/TEST_REPORT.md`: it records **16 PASS, 0 FAIL, 0 BLOCKED**, including responsive checks. Its successful AI UI test used a separate automation-only copy of the existing grid arrays; only `observed_at` was changed to a documented synthetic fixture timestamp. That timestamp was not treated as a real observation time. Earlier run artifacts are not part of this repository.

## Limitations and next steps

- The simulator is a deterministic software demonstration, not a validated fire-behavior model or firefighting advice.
- Plan comparison does not model actual crews, resource use, travel distance, or verified containment time. Such measures remain unavailable or not calculated.
- The AI model's outputs are uncalibrated scores. Its U.S. training data (2012–2020) does not establish performance in Ooty/Nilgiris, and it has not been validated for operational firefighting.
- A useful local AI evaluation still needs genuine, timestamped, spatially aligned 64×64 input grids for all 12 features, verified units and provenance, plus observed future fire outcomes for held-out evaluation.
- Dataset inspection describes uploaded CSV/JSON data but does not automatically convert it into model grids.
- The project has no live sensor connection, remote sync, radio link, or operational deployment workflow.
- The checked end-to-end report is one test run; rerun the suite after code or environment changes.
