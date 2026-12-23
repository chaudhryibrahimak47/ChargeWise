"""Read-only presentation layer over the validated Round 1 experiment."""

import json
import warnings
import numpy as np
import pandas as pd
from statsmodels.tools.sm_exceptions import InterpolationWarning
from .common import PROCESSED, REPORTS, TZ
from .simulate import (
    config,
    training_profile,
    prepare,
    replay,
    aggregate,
    known_request,
    POLICIES,
)
from .periods import study_periods


def read(name):
    return pd.read_parquet(PROCESSED / (name + ".parquet"))


def records(frame):
    return json.loads(frame.to_json(orient="records", date_format="iso"))


def report(name):
    return json.loads((REPORTS / name).read_text(encoding="utf-8"))


def daily_policy_comparison(load):
    """Compare daily peaks on local calendar days, including the 25-hour fall day."""
    daily = (
        load.assign(date=load.timestamp.dt.tz_convert(TZ).dt.strftime("%Y-%m-%d"))
        .groupby(["date", "policy"])
        .load_kw.max()
        .unstack("policy")
    )
    matched = daily.dropna(subset=POLICIES)

    def compare(policy, baseline):
        delta = matched[policy] - matched[baseline]
        return dict(
            policy=policy,
            baseline=baseline,
            days=len(delta),
            lower=int((delta < -1e-6).sum()),
            equal=int((delta.abs() <= 1e-6).sum()),
            higher=int((delta > 1e-6).sum()),
        )

    return [compare(p, "Immediate") for p in POLICIES if p != "Immediate"] + [
        compare("Forecast guided", "Weekly naive reservation")
    ]


def daily_errors(test, dates):
    """Average error, bias and measured hours of every test day, in the order of dates.

    One overall score can hide difficult days such as holidays. A day without any
    measurement keeps empty values instead of a zero error.
    """
    frame = test.assign(
        date=test.origin.dt.tz_convert(TZ).dt.strftime("%Y-%m-%d"),
        error=(test.actual - test.forecast).abs(),
        bias=test.forecast - test.actual,
    )
    daily = frame.groupby(["model", "date"]).agg(
        mae=("error", "mean"), bias=("bias", "mean"), n=("error", "count")
    )
    return {
        model: json.loads(block.droplevel(0).reindex(dates).to_json(orient="values"))
        for model, block in daily.groupby(level=0)
    }


def departure_effect(drivers):
    """Split unmet energy by drivers who left early and everyone else.

    Early means at least one hour before the last planned or estimated departure known
    when the session ended, the same rule as the daily count in scenario(). A session
    without a recorded departure cannot be early because its stay is itself an estimate.
    """
    cfg = config()
    sessions, requests = read("sessions"), read("requests")
    trips = drivers.drop_duplicates("session").set_index("session")
    profile = training_profile(
        sessions,
        pd.Timestamp(
            report("experiment.json")["arrivals"]["split"]["training_end_exclusive"]
        ),
        cfg,
    )
    vehicles = prepare(
        sessions[sessions.session.isin(trips.index)],
        requests[requests.session.isin(trips.index)],
        profile,
        cfg,
    )
    early = {
        key
        for key, v in vehicles.items()
        if not v["hypothetical"]
        and known_request(v, v["departure"])[1] - v["departure"] >= pd.Timedelta(hours=1)
    }
    stay = (trips.departure - trips.arrival).dt.total_seconds() / 3600
    left = drivers.session.isin(early)
    return dict(
        sessions=len(trips),
        observed=int((~trips.scenario_dwell.astype(bool)).sum()),
        early=len(early),
        beyond_port=int(
            (trips.requested_kwh > cfg["port_limit_kw"] * stay + 1e-6).sum()
        ),
        unmet={
            policy: [
                float(block.unmet_kwh[left[block.index]].sum()),
                float(block.unmet_kwh[~left[block.index]].sum()),
            ]
            for policy, block in drivers.groupby("policy")
        },
        met={
            policy: [
                int(block.fully_served[left[block.index]].sum()),
                int(block.fully_served[~left[block.index]].sum()),
            ]
            for policy, block in drivers.groupby("policy")
        },
    )


def record_check(sessions, requests):
    """Compare session energy from the meter traces with the garage's own session records."""
    matched = sessions[sessions.metadata_kwh.notna()]
    gap = (matched.trace_kwh - matched.metadata_kwh).abs()
    return dict(
        sessions=len(matched),
        traces_kwh=float(matched.trace_kwh.sum()),
        records_kwh=float(matched.metadata_kwh.sum()),
        close=float((gap <= 0.1).mean()),
        without_request=int((~sessions.session.isin(requests.session)).sum()),
        without_departure=int(sessions.departure.isna().sum()),
    )


def study():
    h = read("hourly")
    q = report("data_quality.json")
    pred = read("predictions_energy")
    test = pred[pred.split == "test"]
    residual = test.actual - test.forecast
    dates = sorted(test.origin.dt.tz_convert(TZ).dt.strftime("%Y-%m-%d").unique())

    def inside(level):
        within = (test.actual >= test[f"lower{level}"]) & (
            test.actual <= test[f"upper{level}"]
        )
        return within.astype(float).where(test.actual.notna())

    err = (
        test.assign(
            error=residual.abs(),
            squared=residual**2,
            miss=-residual,
            inside80=inside(80),
            inside95=inside(95),
        )
        .groupby(["model", "horizon"])
        .agg(
            error=("error", "mean"),
            rmse=("squared", lambda x: np.sqrt(x.mean())),
            n=("error", "count"),
            bias=("miss", "mean"),
            coverage80=("inside80", "mean"),
            coverage95=("inside95", "mean"),
        )
        .reset_index()
    )
    periods = study_periods(h)
    return dict(
        experiment=report("experiment.json"),
        dates=dates,
        quality={
            k: q[k]
            for k in [
                "monthly",
                "stations",
                "traces_overlapping",
                "available_hours",
                "driver_inputs",
                "source_commit_or_hash",
                "duplicate_timestamps",
                "invalid_intervals",
                "power_fallback_traces",
                "summed_allocated_kwh",
            ]
        }
        | dict(
            unreadable=sum(f"-{q['year']}-" in r["file"] for r in q["files_unreadable"]),
            check=record_check(read("sessions"), read("requests")),
        ),
        hourly=records(h[["timestamp", "energy_kwh", "arrival_count"]]),
        scores=records(pd.read_csv(REPORTS / "metrics_energy.csv")),
        performance=records(pd.read_csv(REPORTS / "replay_metrics.csv")),
        dailyComparisons=daily_policy_comparison(read("replay_load")),
        departures=departure_effect(read("replay_drivers")),
        periods={
            scope: {unit: records(rows) for unit, rows in values.items()}
            for scope, values in periods.items()
        },
        errors=records(err),
        dailyErrors=daily_errors(test, dates),
        arrivalModels=sorted(read("predictions_arrivals").model.unique()),
    )


def scenario(date, capacity=60, flat=False, factor=1.0, arrival_model="XGBoost direct"):
    start = pd.Timestamp(date, tz=TZ).tz_convert("UTC")
    end = start + pd.Timedelta(hours=24)
    cfg = config()
    default = (
        capacity == cfg["site_capacity_kw"]
        and not flat
        and factor == 1
        and arrival_model == report("experiment.json")["arrivals"]["winner"]
    )
    cfg.update(site_capacity_kw=capacity, estimated_energy_multiplier=factor)
    sessions = read("sessions")
    events = read("requests")
    profile = training_profile(
        sessions,
        pd.Timestamp(
            report("experiment.json")["energy"]["split"]["training_end_exclusive"]
        ),
        cfg,
    )
    stations = sorted(sessions.station.unique())
    station = sessions.set_index("session").station.to_dict()
    # Custom policies get two elapsed days of warm-up. A missing departure uses
    # at most 24 hours of training-estimated dwell. Recorded stays can be longer.
    warm_start = start - pd.Timedelta(days=2)
    possible_departure = sessions.departure.fillna(
        sessions.connection + pd.Timedelta(days=1)
    )
    subset = sessions[(sessions.connection < end) & (possible_departure >= warm_start)]
    vehicles = prepare(
        subset, events[events.session.isin(subset.session)], profile, cfg
    )
    if default:
        load, drivers, actions = (
            read("replay_" + name) for name in ("load", "drivers", "actions")
        )
    else:
        predictions = read("predictions_arrivals")
        history = read("hourly").set_index("timestamp").arrival_count.fillna(0)
        results = [
            replay(
                vehicles,
                start - pd.Timedelta(hours=24),
                end,
                cfg,
                profile,
                predictions,
                arrival_model,
                pol,
                flat,
                history,
            )
            for pol in POLICIES
        ]
        load, drivers, actions = [
            pd.concat(parts, ignore_index=True) for parts in zip(*results)
        ]
    before = (
        actions[actions.timestamp < start]
        .groupby(["policy", "session"])
        .served_kwh.sum()
    )
    # Include service in the original solver warm-up that preceded the saved test actions.
    all_served = actions.groupby(["policy", "session"]).served_kwh.sum()
    offset = (
        (drivers.set_index(["policy", "session"]).served_kwh - all_served)
        .clip(lower=0)
        .dropna()
    )
    actions = actions[(actions.timestamp >= start) & (actions.timestamp < end)]
    load = load[(load.timestamp >= start) & (load.timestamp < end)]
    drivers = drivers[(drivers.departure > start) & (drivers.departure <= end)]

    def hour(t):
        return (t - start).total_seconds() / 3600

    cars = []
    for key, v in sorted(vehicles.items()):
        if v["arrival"] >= end or v["departure"] <= start:
            continue
        cars.append(
            dict(
                id=key,
                bay=stations.index(station[key]),
                arr=hour(v["arrival"]),
                dep=hour(v["departure"]),
                estimated=v["hypothetical"],
                request=v["estimate"],
                deadline=hour(v["estimated_departure"]),
                events=[
                    [
                        hour(e["modified"]),
                        e["requested_kwh"],
                        hour(e["planned_departure"]),
                    ]
                    for e in v["events"]
                ],
                carry={
                    p: before.get((p, key), 0) + offset.get((p, key), 0)
                    for p in POLICIES
                },
            )
        )
    preds = read("predictions_energy")
    preds = preds[preds.origin == start]
    departed = {
        key: v
        for key, v in vehicles.items()
        if start < v["departure"] <= end and not v["hypothetical"]
    }
    # Compare actual departures with the last deadline available when the
    # session ended. A deadline can be a driver revision or a training estimate.
    early_departures = [
        key
        for key, v in departed.items()
        if known_request(v, v["departure"])[1] - v["departure"] >= pd.Timedelta(hours=1)
    ]
    # Hourly average peaks, tariff timing, delivered amounts, and departing-driver
    # service all derive from the same matched schedule. Keep the horizon distinct
    # from requests for sessions crossing either boundary.
    peak_tariff = (
        load.timestamp.dt.tz_convert(TZ).dt.hour >= cfg["peak_start_local_hour"]
    ) & (load.timestamp.dt.tz_convert(TZ).dt.hour < cfg["peak_end_local_hour"])
    audit = {}
    for p, block in load.groupby("policy"):
        during = block.loc[peak_tariff.loc[block.index]]
        departing = drivers[drivers.policy == p]
        audit[p] = dict(
            binding=int((block.load_kw >= capacity - 1e-6).sum()),
            peak_hours=[
                hour(t)
                for t in block.loc[block.load_kw >= capacity - 1e-6, "timestamp"]
            ],
            tariff_window_energy=float(during.load_kw.sum()),
            requested=float(departing.requested_kwh.sum()),
            shortfall_drivers=int((departing.unmet_kwh > 1e-3).sum()),
            estimated_departures=int(departing.scenario_dwell.sum()),
        )
    return dict(
        date=date,
        start=start.timestamp() * 1000,
        capacity=capacity,
        flat=flat,
        factor=factor,
        arrivalModel=arrival_model,
        default=default,
        stations=stations,
        cars=cars,
        policies=POLICIES,
        actions=[
            [r.policy, r.session, hour(r.timestamp), r.served_kwh]
            for r in actions.itertuples()
        ],
        load={
            p: d.sort_values("timestamp").load_kw.tolist()
            for p, d in load.groupby("policy")
        },
        metrics=records(aggregate(load, drivers)),
        audit=audit,
        scope=dict(
            carry_in=sum(c["arr"] < 0 for c in cars),
            carry_out=sum(c["dep"] > 24 for c in cars),
            sessions=len(cars),
            estimated_departures=sum(c["estimated"] for c in cars),
            observed_departures=len(departed),
            early_departures=len(early_departures),
        ),
        forecast={
            m: records(
                d.sort_values("horizon")[
                    ["actual", "forecast", "lower80", "upper80", "lower95", "upper95"]
                ]
            )
            for m, d in preds.groupby("model")
        },
    )


# Daily waves, weekly waves and calendar flags of every regression in forecast.experiment.
REGRESSIONS = {
    "Fourier daily": (2, 0, False),
    "Fourier daily + weekly": (2, 2, False),
    "Fourier + calendar": (2, 2, True),
    "Fourier + calendar (1,1)": (1, 1, True),
    "Fourier + calendar (3,3)": (3, 3, True),
    "Fourier weekly": (0, 2, False),
    "Fourier daily + calendar": (2, 0, True),
    "Fourier weekly + calendar": (0, 2, True),
    "Calendar AR(1)": (0, 0, True),
    "AR(1)": (0, 0, False),
}
# A Monday-to-Sunday week without a holiday, used to draw fitted shapes.
SAMPLE_WEEK = slice("2019-01-07 08:00", "2019-01-14 07:00")


def fit_regression(x, y):
    """Least squares with AR(1) errors, as in forecast.experiment."""
    b = np.linalg.lstsq(x, y, rcond=None)[0]
    for _ in range(8):
        r = y - x @ b
        phi = np.clip(r[:-1] @ r[1:] / (r[:-1] @ r[:-1]), -0.98, 0.98)
        updated = np.linalg.lstsq(
            x[1:] - phi * x[:-1], y[1:] - phi * y[:-1], rcond=None
        )[0]
        done = np.allclose(b, updated, rtol=1e-5, atol=1e-6)
        b = updated
        if done:
            break
    return b, phi


def fitted_weeks(series, train):
    """The weekly shape each fitted regression settles on once its AR(1) memory fades."""
    from .forecast import calendar, filled

    y = filled(series).to_numpy()[:train]
    weeks = {}
    for name, (daily, weekly, flags) in REGRESSIONS.items():
        x = calendar(series.index, daily, weekly, flags)
        b, _ = fit_regression(x.to_numpy()[:train], y)
        week = np.maximum(0, x.loc[SAMPLE_WEEK].to_numpy() @ b)
        weeks[name] = week.round(3).tolist()
    return weeks


def analytical():
    from .diagnostics import correlations, decompose, stationarity
    from .forecast import calendar, filled, split_positions
    from .common import CACHE, digest

    h = read("hourly")
    cache = CACHE / ("mstl-" + digest(PROCESSED / "hourly.parquet")[:16] + ".parquet")
    if cache.exists():
        comp = pd.read_parquet(cache)
    else:
        # The application already caches this complete analysis in Streamlit.
        # Avoid concurrent writes to a shared cache file during a cloud cold start.
        comp = decompose(h)
    series = h.set_index("timestamp").energy_kwh
    train, _ = split_positions(series.index)
    X = calendar(series.index, 2, 2, True)
    x = X.values[:train]
    y = filled(series).values[:train]
    b, _ = fit_regression(x, y)
    week = X.loc[SAMPLE_WEEK]
    parts = {
        name: (week.loc[:, mask].values @ b[mask]).tolist()
        for name, mask in [
            ("Daily", X.columns.str.startswith("day_")),
            ("Weekly", X.columns.str.startswith("week_")),
        ]
    }
    pred = read("predictions_energy")
    winner = report("experiment.json")["energy"]["winner"]
    v = (
        pred[(pred.model == winner) & (pred.split == "test")]
        .sort_values("target")
        .drop_duplicates("target")
        .set_index("target")
    )
    resid = (v.actual - v.forecast).asfreq("h")
    lags = correlations(series, 192)
    with warnings.catch_warnings():
        # KPSS reports the edge of its table when the true p-value is even smaller.
        warnings.simplefilter("ignore", InterpolationWarning)
        checks = stationarity(series)
    return dict(
        components=comp[["trend", "daily", "weekly", "residual"]]
        .round(3)
        .values.tolist(),
        fourier=parts,
        weeks=fitted_weeks(series, train),
        flags={name: float(b[X.columns.get_loc(name)]) for name in ("weekend", "holiday")},
        acf=[resid.autocorr(lag=i) for i in range(1, 49)],
        correlation=dict(
            acf=lags.ACF.round(4).tolist(), pacf=lags.PACF.round(4).tolist()
        ),
        stationarity={k: float(x) for k, x in checks.items()},
    )
