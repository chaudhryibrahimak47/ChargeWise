"""Rolling, hourly charging scheduling with explicit future-arrival cohorts."""
from collections import defaultdict
import json
import numpy as np
import pandas as pd
from scipy.optimize import linprog
from scipy.sparse import csr_matrix, eye, hstack, kron
from .common import ROOT, PROCESSED, REPORTS, TZ, save_json

POLICIES=['Immediate','Earliest departure','No reservation','Weekly naive reservation','Forecast guided','Uncertainty aware']


def config():
    return json.loads((ROOT/'config.json').read_text(encoding='utf-8-sig'))


def tariff(times, settings, flat=False):
    hours=times.tz_convert(TZ).hour
    if flat: return np.full(len(times),settings['off_peak_dollars_per_kwh'])
    return np.where((hours>=settings['peak_start_local_hour'])&(hours<settings['peak_end_local_hour']),settings['peak_dollars_per_kwh'],settings['off_peak_dollars_per_kwh'])


def optimize(vehicles, future, prices, capacity, peak_weight, shortfall_weight):
    """Rows are (remaining kWh, earliest slot, deadline slot, max kW). First action only."""
    groups=list(vehicles)+list(future)
    if not groups: return np.zeros(len(vehicles))
    horizon=len(prices); count=len(groups); x_count=count*horizon
    # Variables hourly kWh, per-cohort unmet kWh and maximum hourly site kW.
    cost=np.r_[np.tile(prices,count)+np.tile(np.arange(horizon)*1e-4,count),np.full(count,shortfall_weight),peak_weight]
    bounds=[]
    for remaining,arrival,departure,power in groups:
        bounds.extend((0,max(0,min(1,departure-h))*power) if h>=arrival else (0,0) for h in range(horizon))
    bounds += [(0,max(0,g[0])) for g in groups]+[(0,capacity)]
    equality=hstack([kron(eye(count),np.ones((1,horizon))),eye(count),csr_matrix((count,1))],format='csr')
    inequality=hstack([kron(np.ones((1,count)),eye(horizon)),csr_matrix((horizon,count)),-np.ones((horizon,1))],format='csr')
    rhs=np.array([max(0,g[0]) for g in groups],dtype=float)
    for method,presolve in [('highs-ds',True),('highs-ipm',True),('highs-ds',False)]:
        result=linprog(cost,A_ub=inequality,b_ub=np.zeros(horizon),A_eq=equality,b_eq=rhs,bounds=bounds,method=method,options={'presolve':presolve})
        if result.success: break
    if not result.success:
        raise RuntimeError(f'Charging LP failed after alternate solvers: {result.message}')
    return result.x[:x_count].reshape(count,horizon)[:len(vehicles),0]


def training_profile(sessions, train_end, settings):
    train=sessions[(sessions.connection<train_end)&(sessions.last_measurement<train_end)&(sessions.departure.isna()|(sessions.departure<train_end))].copy()
    train['hour']=train.connection.dt.tz_convert(TZ).dt.hour
    train['dwell']=(train.departure-train.connection).dt.total_seconds()/3600
    request=train.groupby('hour').trace_kwh.median().clip(lower=.1,upper=60)
    dwell=train.groupby('hour').dwell.median().clip(lower=1,upper=24)
    global_energy=float(train.trace_kwh.median()) if len(train) else 12.
    if not np.isfinite(global_energy) or global_energy<=0: global_energy=12.
    energy_factor=settings.get('estimated_energy_multiplier',1.0)
    dwell_factor=settings.get('estimated_dwell_multiplier',1.0)
    return {h:((float(request.get(h,global_energy)) if np.isfinite(request.get(h,global_energy)) else global_energy)*energy_factor,
               (float(dwell.get(h,settings['assumed_dwell_hours'])) if np.isfinite(dwell.get(h,np.nan)) else settings['assumed_dwell_hours'])*dwell_factor) for h in range(24)}


def prepare(sessions, requests, profile, settings):
    vehicles={}
    by_session={key:block.sort_values('modified').to_dict('records') for key,block in requests.groupby('session')}
    for row in sessions.itertuples():
        arrival=row.connection
        energy,dwell=profile[arrival.tz_convert(TZ).hour]
        hypothetical=pd.isna(row.departure)
        estimated=arrival+pd.Timedelta(hours=dwell)
        departure=estimated if hypothetical else row.departure
        if departure<=arrival: continue
        vehicles[row.session]={'arrival':arrival,'departure':departure,'estimated_departure':estimated,'estimate':energy,'events':by_session.get(row.session,[]),'hypothetical':hypothetical}
    return vehicles


def known_request(vehicle, when):
    # Requests and modifications are revealed only when their timestamp has passed.
    event=None
    for candidate in vehicle['events']:
        if candidate['modified']<=when: event=candidate
        else: break
    if event is None: return vehicle['estimate'],vehicle['estimated_departure']
    return event['requested_kwh'],event['planned_departure']


def forecast_at(prediction, model):
    block=prediction[(prediction.model==model)].sort_values('origin')
    return {origin:{row.target:(row.forecast,row.upper80) for row in day.itertuples()} for origin,day in block.groupby('origin')}


def replay(vehicles, start, end, settings, profile, predictions, winner, policy, flat=False, history=None):
    hours=pd.date_range(start,end,freq='h',inclusive='left')
    # Warm-up includes vehicles already present, maintaining continuity across midnight.
    warm_start=start-pd.Timedelta(hours=24)
    timeline=pd.date_range(warm_start,end,freq='h',inclusive='left')
    relevant={key:v for key,v in vehicles.items() if v['arrival']<end and v['departure']>warm_start}
    arrival_schedule=defaultdict(list)
    for key,v in relevant.items(): arrival_schedule[max(warm_start,v['arrival'].ceil('h'))].append(key)
    active={}; delivered=defaultdict(float); target={}; logs=[]; actions=[]
    capacity=settings['site_capacity_kw']; port=settings['port_limit_kw']; horizon=24
    lookup=forecast_at(predictions,'Weekly naive' if policy=='Weekly naive reservation' else winner) if policy in POLICIES[3:] else {}
    origins=sorted(lookup); pointer=0; latest={}
    for now in timeline:
        for key in list(active):
            if active[key]['departure']<=now: active.pop(key)
        for key in arrival_schedule[now]:
            if relevant[key]['departure']>now: active[key]=relevant[key]
        while pointer<len(origins) and origins[pointer]<=now:
            latest=lookup[origins[pointer]];pointer+=1
        keys=list(active); groups=[]
        for key in keys:
            vehicle=active[key]; requested,deadline=known_request(vehicle,now)
            target[key]=requested
            remaining=max(0,requested-delivered[key]); window=(deadline-now).total_seconds()/3600
            if window<=0: window=1.0  # Still connected at the decision: allow one additional hour.
            groups.append((remaining,0,window,port))
        future_times=pd.date_range(now,periods=horizon,freq='h'); prices=tariff(future_times,settings,flat)
        if policy in ('Immediate','Earliest departure'):
            order=range(len(keys)) if policy=='Immediate' else sorted(range(len(keys)),key=lambda i:known_request(active[keys[i]],now)[1])
            # Immediate begins on connection, EDF prioritizes driver's current declared or estimated deadline.
            power=np.zeros(len(keys)); left=capacity
            for i in order:
                power[i]=min(groups[i][0],port*min(1,groups[i][2]),left);left-=power[i]
        else:
            cohorts=[]
            if policy!='No reservation':
                for h in range(1,horizon):
                    arrival_hour=future_times[h]-pd.Timedelta(hours=1)
                    estimate,upper=latest.get(arrival_hour,(np.nan,np.nan))
                    if not np.isfinite(estimate):
                        lag=arrival_hour-pd.Timedelta(hours=168)
                        estimate=history.get(lag,0) if history is not None and lag<now else 0
                    count=max(0,upper if policy=='Uncertainty aware' and np.isfinite(upper) else estimate)
                    if count<.01:continue
                    energy,dwell=profile[arrival_hour.tz_convert(TZ).hour]
                    cohorts.append((count*energy,h,min(horizon,h+dwell),count*port))
            # Ignore completed vehicles in LP to reduce overhead; map to original indices.
            pending=[i for i,g in enumerate(groups) if g[0]>1e-8 and g[2]>0]
            power=np.zeros(len(keys))
            if pending:
                power[pending]=optimize([groups[i] for i in pending],cohorts,prices,capacity,settings['peak_penalty_dollars_per_kw'],settings['shortfall_penalty_dollars_per_kwh'])
        total=0.
        for key,planned in zip(keys,power):
            # Unexpected departures cut off service; actual departures never inform the planned action.
            fraction=min(1,max(0,(active[key]['departure']-now).total_seconds()/3600))
            actual=min(planned,port*fraction); delivered[key]+=actual;total+=actual
            if now>=start and actual>1e-8: actions.append({'timestamp':now,'session':key,'planned_kwh':planned,'served_kwh':actual,'policy':policy})
        if now>=start: logs.append({'timestamp':now,'policy':policy,'load_kw':total,'cost':total*prices[0],'capacity_kw':capacity})
    outcomes=[]
    for key,v in relevant.items():
        if start<=v['departure']<=end:
            goal,_=known_request(v,v['departure']); served=delivered[key]
            outcomes.append({'session':key,'policy':policy,'departure':v['departure'],'arrival':v['arrival'],'requested_kwh':goal,'served_kwh':served,'unmet_kwh':max(0,goal-served),'fully_served':served>=goal-1e-3,'scenario_dwell':v['hypothetical']})
    return pd.DataFrame(logs,columns=['timestamp','policy','load_kw','cost','capacity_kw']),pd.DataFrame(outcomes,columns=['session','policy','departure','arrival','requested_kwh','served_kwh','unmet_kwh','fully_served','scenario_dwell']),pd.DataFrame(actions,columns=['timestamp','session','planned_kwh','served_kwh','policy'])


def aggregate(load, drivers):
    result=load.groupby('policy').agg(cost=('cost','sum'),peak_kw=('load_kw','max'),energy_served_window=('load_kw','sum')).reset_index()
    if len(drivers):
        result=result.merge(drivers.groupby('policy').agg(energy_served_departures=('served_kwh','sum'),unmet_kwh=('unmet_kwh','sum'),fully_served=('fully_served','mean'),departures=('session','size')).reset_index(),on='policy',how='left')
    baseline=result.loc[result.policy=='Immediate','energy_served_window'].iloc[0]
    result['lower_energy_than_immediate']=result.energy_served_window<baseline-.01
    return result


def run(start=None,end=None,settings=None,flat=False,policies=POLICIES):
    settings=settings or config(); summary=json.loads((REPORTS/'experiment.json').read_text(encoding='utf-8'))
    split=summary['arrivals']['split']; train=pd.Timestamp(split['training_end_exclusive'])
    start=pd.Timestamp(start or split['validation_end_exclusive']);end=pd.Timestamp(end or split['test_end_exclusive'])
    sessions=pd.read_parquet(PROCESSED/'sessions.parquet');requests=pd.read_parquet(PROCESSED/'requests.parquet')
    predictions=pd.read_parquet(PROCESSED/'predictions_arrivals.parquet')
    profile=training_profile(sessions,train,settings); vehicles=prepare(sessions,requests,profile,settings)
    history=pd.read_parquet(PROCESSED/'hourly.parquet').set_index('timestamp').arrival_count.fillna(0)
    loads=[];drivers=[];actions=[]
    for policy in policies:
        print(f'Replaying {policy}',flush=True)
        load,driver,action=replay(vehicles,start,end,settings,profile,predictions,summary['arrivals']['winner'],policy,flat,history)
        loads.append(load); drivers.append(driver);actions.append(action)
    return pd.concat(loads,ignore_index=True),pd.concat(drivers,ignore_index=True),pd.concat(actions,ignore_index=True)


if __name__=='__main__':
    load,drivers,actions=run()
    load.to_parquet(PROCESSED/'replay_load.parquet',index=False);drivers.to_parquet(PROCESSED/'replay_drivers.parquet',index=False);actions.to_parquet(PROCESSED/'replay_actions.parquet',index=False)
    scores=aggregate(load,drivers);scores.to_csv(REPORTS/'replay_metrics.csv',index=False);print(scores.to_string(index=False))
