#!/usr/bin/env python3
"""Cache every Wikimedia Commons image referenced in data/sites/*.json into img/<site-id>/, and write
js/image-manifest.js mapping each remote `src` to its cached relative path.

Runs in GitHub Actions (.github/workflows/cache-images.yml) so image bytes never travel over the
maintainer's own connection. Idempotent: files already cached are skipped; --prune removes orphans.

    python3 tools/cache_images.py [--prune]
"""
import hashlib, io, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITES = ROOT / 'data' / 'sites'
IMG = ROOT / 'img'
MANIFEST = ROOT / 'js' / 'image-manifest.js'
UA = 'PsychedelicExplorer/1.0 (https://github.com/BillTribble/psychedelic-explorer; image cache)'
MAX_W = 960

try:
    from PIL import Image
except ImportError:
    Image = None

CT_EXT = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
}


def images_of(site):
    for im in site.get('images') or []:
        yield im
    for p in site.get('plants') or []:
        if p.get('image'):
            yield p['image']


def src_ext(im):
    path = urllib.parse.urlparse(im['src']).path
    ext = path.rsplit('.', 1)[-1].lower() if '.' in path else 'jpg'
    if ext == 'jpeg':
        ext = 'jpg'
    if ext not in ('jpg', 'png', 'webp', 'gif', 'svg'):
        ext = 'jpg'
    return ext


def slug_stem(im):
    name = (im.get('file') or im['src'].rsplit('/', 1)[-1]).removeprefix('File:')
    stem = name.rpartition('.')[0] or name
    stem = re.sub(r'[^A-Za-z0-9]+', '-', stem).strip('-').lower()[:60] or 'image'
    h = hashlib.sha1(im['src'].encode()).hexdigest()[:8]
    return f'{stem}-{h}'


def fetch(url, tries=5):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                ct = (r.headers.get('Content-Type') or '').split(';')[0].strip().lower()
                return r.read(), ct
        except urllib.error.HTTPError as e:
            if i == tries - 1:
                raise
            wait = 2 * (i + 1)
            if e.code == 429:
                ra = e.headers.get('Retry-After')
                if ra and ra.isdigit():
                    wait = max(wait, min(30, int(ra)))
                else:
                    wait = max(wait, 5 * (i + 1))
            time.sleep(wait)
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


def process_one(job):
    site_id, im = job
    src = im['src']
    stem = slug_stem(im)
    ext = src_ext(im)
    rel = Path('img') / site_id / f'{stem}.{ext}'
    out = ROOT / rel
    if out.exists() and out.stat().st_size > 0:
        return src, rel.as_posix(), False, None
    try:
        data, ct = fetch(src)
        real_ext = CT_EXT.get(ct)
        if real_ext and real_ext != ext:
            ext = real_ext
            rel = Path('img') / site_id / f'{stem}.{ext}'
            out = ROOT / rel
        if Image is not None and ext not in ('gif', 'svg'):
            try:
                pic = Image.open(io.BytesIO(data))
                if pic.width > MAX_W:
                    pic.thumbnail((MAX_W, MAX_W * 4))
                    buf = io.BytesIO()
                    fmt = {'jpg': 'JPEG', 'png': 'PNG', 'webp': 'WEBP'}.get(ext, 'JPEG')
                    if fmt == 'JPEG' and pic.mode not in ('RGB', 'L'):
                        pic = pic.convert('RGB')
                    pic.save(buf, fmt, quality=85, optimize=True)
                    data = buf.getvalue()
            except Exception:
                pass
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(data)
        time.sleep(0.15)
        return src, rel.as_posix(), True, None
    except Exception as e:
        return src, None, False, f'{site_id}: {src} ({e})'


def main():
    prune = '--prune' in sys.argv
    jobs = []
    seen_src = set()
    for f in sorted(SITES.glob('*.json')):
        site = json.loads(f.read_text(encoding='utf-8'))
        for im in images_of(site):
            src = im.get('src')
            if not src or not src.startswith('https://') or src in seen_src:
                continue
            seen_src.add(src)
            jobs.append((site['id'], im))

    manifest, failed, fresh = {}, [], 0
    keep = set()
    with ThreadPoolExecutor(max_workers=2) as pool:
        for src, rel_posix, is_fresh, err in pool.map(process_one, jobs):
            if err:
                failed.append(err)
            elif rel_posix:
                manifest[src] = rel_posix
                keep.add(ROOT / rel_posix)
                if is_fresh:
                    fresh += 1

    if prune and IMG.exists():
        for p in IMG.rglob('*'):
            if p.is_file() and p not in keep:
                p.unlink()

    MANIFEST.write_text(
        '// Generated by tools/cache_images.py (GitHub Actions). Maps Commons src -> cached copy. Do not edit.\n'
        'window.PX = window.PX || {};\n'
        'PX.IMAGE_MANIFEST = ' + json.dumps(manifest, indent=0, sort_keys=True) + ';\n',
        encoding='utf-8',
    )
    print(f'cached {len(manifest)} images ({fresh} new), {len(failed)} failed')
    for line in failed:
        print('  FAILED', line)


if __name__ == '__main__':
    main()
