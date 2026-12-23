# ChargeWise

![ChargeWise](ui/assets/logo-lockup.svg)

**Multi-Seasonal EV Charging Demand Forecasting and Intelligent Charging Optimization**  
DS-473 Time Series Analysis · Air University  
Chaudhry Ibrahim Asad Khan · 242879 · Group 16

ChargeWise predicts the next 24 elapsed hours of recorded electricity demand at Caltech California Garage 01 and uses separate forecasts of vehicle arrivals to schedule charging. Historic demand is measured. The charging replay is a counterfactual scenario using recorded arrivals and departures where matched, driver request revisions only when available, and training-period estimates for missing inputs.

## Objectives and presentation

Study daily and weekly dependence, compare seasonal benchmarks with statistical and tree-based models, quantify forecast uncertainty, and evaluate whether arrival reservations improve driver service under a shared electrical capacity.

| Overview | Forecast Lab |
|---|---|
| ![Overview](reports/screenshots/overview-1366.png) | ![Forecast Lab](reports/screenshots/lab-1366.png) |
| **Demand Patterns** | **Charging Simulator** |
| ![Demand Patterns](reports/screenshots/patterns-1366.png) | ![Charging Simulator](reports/screenshots/simulator-1366.png) |

## Streamlit Community Cloud

Use repository **ChargeWise**, branch `main`, entry point `app.py`, and Python **3.13**. No secrets are necessary to display the saved study or run custom replay scenarios. The app includes the processed data and frozen forecasts, so installation does not require the raw ACN archive or a model training run.

The optional `ACN_API_TOKEN` is for reproducing metadata acquisition offline. Do not publish the token or the raw downloads. The upstream archive has no standalone redistribution license; the deployment includes only the processed, pseudonymous research and replay inputs required by the application. See the [source dataset](https://ev.caltech.edu/dataset.html) and [archive](https://github.com/tongxin-li/ACN-Data-Static).

For a fresh local installation with Python 3.13:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m streamlit run app.py
```

On Linux use `.venv/bin/python` instead. For the notebook install `requirements-notebook.txt`. On Windows, double-click `Launch_ChargeWise.bat` for the offline presentation after installing dependencies.

To update the deployed app, commit the intended changes and push to `main`. Streamlit watches that branch. Use its app-management menu to reboot after a configuration change. Before a presentation, open the deployed app to wake it and keep the local launch script as a backup.

## Open the prepared presentation

Run this from the project folder in PowerShell. The verified data and trained results are already on disk.

```powershell
.\.venv\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1 --server.port 8516
```

Open [ChargeWise on this computer](http://127.0.0.1:8516). It opens on **20 November 2019**, a held-out day where reserving room for expected arrivals changed the schedule. The [Round 3 audit](reports/round3_audit.md) records the measured-energy bug and the matched charging results. [ROUND3_DEMO.md](ROUND3_DEMO.md), [DEMO.md](DEMO.md) and the [Round 3 screenshots](reports/screenshots/round3/) describe the previous interface.

## Rebuild from a clean checkout

Open PowerShell in this folder. Python 3.13 was used for development. Git is preferred for sparse, bulk archive retrieval.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m chargewise.download --site caltech --year 2019
.\.venv\Scripts\python.exe -m chargewise.pipeline
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m streamlit run app.py
```

Open the local URL Streamlit prints (usually http://localhost:8501). The complete pipeline automatically calls the downloader. It verifies cached raw traces against the manifest, refreshes artifacts when input fingerprints change, and never downloads or trains from Streamlit page loads. `python -m chargewise.pipeline --force` rebuilds derived artifacts. Separate steps are `python -m chargewise.preprocess`, `python -m chargewise.forecast` and `python -m chargewise.simulate`. `python -m chargewise.metadata` retries the portal independently. An API token is optional. Copy `.env.example` for a reference and set `$env:ACN_API_TOKEN` in your shell if one is already available.

## How to explore

- **Overview** shows a 48-hour observed history, a forecast-issue boundary and the next 24 elapsed hours. Six clickable cards link to the underlying forecast, seasonal patterns, held-out errors and matched charging results.
- **Demand patterns** explores measured-only hourly, daily, weekly and monthly subtotals, coverage-filtered buckets, linked local-hour heatmaps and profiles, and MSTL decomposition. Weekly periods begin Monday in Pacific time; partial periods retain observed subtotals and actual elapsed-hour counts.
- **Forecast lab** ranks the held-out models against weekly naïve, compares two fitted forecasts and actuals, investigates observed peaks, visualizes Fourier and calendar ablations, and shows error by lead time and residual autocorrelation. The notebook also includes stationarity checks.
- **Charging simulator** compares immediate charging with a selected strategy, including daily peak counts over the full held-out interval. Adjust scenario opens the settings from anywhere on the page, and Run simulation leads to the updated results. Capacity and tariff changes trigger a fresh rolling replay. Default controls load saved full test results. Inspect a vehicle's anonymous charging timeline.
- **Data and methods** contains audit, methods and result downloads.

Open `ChargeWise_Analysis.ipynb` with JupyterLab (`python -m jupyterlab`) to reproduce the exploration and study saved metrics. The notebook reads local results to avoid repeatedly fitting models.

## Study design

- The source traces have UTC timestamps and cumulative delivered kWh. Energy differences are allocated to overlapping UTC hours using elapsed duration. Counter resets, invalid power and energy-changing long gaps are flagged. The local calendar uses America/Los_Angeles, with 23 and 25 clock-hour days on daylight-saving transitions. Each origin covers 24 elapsed hours, so DST origins can overlap or leave an hour between forecasts.
- January–August train the models; September–October validate and calibrate; November–December test. Models are fitted once on training, followed by rolling state updates using history before each local-midnight origin. Validation MAE chooses the model. Fourier variants are included as independent fitted models. Missing measured labels are excluded uniformly across forecasts. Statistical-model histories use earlier observations for gaps; XGBoost uses only pre-origin lags and known future calendar inputs. Validation residuals produce per-model, per-horizon empirical absolute-error intervals. Peak timing is an elapsed-hour difference, and peak magnitude is the maximum hourly average.
- The LP models kWh per elapsed hour, per-vehicle port power, a site ceiling, remaining demand and a slack for unmet kWh. Its objective is energy price in dollars + peak penalty (dollars/kW) + shortfall penalty (dollars/kWh). All rates are assumed educational scenarios, adjustable in `config.json`. Site capacity is an hourly-average ceiling. Electricity bill includes only energy price. Future vehicles enter as forecast cohorts with estimated training-only kWh and dwell, and never duplicate connected vehicles. The uncertainty-aware policy uses 80% upper arrival intervals. When forecast horizons expire, a known 168-hour lag supplies a fallback.
- Replay decisions occur on the hour; arrivals become eligible at the next hour boundary and an unexpected departure truncates actual delivered energy. Driver requests can change after connection. A recorded request revealed by the end of a session is used for final shortfall accounting. Missing requests or departures use training-hour profiles. The resulting scenario is an approximation of real charging constraints. A lower electricity bill accompanied by lower delivered kWh is flagged.
- Trace-free dates and intervals with unrecoverable energy-changing gaps are marked unavailable. Zero energy in a covered date without measured activity is inferred from the archive's session coverage. Archive completeness cannot independently prove site operation. No annual seasonality is inferred from one year.

## Outputs and folder layout

- `data/raw/` — local source compressed traces and session JSON. Treat as immutable. Contains potentially identifying metadata, and remains excluded from version control.
- `data/cache/` — Git/ZIP cache, verified form batches and API pages; all local.
- `data/processed/` — `hourly.csv`, `hourly.parquet`, session and request tables, forecasts and charging replay files. App exports use anonymous session hashes and no personal identifiers.
- `reports/` — source manifest with file hashes, data quality, validation/test metrics, metadata matching audit, replay metrics and cache fingerprint.
- `chargewise/` — reusable acquisition, preprocessing, forecasting, diagnostics and LP modules.
- `app.py`, `ChargeWise_Analysis.ipynb`, `config.json`, `tests/`, `DEMO.md` — dashboard, notebook, settings, tests and presentation script.

## Interactive garage and replay contract

The Python results layer in `chargewise/results.py` reads the study artifacts and returns a single scenario shared by all views. Streamlit caches research aggregates and daily schedules by input fingerprint and scenario settings. Changed settings run all six policies on the same inputs with two elapsed days of warm-up for custom scenarios. Default settings use the saved full-test replay, including service carried across midnight.

| Daily payload | Meaning |
|---|---|
| `date`, `start` | Local origin date and UTC Unix milliseconds. Clock labels use America/Los_Angeles. Each horizon is 24 elapsed hours, including the autumn clock change. |
| `stations`, `cars` | Stable sorted station IDs and anonymized session objects. Each car has a zero-based bay, elapsed arrival/departure hours, an initial estimated request/deadline and time-stamped revisions. |
| `events`, `carry` inside each car | Revisions contain elapsed modification hour, requested kWh and planned departure hour. Carry is pre-origin delivered kWh per strategy. |
| `actions` | Rows contain policy, anonymous session ID, elapsed hour and delivered kWh for that slot. Zero allocations are omitted. |
| `load`, `metrics` | Hourly average site kW by policy, window energy and bill, plus fulfillment for sessions departing in the window. |
| `forecast` | Per-model 24-hour arrays with predicted kWh, measured kWh if available, and calibrated 80% and 95% bounds. |

The garage is drawn in 3D with WebGL 2 (`ui/garage3d.js`). A Canvas 2D version (`ui/garage.js`) takes over on machines without WebGL 2 or when "Use simple graphics" is chosen. Eighteen bays fit on one deck, and the opening deck contains the most connected vehicles at the initial clock time. The layout and vehicle appearance are schematic. At a shared station, the inspector can switch between concurrent records. The site meter shows hourly-average load. Vehicle rate and progress interpolate delivered energy across the available part of each active hour. Progress measures fulfillment of a request, and the replay exposes the realized departure only after it happens.

At 1×, one real second advances the simulator one minute. Changing speed or strategy preserves the clock. Choose a bay with the keyboard-accessible inspector or click it in the scene. Reduced motion removes travel easing and animated cable segments and lowers the drawing rate. The car and charger on the Overview are cut out of the supplied reference image; `ui/assets/ASSETS.md` lists the origin of every asset. Charts are drawn by `ui/charts.js`. The presentation needs no internet connection.

## Verification

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
node tests/replay_state.cjs
node tests/browser/acceptance.cjs
```

The last command checks the running dashboard in Microsoft Edge or Chrome. It needs a Playwright driver; set `CHARGEWISE_PLAYWRIGHT` to its folder if it is not found. The `tests/review_*.py` scripts belong to the previous interface.

## Empirical findings

The real-data results are saved in [reports/findings.md](reports/findings.md). XGBoost achieved 5.15 kWh test MAE against 6.09 kWh for weekly naive. Future-arrival reservation improved service relative to the same optimizer with no reservation; immediate and earliest-departure policies performed better in several overall comparisons. The full replay did not demonstrate lower peak or cost relative to immediate charging.

## Sources

- [ACN-Data Static, Tongxin Li](https://github.com/tongxin-li/ACN-Data-Static), public 2018–2020 snapshot. Commit recorded in the manifest.
- [ACN-Data portal](https://ev.caltech.edu/dataset.html), session schema and public download form. Historical exports before 10 October 2019 may contain a timezone bug; exact trace joining checks UTC timestamps before use.
- Lee, Z. J., Li, T., & Low, S. H. (2019). ACN-Data: Analysis and Applications of an Open EV Charging Dataset. *ACM e-Energy ’19*. [DOI 10.1145/3307772.3328313](https://doi.org/10.1145/3307772.3328313).
- [EV Load Open Data](https://github.com/yvenn-amara/ev-load-open-data) is an optional metadata candidate, subject to the same identifier, garage and timestamp matching checks.

Keep the source data local and cite ACN-Data when presenting findings.
