"""Exploratory diagnostics used in the notebook and dashboard."""
import numpy as np
import pandas as pd
from statsmodels.tsa.seasonal import MSTL
from statsmodels.tsa.stattools import acf,pacf,adfuller,kpss
from .forecast import filled
from .common import TZ


def patterns(frame):
    clean=frame.copy()
    local=clean.timestamp.dt.tz_convert(TZ)
    clean['weekday']=local.dt.dayofweek
    clean['hour']=local.dt.hour
    clean['day_type']=np.where(clean.weekday<5,'Weekday','Weekend')
    heat=clean.pivot_table(index='weekday',columns='hour',values='energy_kwh',aggfunc='mean').reindex(index=range(7),columns=range(24))
    profile=clean.groupby(['day_type','hour'],as_index=False).energy_kwh.mean()
    return heat,profile


def decompose(frame):
    series=filled(frame.set_index('timestamp').energy_kwh)
    result=MSTL(series,periods=(24,168),stl_kwargs={'robust':True}).fit()
    return pd.DataFrame({'timestamp':series.index,'observed':series,'trend':result.trend,'daily':result.seasonal['seasonal_24'],'weekly':result.seasonal['seasonal_168'],'residual':result.resid}).reset_index(drop=True)


def stationarity(series):
    clean=filled(series)
    adf=adfuller(clean,autolag='AIC'); kp=kpss(clean,regression='c',nlags='auto')
    return {'ADF statistic':adf[0],'ADF p-value':adf[1],'KPSS statistic':kp[0],'KPSS p-value':kp[1]}


def correlations(series,lags=168):
    clean=filled(series)
    lags=min(lags,len(clean)//2-1)
    return pd.DataFrame({'lag':range(lags+1),'ACF':acf(clean,nlags=lags,fft=True),'PACF':pacf(clean,nlags=lags,method='ld')})
