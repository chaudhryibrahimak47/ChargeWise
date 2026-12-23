"""Regression tests for measured calendar aggregation and replay evidence."""

import unittest
import numpy as np
import pandas as pd

from chargewise.periods import period_summary
from chargewise.results import read, study, scenario
from chargewise.common import TZ


def midnight(date):
    return pd.Timestamp(date, tz=TZ).tz_convert("UTC")


class CalendarPeriods(unittest.TestCase):
    def test_february_observed_subtotals(self):
        h = read("hourly")
        start, end = midnight("2019-02-01"), midnight("2019-03-01")
        expected = h[(h.timestamp >= start) & (h.timestamp < end)].energy_kwh
        for frequency in ("Hourly", "Daily", "Weekly", "Monthly"):
            rows = period_summary(h, start, end, frequency)
            self.assertEqual(rows.expected.sum(), 672)
            self.assertEqual(rows.valid.sum(), 633)
            self.assertAlmostEqual(rows.energy.sum(), expected.sum())
        weeks = period_summary(h, start, end, "Weekly")
        self.assertEqual(weeks.expected.tolist(), [72, 168, 168, 168, 96])
        self.assertEqual(weeks.valid.tolist(), [66, 160, 163, 161, 83])
        self.assertEqual(weeks.partial.tolist(), [True, False, False, False, True])
        self.assertTrue(weeks.energy.notna().all())

    def test_sparse_zero_and_missing_are_distinct(self):
        start = midnight("2019-02-04")
        end = start + pd.Timedelta(hours=4)
        h = pd.DataFrame(
            {
                "timestamp": [start, start + pd.Timedelta(hours=2)],
                "energy_kwh": [0.0, 2.0],
            }
        )
        hourly = period_summary(h, start, end, "Hourly")
        self.assertEqual(hourly.valid.tolist(), [1, 0, 1, 0])
        self.assertEqual(hourly.energy.iloc[0], 0)
        self.assertTrue(pd.isna(hourly.energy.iloc[1]))
        for kind in ("Daily", "Weekly", "Monthly"):
            r = period_summary(h, start, end, kind).iloc[0]
            self.assertEqual(r.expected, 4)
            self.assertEqual(r.valid, 2)
            self.assertEqual(r.coverage, 0.5)
            self.assertEqual(r.energy, 2)
            self.assertTrue(r.partial)

    def test_one_point_and_empty_bucket(self):
        start = midnight("2019-02-01")
        end = start + pd.Timedelta(hours=1)
        h = pd.DataFrame({"timestamp": [start], "energy_kwh": [4.0]})
        self.assertEqual(period_summary(h, start, end, "Hourly").energy.iloc[0], 4)
        missing = h.assign(energy_kwh=np.nan)
        for unit in ("Hourly", "Daily", "Weekly", "Monthly"):
            row = period_summary(missing, start, end, unit).iloc[0]
            self.assertEqual(row.valid, 0)
            self.assertTrue(pd.isna(row.energy))
            self.assertEqual(row.coverage, 0)
        # Entirely absent index rows must count as expected and unavailable.
        self.assertTrue(
            pd.isna(period_summary(h.iloc[:0], start, end, "Daily").energy.iloc[0])
        )

    def test_dst_actual_elapsed_hours(self):
        h = read("hourly")
        for day, next_day, n in [
            ("2019-03-10", "2019-03-11", 23),
            ("2019-11-03", "2019-11-04", 25),
        ]:
            start, end = midnight(day), midnight(next_day)
            row = period_summary(h, start, end, "Daily").iloc[0]
            self.assertEqual(row.expected, n)
            self.assertEqual(row.full_hours, n)
            self.assertFalse(row.partial)
        for month, next_month, n in [
            ("2019-03-01", "2019-04-01", 743),
            ("2019-11-01", "2019-12-01", 721),
        ]:
            self.assertEqual(
                period_summary(
                    h, midnight(month), midnight(next_month), "Monthly"
                ).expected.iloc[0],
                n,
            )


class ResearchEvidence(unittest.TestCase):
    def test_forecast_scores_use_measured_actuals_only(self):
        h = read("hourly").set_index("timestamp").energy_kwh
        p = read("predictions_energy")
        actual = h.reindex(p.target).to_numpy()
        np.testing.assert_allclose(p.actual.to_numpy(), actual, equal_nan=True)
        test = p[p.split == "test"]
        for name, block in test.groupby("model"):
            valid = block.dropna(subset=["actual", "forecast"])
            row = next(
                r
                for r in study_data["scores"]
                if r["model"] == name and r["split"] == "test"
            )
            self.assertEqual(len(valid), row["n"])
            self.assertAlmostEqual(
                (valid.actual - valid.forecast).abs().mean(), row["mae"]
            )

    def test_daily_peaks_and_naive_comparison(self):
        load = read("replay_load")
        days = load.timestamp.dt.tz_convert(TZ).dt.date
        peaks = load.groupby([days, "policy"]).load_kw.max().unstack()
        self.assertEqual(len(peaks), 61)
        for row in study_data["dailyComparisons"]:
            delta = peaks[row["policy"]] - peaks[row["baseline"]]
            self.assertEqual(row["lower"], int((delta < -1e-6).sum()))
            self.assertEqual(row["equal"], int((delta.abs() <= 1e-6).sum()))
            self.assertEqual(row["higher"], int((delta > 1e-6).sum()))
            self.assertEqual(sum(row[key] for key in ("lower", "equal", "higher")), 61)

    def test_demo_day_audit_against_hourly_artifact(self):
        day = scenario("2019-11-20")
        load = read("replay_load")
        start = midnight(day["date"])
        window = load[
            (load.timestamp >= start)
            & (load.timestamp < start + pd.Timedelta(hours=24))
        ]
        for row in day["metrics"]:
            p = row["policy"]
            group = window[window.policy == p]
            self.assertAlmostEqual(row["peak_kw"], group.load_kw.max())
            self.assertAlmostEqual(row["energy_served_window"], group.load_kw.sum())
            self.assertAlmostEqual(row["cost"], group.cost.sum())
            self.assertEqual(
                day["audit"][p]["binding"], int((group.load_kw >= 60 - 1e-6).sum())
            )
        self.assertEqual(day["scope"]["sessions"], 40)


def setUpModule():
    global study_data
    study_data = study()
