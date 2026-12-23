# Three-minute demo

**0:00–0:40 — Question and data**  
Open Overview. “Can tomorrow's busiest hour be predicted, and can flexible charging shift demand while respecting driver needs?” Explain that the garage energy is reconstructed from the public Caltech traces. Keep 20 November 2019 selected. The saved replay identifies a decision at 10 AM where forecast reservation changes the allocation from 19.19 to 60.00 kW relative to the same optimizer without reservation. This is a teaching example from the held-out period. Point at the forecast peak (51.5 kW at 10 AM), the forecast daily energy (315 kWh, rounded), and the shaded interval. Reveal actuals. The winner’s 80% interval covered 74.1% of held-out measurements.

**0:40–1:15 — Why time series**  
Open Demand patterns. Identify the observed weekday/weekend shape and local working-hour structure. Explain daily and weekly Fourier periods. Show decomposition to distinguish trend, repeating structure and residual noise. Mention that UTC hours preserve DST alignment.

**1:15–1:45 — Forecast evaluation**  
Open Forecast lab. Toggle weekly Fourier and calendar variants. Compare test MAE to weekly naïve and show interval coverage and horizon error. Explain chronological training, validation model selection and the held-out final test. Read the actual scores rather than promising improvement.

**1:45–2:40 — Decisions**  
Open Charging simulator, select 20 November 2019, and compare immediate charging against forecast guided scheduling, then select uncertainty aware or no reservation. Play at 12× and click a charging vehicle. Switch strategies at the same timestamp. Use Adjust scenario, change the site limit and tariff, and press Run scenario. Restore defaults for the full-period comparison. Show hourly site limit, electricity cost, energy served and unmet demand. Inspect one anonymous vehicle. Explain the arrival forecast reserves capacity for vehicles not connected yet, while new requests are revealed only when known. Call out if lower costs coincide with serving less energy.

**2:40–3:00 — Conclusion**  
Open Data and methods. Show actual coverage, matched metadata, assumptions and downloads. Report the held-out MAE improvement of 15.6%. All six policies hit the 60 kW ceiling. Immediate charging cost $3,204.32 and forecast guided cost $3,308.86. Summarize the trade-off and explain that tariffs and missing requests are scenarios, with hourly average power rather than instantaneous utility demand. Cite Lee, Li and Low (2019).
