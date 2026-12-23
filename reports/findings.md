# Verified empirical findings

## Data and forecast

- Source commit `abb7cf15cc7108913e965d4375cc7270d532b65f` from the public ACN-Data Static archive. Full archive observed 2018-05-01 00:31:59+00:00 through 2020-12-03 03:24:48+00:00 UTC.
- The local 2019 study covers 1 January through 31 December inclusive. 11,688 overlapping traces, 54 ports, 8,461/8,760 available hourly energy observations (96.6%). 348 traces use measured power when cumulative energy is absent. 756 invalid or long intervals were flagged. Allocated trace energy reconciles to aggregate allocated energy within floating-point precision.
- From 10,674 verified public form session records, 10,501 matched the measured trace ID, garage station and UTC connection time. 8,957 matched drivers have time-stamped request events. 82 conflicting matches were excluded; 1,187 traces use estimates where information is missing.
- January–August training, September–October validation and November–December held-out test. XGBoost direct is the validation-selected energy model. Test MAE **5.145 kWh** vs weekly naive **6.094 kWh** (relative reduction 15.6%). Test RMSE 7.854 kWh; peak magnitude MAE 10.83 kW, peak timing MAE 2.40 elapsed hours. Actual test interval coverage 80% nominal: 74.1%, 95% nominal: 92.2%; both under-cover.
- The best validation Fourier variant uses three daily and three weekly harmonics plus calendar terms. Its test MAE of 7.04 kWh exceeds the weekly naive baseline. Nonlinear lags and target-time calendar features in XGBoost capture variable demand more effectively in this experiment. XGBoost also beat weekly naive for arrivals (0.810 vs 0.942 arrivals/hour).

## Full held-out scenario replay (60 kW assumed capacity, 6.6 kW port, time-of-use tariff)

| Policy | Cost (USD) | Peak hourly average (kW) | Window energy (kWh) | Unmet at departure (kWh) | Fully served |
|---|---:|---:|---:|---:|---:|
| Earliest departure | 3,227.82 | 60.0 | 18,635.3 | 6,721.5 | 67.0% |
| Forecast guided | 3,308.86 | 60.0 | 18,221.9 | 7,134.9 | 55.9% |
| Immediate | 3,204.32 | 60.0 | 18,557.1 | 6,799.7 | 65.7% |
| No reservation | 3,283.37 | 60.0 | 17,450.3 | 7,906.5 | 50.1% |
| Uncertainty aware | 3,292.58 | 60.0 | 18,392.7 | 6,964.2 | 57.7% |
| Weekly naive reservation | 3,314.89 | 60.0 | 18,234.1 | 7,122.7 | 55.9% |

Forecast-guided scheduling served 771.6 more kWh in the replay window than no reservation and reduced unmet energy by 771.6 kWh. It cost $25.49 more than no reservation. Uncertainty awareness reduced unmet energy further by 170.8 kWh relative to the point forecast. Immediate charging had the lowest electricity cost, and earliest-departure-first had the best fully-served share. All six policies reached the 60 kW ceiling. Therefore, this replay provides evidence that future-arrival reservation changes decisions, but it does not establish lower costs or peak across the full test relative to immediate charging. All prices and penalties are assumed, and missing driver inputs are estimated.

**A forecast changed an implemented decision:** at 2019-11-20 10:00 PST, point forecast reservation served 60.00 kW while the same optimizer without future reservation served 19.19 kW. The two policies differed in 546 hours by more than 0.001 kW. Select the date in Charging simulator and compare both policies.

See `metrics_energy.csv`, `metrics_arrivals.csv`, `replay_metrics.csv`, and `data_quality.json` for complete results. Peak here is maximum hourly average; costs are the simulated energy bill only.
