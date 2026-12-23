"""Validate cumulative energy traces and allocate measured energy to UTC hours."""
import argparse
from collections import Counter
import json
import numpy as np
import pandas as pd
from .common import RAW, PROCESSED, REPORTS, TZ, save_json, digest
from .download import MANIFEST

HOUR = 3600
ENERGY = 'Energy Delivered (kWh)'


def bounds(year):
    return (pd.Timestamp(f'{year}-01-01', tz=TZ).tz_convert('UTC'),
            pd.Timestamp(f'{year+1}-01-01', tz=TZ).tz_convert('UTC'))


def integrate(timestamps, cumulative, start, end, max_gap=300):
    """Allocate deltas proportionally across boundaries, flag unmeasured intervals."""
    n = int((end - start).total_seconds() / HOUR)
    energy, observed, unknown = np.zeros(n), np.zeros(n), np.zeros(n, dtype=bool)
    times = pd.DatetimeIndex(timestamps).as_unit('ns').asi8 / 1e9
    left = times[:-1] - start.timestamp()
    right = times[1:] - start.timestamp()
    delta = np.diff(cumulative)
    duration = right - left
    # Stop-of-session counter reset to zero is a normal trace terminator.
    positive=np.flatnonzero(np.asarray(cumulative)>1e-6)
    if len(positive) and positive[-1]<len(cumulative)-1 and np.all(np.asarray(cumulative)[positive[-1]+1:]==0):
        delta[positive[-1]]=0.0
    valid = (duration > 0) & (duration <= max_gap) & np.isfinite(delta) & (delta >= -1e-6) & (delta <= duration * 30 / HOUR + .10)
    intersects = (right > 0) & (left < n * HOUR) & (duration > 0)
    ids = np.flatnonzero(intersects & valid)
    l = np.maximum(left[ids], 0)
    r = np.minimum(right[ids], n * HOUR)
    rate = np.maximum(delta[ids], 0) / duration[ids]
    first = np.floor(l / HOUR).astype(int)
    last = np.ceil(r / HOUR).astype(int) - 1
    first_seconds = np.minimum(r, (first + 1) * HOUR) - l
    np.add.at(energy, first, rate * first_seconds)
    np.add.at(observed, first, first_seconds)
    for i in np.flatnonzero(first != last):
        for hour in range(first[i] + 1, last[i] + 1):
            seconds = min(r[i], (hour + 1) * HOUR) - hour * HOUR
            energy[hour] += rate[i] * seconds
            observed[hour] += seconds
    for i in np.flatnonzero(intersects & ~valid):
        lo = max(0, int(np.floor(left[i] / HOUR)))
        hi = min(n, int(np.ceil(right[i] / HOUR)))
        # Flat cumulative readings across gaps preserve energy but leave timing uncertain only when nonzero.
        if not np.isfinite(delta[i]) or abs(delta[i]) > 1e-6:
            unknown[lo:hi] = True
    return energy, observed, unknown, int((intersects & ~valid).sum())


def read_trace(file):
    frame = pd.read_csv(file, compression='gzip', usecols=['Unnamed: 0', ENERGY, 'Power (kW)', 'Charging Current (A)'])
    stamp = frame.iloc[:, 0].astype(str)
    if not stamp.str.contains(r'(?:Z|[+-]\d\d:\d\d)$', regex=True).all():
        raise ValueError('Missing explicit timezone offset')
    frame['timestamp'] = pd.to_datetime(stamp, utc=True, format='ISO8601', errors='coerce')
    frame[ENERGY] = pd.to_numeric(frame[ENERGY], errors='coerce')
    if frame.timestamp.isna().any() or len(frame) < 2:
        raise ValueError('Invalid trace timestamp or insufficient data')
    duplicates = int(frame.timestamp.duplicated().sum())
    frame = frame.sort_values('timestamp').drop_duplicates('timestamp', keep='last')
    return frame, duplicates


def run(year=2019):
    manifest = json.loads(MANIFEST.read_text(encoding='utf-8'))
    if manifest.get('status') != 'complete':
        raise RuntimeError('No verified measurements. Run python -m chargewise.download')
    start, end = bounds(year)
    hourly_index = pd.date_range(start, end, freq='h', inclusive='left')
    n = len(hourly_index)
    energy, observed = np.zeros(n), np.zeros(n)
    unknown = np.zeros(n, bool)
    arrivals = np.zeros(n, int)
    traces, invalid = [], []
    audit = Counter()
    earliest, latest = None, None
    input_files = sorted((RAW / 'caltech').glob('*.csv.gz'))
    # The first full scan recorded actual timestamp overlap for every archive trace.
    # Reuse that scope only when the archive fingerprint and year match.
    old_quality=REPORTS/'data_quality.json'
    previous=PROCESSED/'sessions.parquet'
    if old_quality.exists() and previous.exists():
        old=json.loads(old_quality.read_text(encoding='utf-8'))
        if old.get('year')==year and old.get('source_commit_or_hash')==manifest.get('version'):
            import hashlib
            scope=set(pd.read_parquet(previous,columns=['session']).session)
            errors={row['file'] for row in old['files_unreadable']}
            input_files=[file for file in input_files if hashlib.sha256(file.name.encode()).hexdigest()[:16] in scope or file.name in errors]
            earliest=pd.Timestamp(old['archive_observed_first']);latest=pd.Timestamp(old['archive_observed_last'])
    print(f'Processing {len(input_files)} verified traces', flush=True)
    for i, path in enumerate(input_files):
        try:
            frame, duplicates = read_trace(path)
            first, last = frame.timestamp.iloc[[0, -1]]
            earliest = first if earliest is None else min(earliest, first)
            latest = last if latest is None else max(latest, last)
            if last < start or first >= end:
                continue
            audit['duplicate_timestamps'] += duplicates
            cumulative=frame[ENERGY].to_numpy(float)
            integration=frame
            if not np.isfinite(cumulative).any():
                watts=pd.to_numeric(frame['Power (kW)'],errors='coerce').to_numpy(float)
                current=pd.to_numeric(frame['Charging Current (A)'],errors='coerce').to_numpy(float)
                watts=np.where(np.isfinite(watts),watts,np.where(current==0,0,np.nan))
                if np.isfinite(watts).all() and (watts>=0).all():
                    elapsed=frame.timestamp.diff().dt.total_seconds().to_numpy()[1:]
                    cumulative=np.r_[0,np.cumsum((watts[:-1]+watts[1:])*.5*elapsed/3600)]
                    audit['power_fallback_traces']+=1
                else:
                    audit['unavailable_energy_traces']+=1
            elif not np.isfinite(cumulative).all():
                integration=frame[np.isfinite(cumulative)]
                cumulative=integration[ENERGY].to_numpy(float)
                audit['bridged_partial_traces']+=1
            e, o, u, bad = integrate(integration.timestamp, cumulative, start, end)
            energy += e
            observed += o
            unknown |= u
            audit['invalid_intervals'] += bad
            if start <= first < end:
                arrivals[int((first - start).total_seconds() // HOUR)] += 1
            parts = path.name.removesuffix('.csv.gz').split('-')
            import hashlib
            session = hashlib.sha256(path.name.encode()).hexdigest()[:16]
            traces.append({'session': session, 'station': '-'.join(parts[:4]), 'start': first,
                           'last_measurement': last, 'study_kwh': e.sum(), 'trace_kwh': float(np.nanmax(cumulative)) if np.isfinite(cumulative).any() else np.nan,
                           'invalid_intervals': bad, 'source_id': path.name.removesuffix('.csv.gz')})
        except (ValueError, OSError, EOFError, KeyError) as exc:
            invalid.append({'file': path.name, 'error': str(exc)})
        if (i + 1) % 2000 == 0:
            print(f'{i + 1}/{len(input_files)} traces inspected', flush=True)
    sessions = pd.DataFrame(traces)
    if sessions.empty:
        raise ValueError('No usable trace overlaps study period')
    # No trace on an entire local date: unavailable, even if a true holiday could have zero activity.
    local = hourly_index.tz_convert(TZ)
    daily = pd.Series(observed + arrivals, index=local).groupby(local.date).transform('sum')
    missing = (daily.to_numpy() == 0) | unknown
    frame = pd.DataFrame({'timestamp': hourly_index, 'energy_kwh': energy, 'arrival_count': arrivals.astype(float),
                          'sampled_port_hours': observed / HOUR, 'energy_available': ~missing,
                          'local_time': local.astype(str), 'local_hour': local.hour, 'weekday': local.dayofweek})
    frame.loc[missing, 'energy_kwh'] = np.nan
    frame.loc[daily.to_numpy() == 0, 'arrival_count'] = np.nan
    frame.to_csv(PROCESSED / 'hourly.csv', index=False)
    frame.to_parquet(PROCESSED / 'hourly.parquet', index=False)
    from .matching import match_metadata
    sessions, matching = match_metadata(sessions)
    sessions.drop(columns='source_id').to_parquet(PROCESSED / 'sessions.parquet', index=False)
    sessions.drop(columns='source_id').to_csv(PROCESSED / 'sessions.csv', index=False)
    monthly = frame.assign(month=local.strftime('%Y-%m')).groupby('month').agg(hours=('energy_available','size'), available=('energy_available','sum'), measured_kwh=('energy_kwh','sum'), arrivals=('arrival_count','sum')).reset_index()
    quality = {'year': year, 'source_commit_or_hash': manifest.get('version'), 'archive_observed_first': earliest,
               'archive_observed_last': latest, 'study_start': start, 'study_end_exclusive': end,
               'traces_overlapping': len(sessions), 'stations': sessions.station.nunique(),
               'duplicate_session_ids': int(sessions.session.duplicated().sum()), 'files_unreadable': invalid,
               'invalid_intervals': audit['invalid_intervals'], 'duplicate_timestamps': audit['duplicate_timestamps'],
               'energy_anomaly_traces': int((sessions.trace_kwh < 0).sum()), 'power_fallback_traces': audit['power_fallback_traces'], 'unavailable_energy_traces': audit['unavailable_energy_traces'], 'bridged_partial_traces': audit['bridged_partial_traces'], 'availability_assumption': 'Zero activity on covered local dates without overlapping measured activity; trace-free dates and energy-changing invalid intervals unavailable. Terminal counter resets are excluded; missing energy uses measured power or zero current when possible. Small cumulative increments allow sampling jitter.',
               'summed_allocated_kwh': float(energy.sum()), 'session_allocated_kwh': float(sessions.study_kwh.sum()),
               'available_hours': int((~missing).sum()), 'monthly': monthly.to_dict('records'),
               'driver_inputs': matching,
               'hourly_sha256': digest(PROCESSED / 'hourly.parquet')}
    save_json(REPORTS / 'data_quality.json', quality)
    manifest['observed_coverage'] = {'first': str(earliest), 'last': str(latest)}
    save_json(MANIFEST, manifest)
    (REPORTS / 'data_quality.md').write_text('# Data quality\n\n' + '\n'.join(f'- {k}: {v}' for k,v in quality.items() if k not in ('monthly','files_unreadable')) + '\n\n| Month | Hours | Available | kWh | Arrivals |\n|---|---:|---:|---:|---:|\n' + '\n'.join('| '+' | '.join(str(x) for x in row.values())+' |' for row in quality['monthly']) + '\n\nSample\n\n```\n'+frame.head().to_string(index=False)+'\n```\n', encoding='utf-8')
    print(f'Validated {len(sessions)} overlapping sessions; {quality["available_hours"]}/{n} available hours', flush=True)
    return frame


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--year', type=int, default=2019)
    run(parser.parse_args().year)
