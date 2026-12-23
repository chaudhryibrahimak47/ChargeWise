# Round 3 audit and findings

## Reproduced defects

### February 2019 measured energy

The existing browser trace was reproduced with the February filter and Weekly resolution. Plotly received five week-start values and five null energy values. The frontend grouped local calendar weeks and then evaluated `a.includes(null) ? null : sum(a)` for every bucket. Each February bucket had missing measurements, so all five bars/points were suppressed. The 94.2% coverage caption alone did not cause or explain the blank chart.

An independent calculation using the saved UTC hourly index and America/Los_Angeles calendar boundaries yielded the following measured subtotals.

| Week begins (Monday) | Valid / expected elapsed hours in February | Observed kWh | Boundary |
|---|---:|---:|---|
| 2019-01-28 | 66 / 72 | 581.89 | Clipped |
| 2019-02-04 | 160 / 168 | 2,040.55 | Full week with gaps |
| 2019-02-11 | 163 / 168 | 2,169.65 | Full week with gaps |
| 2019-02-18 | 161 / 168 | 2,162.70 | Full week with gaps |
| 2019-02-25 | 83 / 96 | 1,100.58 | Clipped |
| **February total** | **633 / 672 (94.2%)** | **8,055.38** | Observed subtotal |

Round 3 introduces a measured-only calendar aggregation layer. Expected hours come from an explicit half-open UTC hourly index, grouped into local days, Monday-start weeks and months. The UI flags clipped and incomplete buckets, shows observed subtotals and valid/expected counts, distinguishes measured zero from unavailable readings and provides complete-period and coverage filters. Empty intervals remain unavailable. March 10 has 23 elapsed hours and November 3 has 25.

The defect was confined to presentation. The source hourly labels, model fitting and evaluation were audited. Saved prediction actuals align with the corresponding hourly measured values including missing labels, and saved test MAE reproduces directly from valid paired observations. No training, imputation or forecasting artifacts were changed.

### Adjust scenario

Before the redesign, the simulator exposed one Adjust scenario button inside the upper vehicle inspector. There was no bottom action, and the controls were below the comparison chart. The handler scrolled the form using `scrollIntoView` and focused capacity without checking the actual iframe scroll position. The old acceptance test asserted focus only. Rebuilding the page after scenario recomputation could remove the focused element and move the viewport without an explicit destination.

The repaired view places collapsible scenario settings above the garage, adds actions in the inspector, summary and bottom results, and explicitly scrolls the iframe's document scrolling element after opening the details panel. It highlights the settings and focuses visible capacity. Applying changes schedules a single navigation to the updated selected-day comparison. It consumes that navigation after the accepted payload arrives. Shared day, vehicle, replay clock and playback state survive matched-scenario recomputation. Unrelated renders preserve the previous scroll offset.

## November 20, 2019 decision audit

Independent sums from `data/processed/replay_load.parquet` reproduce the saved outcomes under the original 60 kW limit and assumed time-of-use tariff.

| Measure | Immediate | Forecast guided | Change (guided minus immediate) |
|---|---:|---:|---:|
| Maximum hourly average (kW) | 60.00 | 60.00 | 0.00 |
| Energy served (kWh) | 471.736 | 458.704 | −13.032 |
| Energy bill (USD) | 87.50 | 89.48 | +1.98 |
| At 60 kW limit (hours) | 3 | 2 | −1 |
| Energy served 4–9 PM (kWh) | 109.04 | 124.35 | +15.31 |
| Requested by departing drivers (kWh) | 516.25 | 516.25 | 0 |
| Unmet at departure (kWh) | 44.52 | 57.55 | +13.03 |
| Drivers fully served | 28/40 (70%) | 28/40 (70%) | 0 percentage points |

Both schedules reached the same peak. Forecast-guided charging delivered 13 kWh less and cost $1.98 more. It delivered more energy in the assumed high-price window, which accounts for a higher energy bill despite lower total delivery. The optimizer with no forecast reservation delivered 430.14 kWh; forecast reservation improved on that same optimizer for this date. At 10 AM Pacific, forecast-guided service was 60.00 kW and no-reservation service was 19.19 kW.

The selected day's 40 session windows include seven estimated departures. Of 33 recorded actual departures, seven occurred at least one hour before their last known planned or training-estimated deadline. Actual window termination clips service. This identifies constraints and timing differences; it does not isolate a single causal driver of the trade-off.

The energy model forecasts about 314.6 kWh of historical site consumption over the selected 24 elapsed hours; this is a separate target from simulated charging service. The scheduler uses forecasts of future arrivals, recorded or estimated requested energy, actual or estimated connection windows and assumed tariffs/limits. Across dates, sessions can begin before the origin or continue beyond it; the selected November 20 window has zero carry-in and zero carry-out connection records. The prior 24 hours have 23 measured hours, so a complete observed-energy comparison is unavailable.

## Full matched test interval

Local calendar days November 1 through December 31, 2019, including the 25-hour fall DST day. Daily peak comparisons use a 0.000001 kW numerical tolerance. All policies use the original default assumptions.

| Strategy versus immediate | Lower daily peak | Equal | Higher |
|---|---:|---:|---:|
| Earliest departure | 1 | 60 | 0 |
| No reservation | 22 | 35 | 4 |
| Weekly-naïve reservation | 19 | 40 | 2 |
| Forecast guided | 15 | 44 | 2 |
| Uncertainty aware | 13 | 46 | 2 |

Forecast guided versus weekly-naïve reservation had six lower, 46 equal and nine higher daily peaks. The full test bill was $3,308.86 for forecast guided, $3,204.32 for immediate and $3,314.89 for weekly-naïve reservation. Forecast guided delivered 18,221.9 kWh and fully served 55.9% of departing drivers; immediate delivered 18,557.1 kWh and served 65.7%. Weekly-naïve reservation delivered 18,234.1 kWh and served 55.9%. Lower bills must be read together with service. The research question has a mixed, informative result.

## Forecast evidence

The model selected on validation was XGBoost direct. Test MAE was 5.1455 kWh versus 6.0936 kWh for weekly seasonal naïve, a 15.6% reduction calculated from the unrounded scores on 1,416 matched hours. The calibrated 80% interval covered 74.1% of actual test labels. The scientific evaluation and original saved artifacts are unchanged.

The 48-hour history / 24-hour forecast timeline uses a shared elapsed-hour coordinate relative to issue, local Pacific labels and a gap-aware observed series. The forecast has calibrated bounds and a peak annotation. Actual measurements can be revealed and forecast-model scores remain scoped to the held-out period.

## Reproduction and verification

Run `python -m unittest discover -s tests -v`, `node tests/replay_state.cjs`, then launch Streamlit and run `python tests/review_round3.py`. Browser evidence is under `reports/screenshots/round3/`. The before captures were taken from the running Round 2 application before editing it.


## Final verification results

- 29 Python unit and artifact regression tests passed. The new cases independently reconcile every February frequency, sparse measurements, measured zero, one-point and all-missing periods, clipped weekly buckets, both daylight-saving transitions, saved forecast labels/scores, daily peak counts and the demo-day schedule.
- Node deterministic replay checks passed for event visibility, slot fulfillment, departure, strategy switching and replay speed.
- Browser acceptance passed in Microsoft Edge at 1366×768 and 1920×1080. All six KPI buttons, keyboard focus/activation, Overview return navigation, held-out date endpoints and clock-change day, all energy models, both interval levels, actuals reveal, aggregation frequencies, coverage filters, clickable heatmap and linked profiles, seasonal components, model ablation, lead-hour selection and observed-peak inspection were exercised.
- The browser also tested all six policies, strategy switching while playing, replay stepping/scrubbing/speed, the load-chart cursor and click-to-seek, clickable vehicle bays, deck selection, camera zoom, reduced motion and exact CSV export contents.
- From the full-period results, Adjust scenario was clicked twice at each viewport, before and after recomputation. Capacity was changed to 45 and 55 kW with flat tariff, a changed energy estimate and weekly-naïve arrivals, then defaults were restored. The browser verified the capacity field was focused and fully visible and that the selected day and bay were retained. Recalculation during active playback preserved playback state. The updated comparison was reached by the one-shot navigation.
- Final screenshot review covered all five pages, selected-day outcome, full-period outcomes and open/focused scenario settings at both requested sizes. The replay play control was visible in both first-screen simulator views. The keyboard step and other secondary controls remain immediately below it on a laptop. No page errors or horizontal document overflow occurred.

The browser was tested locally in Edge at the two specified desktop sizes. Cross-browser/mobile-device testing and physically installed charging hardware were outside this verification. The garage remains a schematic, client-side orthographic rendering of the verified station mapping and replay schedules.
