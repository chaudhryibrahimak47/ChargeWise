"""Regression checks at the boundary between saved results and the dashboard."""

import json
import unittest
from collections import defaultdict

import numpy as np
import pandas as pd

from chargewise.common import TZ
from chargewise.results import read, scenario, study
from chargewise.simulate import config, optimize


class ReplayPayloadTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.day = scenario("2019-11-20")
        cls.start = pd.Timestamp(cls.day["start"], unit="ms", tz="UTC")

    def test_json_and_matching_session_windows(self):
        day = self.day
        json.dumps(day, allow_nan=False)
        cars = {car["id"]: car for car in day["cars"]}
        self.assertEqual(len(cars), len(day["cars"]))
        self.assertTrue(
            all(set(car["carry"]) == set(day["policies"]) for car in cars.values())
        )
        for policy, session, hour, kwh in day["actions"]:
            car = cars[session]
            self.assertGreaterEqual(hour, car["arr"])
            self.assertLess(hour, car["dep"])
            duration = min(1, car["dep"] - hour)
            self.assertLessEqual(kwh, config()["port_limit_kw"] * duration + 1e-7)
            self.assertGreaterEqual(kwh, 0)
            self.assertIn(car["bay"], range(len(day["stations"])))

    def test_hourly_site_energy_and_driver_reconciliation(self):
        day = self.day
        hourly = defaultdict(lambda: np.zeros(24))
        served = defaultdict(float)
        for policy, session, hour, kwh in day["actions"]:
            hourly[policy][int(hour)] += kwh
            served[policy, session] += kwh
        for row in day["metrics"]:
            policy = row["policy"]
            np.testing.assert_allclose(hourly[policy], day["load"][policy], atol=1e-7)
            self.assertLessEqual(max(hourly[policy]), day["capacity"] + 1e-7)
            self.assertAlmostEqual(hourly[policy].sum(), row["energy_served_window"])
            self.assertAlmostEqual(hourly[policy].max(), row["peak_kw"])
            departed = [car for car in day["cars"] if car["dep"] <= 24]
            total = sum(
                car["carry"][policy] + served[policy, car["id"]] for car in departed
            )
            self.assertAlmostEqual(total, row["energy_served_departures"])

    def test_card_inputs_match_saved_forecasts(self):
        source = read("predictions_energy")
        for name, rows in self.day["forecast"].items():
            original = source[
                (source.origin == self.start) & (source.model == name)
            ].sort_values("horizon")
            self.assertEqual(len(rows), 24)
            series = [hour["forecast"] for hour in rows]
            self.assertEqual(np.argmax(series), np.argmax(original.forecast.to_numpy()))
            self.assertAlmostEqual(max(series), original.forecast.max())
            self.assertAlmostEqual(sum(series), original.forecast.sum())

    def test_local_midnight_and_november_clock_change(self):
        for date in ("2019-11-01", "2019-11-03", "2019-12-31"):
            day = scenario(date)
            origin = pd.Timestamp(day["start"], unit="ms", tz="UTC").tz_convert(TZ)
            self.assertEqual(origin.strftime("%Y-%m-%d %H:%M"), date + " 00:00")
            self.assertEqual(len(day["load"]["Immediate"]), 24)
            json.dumps(day, allow_nan=False)
        self.assertIn("2019-12-31", study()["dates"])

    def test_tariff_and_capacity_change_a_decision(self):
        request = [(6, 0, 2, 6)]
        high_first = optimize(request, [], [0.37, 0.13], 6, 0, 12)
        low_first = optimize(request, [], [0.13, 0.37], 6, 0, 12)
        constrained = optimize(request, [], [0.13, 0.37], 3, 0, 12)
        self.assertAlmostEqual(high_first[0], 0)
        self.assertAlmostEqual(low_first[0], 6)
        self.assertAlmostEqual(constrained[0], 3)

    def test_custom_scenario_keeps_sessions_and_reconciles_all_policies(self):
        custom = scenario(
            "2019-11-20", capacity=45, flat=True, factor=1.5, arrival_model="Weekly naive"
        )
        self.assertFalse(custom["default"])
        self.assertEqual(custom["stations"], self.day["stations"])
        self.assertEqual(
            [(c["id"], c["bay"], c["arr"], c["dep"]) for c in custom["cars"]],
            [(c["id"], c["bay"], c["arr"], c["dep"]) for c in self.day["cars"]],
        )
        json.dumps(custom, allow_nan=False)
        load = defaultdict(lambda: np.zeros(24))
        cars = {c["id"]: c for c in custom["cars"]}
        for policy, session, hour, kwh in custom["actions"]:
            car = cars[session]
            self.assertGreaterEqual(hour, car["arr"])
            self.assertLess(hour, car["dep"])
            self.assertLessEqual(kwh, 6.6 * min(1, car["dep"] - hour) + 1e-8)
            load[policy][int(hour)] += kwh
        for row in custom["metrics"]:
            hourly = load[row["policy"]]
            np.testing.assert_allclose(hourly, custom["load"][row["policy"]], atol=1e-7)
            self.assertLessEqual(max(hourly), 45 + 1e-7)
            self.assertAlmostEqual(row["cost"], hourly.sum() * config()["off_peak_dollars_per_kwh"])
            self.assertAlmostEqual(row["energy_served_window"], hourly.sum())
