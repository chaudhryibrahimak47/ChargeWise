"""Join optional session details by normalized ID and verified connection time."""
import json
import re
import pandas as pd
from .common import RAW, PROCESSED, REPORTS, save_json


def normalized(session_id):
    match=re.fullmatch(r'(\d+)_(\d+)_(\d+)_(\d+)_(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d+)',str(session_id))
    if not match: return ''
    return '-'.join(match.groups()[:5])+'T'+'-'.join(match.groups()[5:])


def timestamp(value):
    return pd.to_datetime(value,utc=True,errors='coerce')


def match_metadata(sessions):
    source=RAW/'sessions.json'
    if not source.exists(): source=RAW/'candidate_sessions.json'
    rows=json.loads(source.read_text(encoding='utf-8')) if source.exists() else []
    lookup={normalized(r.get('sessionID')):r for r in rows if r.get('siteID')=='0002' and r.get('timezone')=='America/Los_Angeles'}
    sessions=sessions.copy()
    sessions['connection']=sessions.start
    sessions['departure']=pd.Series(pd.NaT,index=sessions.index,dtype='datetime64[ns, UTC]')
    sessions['metadata_kwh']=float('nan')
    events=[]; conflicts=0; matched=0; deltas=[]
    for i,row in sessions.iterrows():
        meta=lookup.get(row.source_id)
        if not meta: continue
        connection,departure=timestamp(meta.get('connectionTime')),timestamp(meta.get('disconnectTime'))
        if pd.isna(connection) or pd.isna(departure) or departure<=connection or abs((connection-row.start).total_seconds())>120 or meta.get('stationID')!=row.station:
            conflicts+=1;continue
        matched+=1
        sessions.at[i,'connection']=connection
        sessions.at[i,'departure']=departure
        sessions.at[i,'metadata_kwh']=meta.get('kWhDelivered')
        if meta.get('kWhDelivered') is not None: deltas.append(abs(row.trace_kwh-float(meta['kWhDelivered'])))
        for event in meta.get('userInputs') or []:
            modified=timestamp(event.get('modifiedAt')); deadline=timestamp(event.get('requestedDeparture'))
            request=event.get('kWhRequested')
            if pd.notna(modified) and pd.notna(deadline) and request is not None and float(request)>=0 and deadline>modified:
                events.append({'session':row.session,'modified':modified,'planned_departure':deadline,'requested_kwh':float(request)})
    result={'metadata_source':source.name if source.exists() else None,'metadata_records':len(rows),'matched':matched,'unmatched_trace_records':len(sessions)-matched,'conflicting_matches':conflicts,'unmatched_metadata_records':len(rows)-matched,'request_events':len(events),'drivers_with_events':len({e['session'] for e in events}),'median_abs_trace_vs_metadata_kwh':float(pd.Series(deltas,dtype=float).median()) if deltas else None}
    pd.DataFrame(events,columns=['session','modified','planned_departure','requested_kwh']).to_parquet(PROCESSED/'requests.parquet',index=False)
    save_json(REPORTS/'metadata_quality.json',result)
    return sessions,result
