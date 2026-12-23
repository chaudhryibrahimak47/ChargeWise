# ChargeWise Round 2 verification

## Reproduced research results

The dashboard reads the original data, forecasts and replay artifacts. The model training, chronological splits, source manifest and complete held-out replay remain preserved. The overview uses a common 24-elapsed-hour origin for peak, peak hour and predicted energy.

- Caltech California Garage 01, local calendar year 2019. 11,688 overlapping traces, 54 stations, 8,461 of 8,760 hourly observations available, and 10,501 verified session metadata matches.
- Energy model selected on validation, XGBoost direct. Held-out MAE 5.1455 kWh compared with 6.0936 kWh for weekly naïve (15.6% reduction). Nominal 80% interval coverage was 74.1%, and nominal 95% coverage was 92.2%.
- Full held-out default replay, 60 kW hourly site ceiling and assumed time-of-use tariff. Immediate charging cost $3,204.32 and forecast guided cost $3,308.86. Both reached 60 kW. Reservation increased window energy served versus no reservation by 771.6 kWh. All policy metrics are in replay_metrics.csv.
- The demo day is 2019-11-20. At 10 AM Pacific, forecast guided and no reservation delivered hourly average site power of 60.00 kW and 19.19 kW, respectively. The energy prediction peak is 51.5 kW at 10 AM, with approximately 315 kWh forecast over the horizon. Immediate and forecast guided both reached 60 kW in the simulated day.

## Verification performed

- 22 Python unit and artifact regression tests passed. This includes default and custom scenario reconciliation, unchanged session identity and connection windows, strict JSON, per-port and hourly site constraints, energy/cost sums, daylight-saving handling, forecast-card inputs and the existing acquisition, forecast and optimization checks.
- Node replay checks passed for arrivals, time-stamped request revisions, slot energy interpolation, bounded progress, departure, strategy switching, deterministic time and playback speeds.
- All five navigation pages rendered successfully in Microsoft Edge at 1366 × 768 and 1920 × 1080. Visual review used the screenshots in screenshots/. The implementation was revised after the first inspection and tested again.
- Browser acceptance exercised both ends of the held-out date range and its daylight-saving transition, every energy model and every charging policy, both interval controls, measured actuals, period and resolution filters, decomposition controls, ablation comparison, RMSE, diagnostic expansion, keyboard play/pause, scrubbing, stepping, reset, speed, clickable canvas bays, bay/deck selection, camera zoom, reduced motion, changed capacity/tariff/energy estimate/arrival model, repeated apply, restore defaults and an exported CSV byte comparison. No browser page errors occurred.

## Deliberate modeling and rendering choices

The scene uses projected 3D objects on a local Canvas 2D renderer. This supports the same replay on machines without WebGL. Garage geometry, bay layout and vehicle bodies are schematic. Eighteen of the verified stations appear on each of three decks. Time and energy come from the saved replay or a newly solved matched scenario.

Driver energy requests and dwell times are estimated when verified input is missing. Vehicle energy rate is an interpolation of hourly service over the connected part of the slot. Hourly-average site demand is the quantity constrained by the optimizer. Tariffs, site capacity and penalty weights are educational assumptions. Completed requests indicate delivered energy as a share of the requested amount. The replay is a counterfactual simulation; full-window cost and peak savings versus immediate charging were not demonstrated.

See README.md for commands and the replay payload contract, DEMO.md for the presentation walkthrough, and findings.md for the original scientific analysis.
