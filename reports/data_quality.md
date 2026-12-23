# Data quality

- year: 2019
- source_commit_or_hash: abb7cf15cc7108913e965d4375cc7270d532b65f
- archive_observed_first: 2018-05-01 00:31:59+00:00
- archive_observed_last: 2020-12-03 03:24:48+00:00
- study_start: 2019-01-01 08:00:00+00:00
- study_end_exclusive: 2020-01-01 08:00:00+00:00
- traces_overlapping: 11688
- stations: 54
- duplicate_session_ids: 0
- invalid_intervals: 756
- duplicate_timestamps: 4178
- energy_anomaly_traces: 0
- power_fallback_traces: 348
- unavailable_energy_traces: 0
- bridged_partial_traces: 0
- availability_assumption: Zero activity on covered local dates without overlapping measured activity; trace-free dates and energy-changing invalid intervals unavailable. Terminal counter resets are excluded; missing energy uses measured power or zero current when possible. Small cumulative increments allow sampling jitter.
- summed_allocated_kwh: 93967.29212637585
- session_allocated_kwh: 93967.29212637586
- available_hours: 8461
- driver_inputs: {'metadata_source': 'sessions.json', 'metadata_records': 10674, 'matched': 10501, 'unmatched_trace_records': 1187, 'conflicting_matches': 82, 'unmatched_metadata_records': 173, 'request_events': 10642, 'drivers_with_events': 8957, 'median_abs_trace_vs_metadata_kwh': 0.0005022221999979593}
- hourly_sha256: bddfb64317f53717495477bd088bc3a5f0697110d9474b12a1cb1c0c6ee92ad4

| Month | Hours | Available | kWh | Arrivals |
|---|---:|---:|---:|---:|
| 2019-01 | 744 | 716 | 9410.723473974112 | 1055.0 |
| 2019-02 | 672 | 633 | 8055.379817181625 | 1047.0 |
| 2019-03 | 743 | 729 | 8381.732791061575 | 1055.0 |
| 2019-04 | 720 | 693 | 7897.201274035159 | 1100.0 |
| 2019-05 | 744 | 730 | 7966.54919267056 | 1057.0 |
| 2019-06 | 720 | 704 | 6865.903789470529 | 977.0 |
| 2019-07 | 744 | 723 | 6200.522137350477 | 911.0 |
| 2019-08 | 744 | 705 | 6468.7644480333165 | 946.0 |
| 2019-09 | 720 | 689 | 6605.845950181764 | 933.0 |
| 2019-10 | 744 | 722 | 7707.19623447808 | 1038.0 |
| 2019-11 | 721 | 712 | 6625.087885353121 | 864.0 |
| 2019-12 | 744 | 705 | 5039.816258600075 | 703.0 |

Sample

```
                timestamp  energy_kwh  arrival_count  sampled_port_hours  energy_available                local_time  local_hour  weekday
2019-01-01 08:00:00+00:00    6.752174            0.0            2.000000              True 2019-01-01 00:00:00-08:00           0        1
2019-01-01 09:00:00+00:00    6.437142            0.0            1.118333              True 2019-01-01 01:00:00-08:00           1        1
2019-01-01 10:00:00+00:00    3.447701            0.0            1.000000              True 2019-01-01 02:00:00-08:00           2        1
2019-01-01 11:00:00+00:00    0.000000            0.0            1.000000              True 2019-01-01 03:00:00-08:00           3        1
2019-01-01 12:00:00+00:00    0.000000            0.0            1.000000              True 2019-01-01 04:00:00-08:00           4        1
```
