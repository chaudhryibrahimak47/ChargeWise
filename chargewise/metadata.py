"""Public form metadata acquisition in verified, cacheable weekly batches."""
import hashlib
import json
import re
from datetime import datetime,timedelta
from urllib.parse import urljoin
import requests
from .common import CACHE, RAW, save_json

PORTAL='https://ev.caltech.edu/dataset.html'
CANDIDATE='https://raw.githubusercontent.com/yvenn-amara/ev-load-open-data/master/1.%20Input%20Data/7.%20ACN%20Data/Caltech.json'


def validate(data,expected=None):
    rows=data.get('_items') if isinstance(data,dict) else data
    if not isinstance(rows,list) or any(not isinstance(r,dict) or not r.get('sessionID') or not r.get('connectionTime') for r in rows):
        raise ValueError('Invalid session schema')
    reported=data.get('_meta',{}).get('total') if isinstance(data,dict) else None
    for total in (expected,reported):
        if total is not None and int(total)!=len(rows):
            raise ValueError(f'Session count mismatch: {total} vs {len(rows)}')
    if len({r['sessionID'] for r in rows})!=len(rows):
        raise ValueError('Duplicate session IDs in batch')
    return rows


def public_form(year):
    session=requests.Session()
    response=session.get(PORTAL,timeout=30)
    response.raise_for_status()
    token=re.search(r'name="csrf_token"[^>]*value="([^"]+)"',response.text).group(1)
    headers={'X-CSRFToken':token,'Referer':PORTAL}
    def batch(start,end):
        path=CACHE/f'metadata-{start:%Y%m%d}-{end:%Y%m%d}.json'
        if path.exists():
            cached=json.loads(path.read_text(encoding='utf-8'))
            try: return validate(cached['payload'],cached['count'])
            except (ValueError,KeyError): pass
        try:
            fields={'csrf_token':token,'site':'Caltech','start':start.strftime('%m/%d/%Y %I:%M %p'),'end':end.strftime('%m/%d/%Y %I:%M %p'),'min_kWh':'','submit':'Download'}
            count_response=session.post(urljoin(PORTAL,'/_num_sessions'),data=fields,headers=headers,timeout=40)
            count_response.raise_for_status()
            count=int(count_response.json()['result'])
            download=session.post(PORTAL,data=fields,headers=headers,timeout=90)
            download.raise_for_status()
            payload=download.json()
            rows=validate(payload,count)
            save_json(path,{'count':count,'payload':payload})
            return rows
        except (requests.RequestException,ValueError,KeyError):
            if end-start<=timedelta(days=1): raise
            middle=start+timedelta(days=(end-start).days//2)
            return batch(start,middle)+batch(middle,end)
    rows={}
    start=datetime(year-1,12,25); finish=datetime(year+1,1,2)
    while start<finish:
        end=min(start+timedelta(days=7),finish)
        for row in batch(start,end):
            key=row['sessionID']
            if key in rows and row!=rows[key]: raise ValueError('Conflicting duplicate session record')
            rows[key]=row
        print(f'Metadata through {end.date()}: {len(rows)} unique sessions',flush=True)
        start=end
    save_json(RAW/'sessions.json',list(rows.values()))
    return {'status':'public form','records':len(rows),'sha256':hashlib.sha256((RAW/'sessions.json').read_bytes()).hexdigest()}


def candidate():
    response=requests.get(CANDIDATE,timeout=90)
    response.raise_for_status()
    rows=validate(response.json())
    save_json(RAW/'candidate_sessions.json',rows)
    return {'status':'unverified candidate downloaded','records':len(rows),'source':CANDIDATE,'note':'Use only after matching session identifiers, garage and UTC timestamps; snapshot may contain historic web timezone bug.'}


def run(year=2019):
    try: return public_form(year)
    except Exception as exc:
        errors=[{'source':PORTAL,'error':type(exc).__name__+': '+str(exc)[:250]}]
        try: result=candidate()
        except Exception as fallback:
            errors.append({'source':CANDIDATE,'error':type(fallback).__name__+': '+str(fallback)[:250]})
            result={'status':'scenario only'}
        result['errors']=errors
        return result


if __name__=='__main__':
    print(run())
