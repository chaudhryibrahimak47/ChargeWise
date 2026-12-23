"""Reproducible pipeline with artifact fingerprints and cache reuse."""
import argparse
import json
from .common import ROOT, RAW, PROCESSED, REPORTS, digest, save_json
from . import download,preprocess,forecast,simulate


def fingerprint(paths):
    return {str(path.relative_to(ROOT)):digest(path) for path in paths if path.exists()}


def run(force=False):
    manifest=download.run()
    if manifest['status']!='complete':
        raise SystemExit('No validated data. See reports/download_manifest.json and retry python -m chargewise.pipeline')
    state_path=REPORTS/'pipeline_state.json'
    old=json.loads(state_path.read_text(encoding='utf-8')) if state_path.exists() else {}
    prep=fingerprint([RAW/'sessions.json',RAW/'candidate_sessions.json',ROOT/'chargewise/preprocess.py',ROOT/'chargewise/matching.py'])
    prep['trace_version']=manifest.get('version');prep['trace_files']=manifest.get('valid_files')
    if force or old.get('preprocess')!=prep or not all((PROCESSED/x).exists() for x in ['hourly.parquet','sessions.parquet','requests.parquet']):
        preprocess.run()
    else: print('Using cached preprocessing')
    model=fingerprint([PROCESSED/'hourly.parquet',ROOT/'chargewise/forecast.py'])
    if force or old.get('forecast')!=model or not all((PROCESSED/x).exists() for x in ['predictions_energy.parquet','predictions_arrivals.parquet']):
        forecast.run()
    else: print('Using cached models')
    replay=fingerprint([PROCESSED/'sessions.parquet',PROCESSED/'requests.parquet',PROCESSED/'predictions_arrivals.parquet',ROOT/'config.json',ROOT/'chargewise/simulate.py'])
    if force or old.get('replay')!=replay or not all((PROCESSED/x).exists() for x in ['replay_load.parquet','replay_drivers.parquet','replay_actions.parquet']):
        load,drivers,actions=simulate.run();load.to_parquet(PROCESSED/'replay_load.parquet',index=False);drivers.to_parquet(PROCESSED/'replay_drivers.parquet',index=False);actions.to_parquet(PROCESSED/'replay_actions.parquet',index=False)
        simulate.aggregate(load,drivers).to_csv(REPORTS/'replay_metrics.csv',index=False)
    else: print('Using cached replay')
    save_json(state_path,{'preprocess':prep,'forecast':model,'replay':replay})


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--force',action='store_true');run(parser.parse_args().force)
