"""Acquire public data with atomic, verified local caching."""
import argparse
import datetime as dt
import gzip
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import time
import zipfile
import requests
from .common import RAW, CACHE, REPORTS, digest, save_json

REPO = 'https://github.com/tongxin-li/ACN-Data-Static.git'
ARCHIVE = 'https://codeload.github.com/tongxin-li/ACN-Data-Static/zip/refs/heads/main'
GARAGE = 'time series data/caltech/California_Garage_01'
PORTAL = 'https://ev.caltech.edu/dataset.html'
CANDIDATE = 'https://github.com/yvenn-amara/ev-load-open-data'
MANIFEST = REPORTS / 'download_manifest.json'


def git(*args):
    return subprocess.check_output(['git', *args], stderr=subprocess.STDOUT, text=True, timeout=1800).strip()


def verified_gzip(path):
    try:
        with gzip.open(path, 'rb') as stream:
            return bool(stream.read())
    except (OSError, EOFError):
        return False


def stream_download(url, destination, attempts=3):
    partial = destination.with_suffix(destination.suffix + '.part')
    for attempt in range(attempts):
        try:
            with requests.get(url, stream=True, timeout=(20, 90)) as response:
                response.raise_for_status()
                size = int(response.headers.get('Content-Length', 0))
                if size and shutil.disk_usage(destination.parent).free < size * 2:
                    raise OSError('Insufficient disk space for archive')
                total = 0
                with partial.open('wb') as stream:
                    for chunk in response.iter_content(1024 * 1024):
                        stream.write(chunk)
                        total += len(chunk)
                        if total % (100 * 1024 * 1024) == 0:
                            print(f'Downloaded {total / 1024**2:.0f} MiB', flush=True)
                if size and size != total:
                    raise ValueError('Incomplete HTTP transfer')
            with zipfile.ZipFile(partial) as archive:
                if not archive.namelist():
                    raise ValueError('Empty archive')
            os.replace(partial, destination)
            return
        except (requests.RequestException, OSError, ValueError, zipfile.BadZipFile):
            partial.unlink(missing_ok=True)
            if attempt == attempts - 1:
                raise
            time.sleep(2 ** attempt)


def safe_member(name):
    path = PurePosixPath(name)
    return (not path.is_absolute() and '..' not in path.parts and '\\' not in name
            and len(path.parts) == 5 and '/'.join(path.parts[1:-1]) == GARAGE
            and path.name.endswith('.csv.gz') and ':' not in path.name)


def copy_trace(source, destination):
    temp = destination.with_suffix('.gz.part')
    with temp.open('wb') as stream:
        shutil.copyfileobj(source, stream)
    if not verified_gzip(temp):
        temp.unlink(missing_ok=True)
        return False
    os.replace(temp, destination)
    return True


def from_git(target):
    repo = CACHE / 'acn-static'
    if not (repo / '.git').exists():
        print('Cloning archive metadata', flush=True)
        git('clone', '--depth=1', '--filter=blob:none', '--no-checkout', REPO, str(repo))
    commit = git('-C', str(repo), 'rev-parse', 'HEAD')
    git('-C', str(repo), 'sparse-checkout', 'init', '--cone')
    git('-C', str(repo), 'sparse-checkout', 'set', GARAGE)
    print('Checking out garage measurements in bulk', flush=True)
    git('-C', str(repo), 'checkout', 'HEAD')
    files = sorted((repo / GARAGE).glob('*.csv.gz'))
    if not files:
        raise ValueError('Garage directory contains no compressed traces')
    invalid = []
    for index, file in enumerate(files):
        with file.open('rb') as source:
            if not copy_trace(source, target / file.name):
                invalid.append(file.name)
        if index % 2000 == 0:
            print(f'Validated {index + 1}/{len(files)} traces', flush=True)
    return commit, invalid, len(files)


def from_archive(target):
    path = CACHE / 'acn-static.zip'
    if not path.exists() or not zipfile.is_zipfile(path):
        stream_download(ARCHIVE, path)
    invalid = []
    with zipfile.ZipFile(path) as archive:
        members = [name for name in archive.namelist() if safe_member(name)]
        if not members:
            raise ValueError('No matching garage entries in archive')
        for name in members:
            with archive.open(name) as source:
                if not copy_trace(source, target / PurePosixPath(name).name):
                    invalid.append(name)
    return digest(path), invalid, len(members)


def json_page(response):
    response.raise_for_status()
    page = response.json()
    if not isinstance(page, dict) or not isinstance(page.get('_items'), list):
        raise ValueError('Invalid session API JSON')
    return page


def paginate(url, fetch):
    from urllib.parse import urljoin, urlparse
    origin = urlparse(url)
    rows, seen, visited = [], set(), set()
    expected = None
    while url:
        if url in visited or urlparse(url).netloc != origin.netloc or urlparse(url).scheme != origin.scheme:
            raise ValueError('Unsafe or repeated next link')
        visited.add(url)
        page = fetch(url)
        total = page.get('_meta', {}).get('total')
        if total is not None:
            if expected is not None and total != expected:
                raise ValueError('Inconsistent API totals')
            expected = total
        for row in page['_items']:
            key = row.get('sessionID') or row.get('_id')
            if not key or key in seen:
                raise ValueError('Missing or duplicate session ID')
            seen.add(key)
            rows.append(row)
        link = page.get('_links', {}).get('next', {}).get('href')
        url = urljoin('https://ev.caltech.edu/api/v1/' if link and link.startswith('sessions/') else url, link) if link else None
    if expected is not None and len(rows) != expected:
        raise ValueError('Session count mismatch')
    return rows


def metadata(year):
    token = os.environ.get('ACN_API_TOKEN')
    if token:
        base = 'https://ev.caltech.edu/api/v1/sessions/caltech'
        def fetch(url):
            import hashlib
            file = CACHE / f'page-{hashlib.sha256(url.encode()).hexdigest()}.json'
            if file.exists():
                return json.loads(file.read_text(encoding='utf-8'))
            page = json_page(requests.get(url, auth=(token, ''), timeout=30))
            save_json(file, page)
            return page
        from urllib.parse import urlencode
        begin = dt.datetime(year-1,12,25,tzinfo=dt.timezone.utc)
        finish=dt.datetime(year+1,1,3,tzinfo=dt.timezone.utc)
        condition=f'connectionTime>="{begin:%a, %d %b %Y %H:%M:%S} GMT" and connectionTime<"{finish:%a, %d %b %Y %H:%M:%S} GMT"'
        rows = paginate(base+'?'+urlencode({'where':condition}), fetch)
        save_json(RAW / 'sessions.json', rows)
        return {'status': 'authenticated API', 'records': len(rows)}
    from .metadata import run as public_metadata
    if (RAW / "sessions.json").exists():
        return {"status": "cached session records", "records": len(json.loads((RAW / "sessions.json").read_text(encoding="utf-8")))}
    return public_metadata(year)


def run(site='caltech', year=2019):
    if site != 'caltech':
        raise ValueError('Only Caltech California_Garage_01 is supported')
    target = RAW / 'caltech'
    target.mkdir(exist_ok=True)
    old = json.loads(MANIFEST.read_text(encoding='utf-8')) if MANIFEST.exists() else {}
    files = list(target.glob('*.csv.gz'))
    if old.get('status') == 'complete' and len(files) == old.get('valid_files') and all(
            file.stat().st_size == old.get('files', {}).get(file.name, {}).get('size') and
            digest(file) == old['files'][file.name]['sha256'] for file in files):
        print(f'Using verified cache: {len(files)} traces')
        if old.get('metadata', {}).get('status') == 'scenario only' and ((RAW / 'sessions.json').exists() or os.environ.get('ACN_API_TOKEN')):
            old['metadata'] = metadata(year)
            save_json(MANIFEST, old)
        return old
    manifest = {'status': 'unavailable', 'site': site, 'year': year, 'retrieved_utc': dt.datetime.now(dt.timezone.utc).isoformat(), 'sources': [REPO, ARCHIVE, PORTAL, CANDIDATE], 'errors': []}
    for method, source in ((from_git, REPO), (from_archive, ARCHIVE)):
        try:
            version, invalid, expected = method(target)
            files = sorted(target.glob('*.csv.gz'))
            manifest.update(status='complete', source=source, version=version, skipped=invalid,
                            expected_files=expected, valid_files=len(files), files={f.name: {'size': f.stat().st_size, 'sha256': digest(f)} for f in files})
            break
        except Exception as exc:
            manifest['errors'].append({'source': source, 'error': str(exc)})
            print(f'{source}: {exc}', flush=True)
    try:
        manifest['metadata'] = metadata(year)
    except Exception as exc:
        manifest['metadata'] = {'status': 'scenario only', 'error': type(exc).__name__}
    save_json(MANIFEST, manifest)
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site', default='caltech')
    parser.add_argument('--year', type=int, default=2019)
    args = parser.parse_args()
    result = run(args.site, args.year)
    raise SystemExit(0 if result['status'] == 'complete' else 1)

