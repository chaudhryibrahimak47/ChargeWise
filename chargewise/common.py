from pathlib import Path
import json
import hashlib
import os

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'data/raw'
CACHE = ROOT / 'data/cache'
PROCESSED = ROOT / 'data/processed'
REPORTS = ROOT / 'reports'
TZ = 'America/Los_Angeles'
for directory in (RAW, CACHE, PROCESSED, REPORTS):
    directory.mkdir(parents=True, exist_ok=True)


def digest(path):
    with open(path, 'rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def save_json(path, result):
    temp = path.with_suffix(path.suffix + '.part')
    temp.write_text(json.dumps(result, indent=2, default=str), encoding='utf-8')
    os.replace(temp, path)
