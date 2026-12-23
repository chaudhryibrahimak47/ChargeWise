"""Time-safe rolling-origin forecasts with fixed training fits and validation selection."""
import time
import warnings
import numpy as np
import pandas as pd
from statsmodels.tsa.statespace.sarimax import SARIMAX
from statsmodels.tsa.holtwinters import ExponentialSmoothing
import holidays
from .common import PROCESSED, REPORTS, TZ, save_json, digest

HORIZON = 24
WEEKLY = 'Weekly naive'
DAILY = 'Daily naive'


def filled(series):
    """Use only earlier observations for missing history."""
    result = series.copy()
    for lag in (168, 24, 1):
        result = result.fillna(result.shift(lag))
    return result.ffill().fillna(0)


def dates(index):
    local = index.tz_convert(TZ)
    return local[(local.hour == 0) & (local.minute == 0)].tz_convert('UTC')


def calendar(index, daily=2, weekly=2, indicators=True):
    local = index.tz_convert(TZ)
    hour = local.hour.to_numpy() + local.minute.to_numpy() / 60
    week_hour = local.dayofweek.to_numpy() * 24 + hour
    columns = {'constant': np.ones(len(index))}
    for name, phase, period, order in [('day', hour, 24, daily), ('week', week_hour, 168, weekly)]:
        for k in range(1, min(order, period // 2 - 1) + 1):
            if name == 'week' and k % 7 == 0 and k // 7 <= daily:
                continue
            columns[f'{name}_sin{k}'] = np.sin(2 * np.pi * k * phase / period)
            columns[f'{name}_cos{k}'] = np.cos(2 * np.pi * k * phase / period)
    if indicators:
        us = holidays.US(subdiv='CA', years=sorted(set(local.year)))
        columns['weekend'] = (local.dayofweek >= 5).astype(float)
        columns['holiday'] = np.array([day in us for day in local.date], dtype=float)
    return pd.DataFrame(columns, index=index)


def direct_features(values, index, origins):
    rows = []
    for origin in origins:
        history = values[:origin]
        lag = [history[-x] for x in (1, 2, 3, 24, 48, 168)]
        roll = [stat(history[-length:]) for length in (6, 24, 168) for stat in (np.mean, np.std)]
        future = index[origin:origin + HORIZON]
        cal = calendar(future, 2, 2, True).drop(columns='constant').to_numpy()
        block = np.column_stack([np.repeat([lag + roll], len(future), axis=0), np.arange(1, len(future)+1), cal])
        rows.append(block)
    return np.vstack(rows)


def split_positions(index):
    local = index.tz_convert(TZ)
    year = int(local[0].year)
    train = int(index.searchsorted(pd.Timestamp(f'{year}-09-01', tz=TZ)))
    test = int(index.searchsorted(pd.Timestamp(f'{year}-11-01', tz=TZ)))
    if train < 168 * 4 or test - train < 168 or len(index) - test < 168:
        train, test = int(len(index) * .65), int(len(index) * .83)
    return train, test


def metrics(predictions):
    rows = []
    for (split, model), block in predictions.groupby(['split','model']):
        valid = block.dropna(subset=['actual','forecast'])
        err = valid.actual - valid.forecast
        peaks = []
        for _, day in valid.groupby('origin'):
            if len(day) == HORIZON:
                peaks.append((abs(day.actual.max()-day.forecast.max()), abs(int(day.loc[day.actual.idxmax(),'horizon'])-int(day.loc[day.forecast.idxmax(),'horizon']))))
        row = {'split':split,'model':model,'n':len(valid),'mae':err.abs().mean(),'rmse':np.sqrt((err**2).mean()),
               'peak_mae':np.mean([p[0] for p in peaks]) if peaks else np.nan,
               'peak_timing_mae_hours':np.mean([p[1] for p in peaks]) if peaks else np.nan,
               'runtime_seconds':block.runtime_seconds.sum()/HORIZON}
        for level in (80,95):
            lo, hi = f'lower{level}', f'upper{level}'
            calibrated = valid.dropna(subset=[lo,hi]) if lo in valid else valid.iloc[:0]
            row[f'coverage{level}'] = ((calibrated.actual >= calibrated[lo]) & (calibrated.actual <= calibrated[hi])).mean() if len(calibrated) else np.nan
            row[f'width{level}'] = (calibrated[hi]-calibrated[lo]).mean() if len(calibrated) else np.nan
        rows.append(row)
    return pd.DataFrame(rows)


def calibrate(predictions):
    predictions = predictions.copy()
    residual = predictions[predictions.split=='validation'].assign(error=lambda x:(x.actual-x.forecast).abs())
    for level in (80, 95):
        quantile = residual.groupby(['model','horizon']).error.quantile(level/100)
        radius = pd.MultiIndex.from_frame(predictions[['model','horizon']]).map(quantile).to_numpy(float)
        radius[predictions.split!='test'] = np.nan
        predictions[f'lower{level}'] = np.maximum(0,predictions.forecast-radius)
        predictions[f'upper{level}'] = predictions.forecast+radius
    return predictions


def experiment(series, *, arrival=False):
    from xgboost import XGBRegressor
    index = series.index
    values = filled(series).to_numpy(float)
    train, test = split_positions(index)
    origins = [index.get_loc(stamp) for stamp in dates(index) if index.get_loc(stamp) >= train and index.get_loc(stamp)+24 <= len(index)]
    # Origins crossing split boundary are omitted from validation; all methods share origins.
    origins = [p for p in origins if p >= test or p + HORIZON <= test]
    if not origins:
        raise ValueError('Insufficient rolling origins')
    records = []
    def add(name, p, forecast, runtime):
        forecast = np.maximum(0, np.asarray(forecast, dtype=float))
        for h in range(HORIZON):
            records.append((name, index[p], index[p+h], h+1, series.iloc[p+h], forecast[h], 'test' if p>=test else 'validation',runtime))
    for p in origins:
        add(DAILY,p,values[p-24:p],0)
        add(WEEKLY,p,values[p-168:p-144],0)
    variants = [('Fourier daily',2,0,False),('Fourier daily + weekly',2,2,False),('Fourier + calendar',2,2,True),('Fourier + calendar (1,1)',1,1,True),('Fourier + calendar (3,3)',3,3,True),('Fourier weekly',0,2,False),('Fourier daily + calendar',2,0,True),('Fourier weekly + calendar',0,2,True),('Calendar AR(1)',0,0,True),('AR(1)',0,0,False)]
    if not arrival:
        # Fit a daily seasonal Holt-Winters model on training history; update its level using observed history.
        tic = time.perf_counter()
        hw = ExponentialSmoothing(values[:train], trend=None, seasonal='add', seasonal_periods=24, initialization_method='estimated').fit(optimized=True)
        fit_runtime = time.perf_counter()-tic
        alpha, gamma = hw.params['smoothing_level'], hw.params['smoothing_seasonal']
        level = float(hw.level[-1]); season = np.asarray(hw.season[-24:]).copy(); cursor = train
        for p in origins:
            tic = time.perf_counter()
            while cursor < p:
                position=(cursor-train)%24; old=season[position]; previous=level
                level=alpha*(values[cursor]-old)+(1-alpha)*previous
                season[position]=gamma*(values[cursor]-previous)+(1-gamma)*old
                cursor+=1
            forecast = [level+season[(p-train+h)%24] for h in range(24)]
            add('Holt-Winters',p,forecast,time.perf_counter()-tic+fit_runtime/len(origins))
        # A seasonal AR model with multiplicative lag 24, estimated by maximum likelihood.
        variants = [('SARIMA (1,0,0)(1,0,0,24)',0,0,False)]+variants
    for name,d,w,ind in variants:
        print(f'Fitting {name} ({"arrivals" if arrival else "energy"})',flush=True)
        tic = time.perf_counter()
        exog = calendar(index,d,w,ind)
        # Drop constant features and collinear columns on training history, retaining intercept.
        keep=[]
        for col in exog:
            proposed=keep+[col]
            if np.linalg.matrix_rank(exog.iloc[:train][proposed].to_numpy()) == len(proposed):
                keep=proposed
        exog=exog[keep].to_numpy()
        if name.startswith('SARIMA'):
            # Maximum-likelihood multiplicative seasonal ARIMA benchmark.
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                result=SARIMAX(values[:train],exog=exog[:train],order=(1,0,0),seasonal_order=(1,0,0,24),
                               enforce_stationarity=True, enforce_invertibility=True).fit(disp=False,maxiter=25)
            cursor=train; fit_runtime=time.perf_counter()-tic
            for p in origins:
                tic=time.perf_counter()
                if p>cursor:
                    result=result.extend(values[cursor:p],exog=exog[cursor:p]); cursor=p
                add(name,p,result.forecast(HORIZON,exog=exog[p:p+HORIZON]),time.perf_counter()-tic+fit_runtime/len(origins))
        else:
            # Feasible generalized least squares estimates Fourier/calendar regression
            # with stationary ARIMA(1,0,0) errors via iterative prewhitening.
            x=exog[:train]; y=values[:train]
            beta=np.linalg.lstsq(x,y,rcond=None)[0]
            phi=0.
            for iteration in range(8):
                residual=y-x@beta
                denom=residual[:-1]@residual[:-1]
                phi=float(np.clip((residual[:-1]@residual[1:])/denom,-.98,.98)) if denom>0 else 0.
                updated=np.linalg.lstsq(x[1:]-phi*x[:-1],y[1:]-phi*y[:-1],rcond=None)[0]
                if np.allclose(beta,updated,rtol=1e-5,atol=1e-6):
                    beta=updated;break
                beta=updated
            fit_runtime=time.perf_counter()-tic
            for p in origins:
                tic=time.perf_counter()
                residual=values[p-1]-exog[p-1]@beta
                forecast=exog[p:p+HORIZON]@beta+phi**np.arange(1,HORIZON+1)*residual
                add(name,p,forecast,time.perf_counter()-tic+fit_runtime/len(origins))
    print(f'Fitting XGBoost ({"arrivals" if arrival else "energy"})',flush=True)
    tic=time.perf_counter()
    train_origins=range(168,train-HORIZON+1,3)
    features=direct_features(values,index,train_origins)
    targets=np.concatenate([series.iloc[p:p+HORIZON].to_numpy() for p in train_origins])
    mask=np.isfinite(targets)
    model=XGBRegressor(n_estimators=140,max_depth=5,learning_rate=.065,subsample=.85,colsample_bytree=.9,n_jobs=2,random_state=473)
    model.fit(features[mask],targets[mask])
    fit_runtime=time.perf_counter()-tic
    for p in origins:
        tic=time.perf_counter(); forecast=model.predict(direct_features(values,index,[p]))
        add('XGBoost direct',p,forecast,time.perf_counter()-tic+fit_runtime/len(origins))
    predictions=pd.DataFrame(records,columns=['model','origin','target','horizon','actual','forecast','split','runtime_seconds'])
    predictions=calibrate(predictions)
    scores=metrics(predictions)
    winner=scores[scores.split=='validation'].sort_values('mae').iloc[0].model
    return predictions,scores,winner,{'training_end_exclusive':str(index[train]),'validation_end_exclusive':str(index[test]),'test_end_exclusive':str(index[-1]+pd.Timedelta(hours=1)), 'training_start':str(index[0])}


def run():
    path=PROCESSED/'hourly.parquet'
    frame=pd.read_parquet(path).set_index('timestamp')
    # Keep calendar gaps visible; never train on missing labels in XGBoost or score them.
    summaries={}
    for target,suffix in [('energy_kwh','energy'),('arrival_count','arrivals')]:
        predictions,scores,winner,split=experiment(frame[target],arrival=suffix=='arrivals')
        predictions.to_parquet(PROCESSED/f'predictions_{suffix}.parquet',index=False)
        predictions.to_csv(PROCESSED/f'predictions_{suffix}.csv',index=False)
        scores.to_csv(REPORTS/f'metrics_{suffix}.csv',index=False)
        summaries[suffix]={'winner':winner,'split':split,'validation_mae':float(scores[(scores.model==winner)&(scores.split=='validation')].mae.iloc[0]),'test_mae':float(scores[(scores.model==winner)&(scores.split=='test')].mae.iloc[0]),'weekly_naive_test_mae':float(scores[(scores.model==WEEKLY)&(scores.split=='test')].mae.iloc[0])}
    summaries['hourly_sha256']=digest(path)
    save_json(REPORTS/'experiment.json',summaries)
    print(summaries,flush=True)


if __name__=='__main__':
    run()
