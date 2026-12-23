"""Local-calendar energy summaries without estimating missing measurements."""

import pandas as pd
from .common import TZ


def period_summary(hourly, start, end, frequency, tz=TZ):
    """Aggregate measured kWh over a half-open UTC interval.

    start/end are timezone-aware hour boundaries. Output includes clipped and full
    bucket durations, even if all corresponding source readings are missing.
    Weeks start Monday local time. DST changes are elapsed-hour changes.
    """
    start, end = (
        pd.Timestamp(start).tz_convert("UTC"),
        pd.Timestamp(end).tz_convert("UTC"),
    )
    if start >= end:
        return pd.DataFrame(
            columns=[
                "label",
                "start",
                "end",
                "expected",
                "full_hours",
                "valid",
                "energy",
                "coverage",
                "partial",
            ]
        )
    index = pd.date_range(start, end, freq="h", inclusive="left")
    energy = hourly.set_index("timestamp").energy_kwh.reindex(index)
    local = index.tz_convert(tz)
    day = local.tz_localize(None).normalize()
    if frequency == "Hourly":
        keys = index
    elif frequency == "Daily":
        keys = day
    elif frequency == "Weekly":
        keys = day - pd.to_timedelta(day.dayofweek, unit="D")
    elif frequency == "Monthly":
        keys = day.to_period("M").to_timestamp()
    else:
        raise ValueError(f"Unsupported frequency: {frequency}")
    grouped = energy.groupby(keys).agg(
        expected="size", valid="count", energy=lambda s: s.sum(min_count=1)
    )
    rows = []
    for key, row in grouped.iterrows():
        if frequency == "Hourly":
            left, right = key, key + pd.Timedelta(hours=1)
            label = left.tz_convert(tz).strftime("%b %d %H:%M %Z")
        else:
            left = key.tz_localize(tz).tz_convert("UTC")
            delta = {
                "Daily": pd.DateOffset(days=1),
                "Weekly": pd.DateOffset(days=7),
                "Monthly": pd.DateOffset(months=1),
            }[frequency]
            right = (key + delta).tz_localize(tz).tz_convert("UTC")
            label = key.strftime("%Y-%m" if frequency == "Monthly" else "%Y-%m-%d")
        full = int((right - left).total_seconds() / 3600)
        expected, valid = int(row.expected), int(row.valid)
        rows.append(
            dict(
                label=label,
                start=max(start, left),
                end=min(end, right),
                expected=expected,
                full_hours=full,
                valid=valid,
                energy=row.energy,
                coverage=valid / expected,
                partial=expected != full,
            )
        )
    return pd.DataFrame(rows)


def study_periods(hourly):
    """Cache the selected calendar month and full study buckets for browser filters."""
    first = hourly.timestamp.min()
    last = hourly.timestamp.max() + pd.Timedelta(hours=1)
    months = pd.date_range(
        first.tz_convert(TZ).tz_localize(None).to_period("M").start_time,
        (last - pd.Timedelta(hours=1))
        .tz_convert(TZ)
        .tz_localize(None)
        .to_period("M")
        .start_time,
        freq="MS",
    )
    ranges = {"All months": (first, last)}
    for month in months:
        start = month.tz_localize(TZ).tz_convert("UTC")
        end = (month + pd.DateOffset(months=1)).tz_localize(TZ).tz_convert("UTC")
        ranges[month.strftime("%Y-%m")] = (max(first, start), min(last, end))
    return {
        scope: {
            freq: period_summary(hourly, start, end, freq)
            for freq in ("Daily", "Weekly", "Monthly")
        }
        for scope, (start, end) in ranges.items()
    }
