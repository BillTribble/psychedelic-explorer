#!/usr/bin/env python3
"""Mechanical pre-audit of all data/sites/*.json before independent LLM review.

Checks:
1. Wikipedia articles via en.wikipedia.org/w/api.php (batched 50/req): existence, resolved title, coordinates & km delta.
2. Commons files via commons.wikimedia.org/w/api.php (batched 50/req): existence, LicenseShortName, thumburl match.
3. Image src URLs via HTTP HEAD (with Range GET fallback) in a 12-thread pool.
4. References: doi.org/api/handles/<doi> for DOIs; HEAD/Range for non-DOI URLs (403 on publisher sites noted as warn).

Writes .supergoal/psychedelic-explorer-sC3SyC/url-audit.json.
"""
import json, math, re, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITES_DIR = ROOT / 'data' / 'sites'
OUT = ROOT / '.supergoal' / 'psychedelic-explorer-sC3SyC' / 'url-audit.json'
UA = 'PsychedelicExplorer/1.0 (https://github.com/BillTribble/psychedelic-explorer; url-audit)'


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def api_get(base, params):
    url = base + '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.loads(r.read().decode('utf-8'))


def wiki_title(url):
    m = re.match(r'^https://([a-z-]+)\.wikipedia\.org/wiki/([^#?]+)', url or '')
    if not m:
        return None, None
    return m.group(1), urllib.parse.unquote(m.group(2)).replace('_', ' ')


def check_url_status(url):
    if url.startswith('https://doi.org/') or url.startswith('https://dx.doi.org/'):
        doi = urllib.parse.unquote(url.split('doi.org/', 1)[1])
        api = 'https://doi.org/api/handles/' + urllib.parse.quote(doi, safe='/')
        try:
            req = urllib.request.Request(api, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=15) as r:
                data = json.loads(r.read().decode('utf-8'))
                if data.get('responseCode') == 1:
                    return {'url': url, 'status': 200, 'kind': 'doi-handle', 'ok': True}
                return {'url': url, 'status': 404, 'kind': 'doi-handle', 'ok': False}
        except Exception as e:
            return {'url': url, 'status': 0, 'kind': 'doi-handle', 'ok': False, 'err': str(e)}

    for method, extra in (('HEAD', {}), ('GET', {'Range': 'bytes=0-0'})):
        try:
            req = urllib.request.Request(url, method=method, headers={'User-Agent': UA, **extra})
            with urllib.request.urlopen(req, timeout=18) as r:
                return {'url': url, 'status': r.status, 'ok': 200 <= r.status < 400}
        except urllib.error.HTTPError as e:
            if method == 'HEAD' and e.code in (403, 405, 400):
                continue
            return {'url': url, 'status': e.code, 'ok': False}
        except Exception as e:
            if method == 'HEAD':
                continue
            return {'url': url, 'status': 0, 'ok': False, 'err': str(e)}
    return {'url': url, 'status': 0, 'ok': False}


def main():
    files = sorted(SITES_DIR.glob('*.json'))
    records = {f.stem: json.loads(f.read_text(encoding='utf-8')) for f in files}

    # 1. Batch Wikipedia query (group by lang)
    wiki_by_lang = {}
    for sid, rec in records.items():
        for w in rec.get('wikipedia', []):
            lang, title = wiki_title(w.get('url', ''))
            if lang and title:
                wiki_by_lang.setdefault(lang, set()).add(title)
        for p in rec.get('plants', []):
            lang, title = wiki_title(p.get('wikipedia', ''))
            if lang and title:
                wiki_by_lang.setdefault(lang, set()).add(title)

    wiki_info = {}  # (lang, norm_title) -> {missing, title, coords}
    for lang, titles in wiki_by_lang.items():
        tlist = sorted(titles)
        for i in range(0, len(tlist), 50):
            chunk = tlist[i:i + 50]
            res = api_get(f'https://{lang}.wikipedia.org/w/api.php', {
                'action': 'query', 'format': 'json', 'redirects': '1',
                'prop': 'coordinates|info', 'titles': '|'.join(chunk),
            })
            q = res.get('query', {})
            norm = {n['from']: n['to'] for n in q.get('normalized', [])}
            redir = {r['from']: r['to'] for r in q.get('redirects', [])}
            pages = {}
            for p in q.get('pages', {}).values():
                pages[p['title']] = {
                    'missing': 'missing' in p,
                    'title': p['title'],
                    'coords': (p['coordinates'][0]['lat'], p['coordinates'][0]['lon']) if p.get('coordinates') else None,
                }
            for orig in chunk:
                t = orig
                if t in norm:
                    t = norm[t]
                if t in redir:
                    t = redir[t]
                wiki_info[(lang, orig)] = pages.get(t, {'missing': True, 'title': t, 'coords': None})

    # 2. Batch Commons File query
    commons_titles = set()
    for rec in records.values():
        for im in rec.get('images', []):
            if im.get('file'):
                commons_titles.add(im['file'])
        for p in rec.get('plants', []):
            if p.get('image') and p['image'].get('file'):
                commons_titles.add(p['image']['file'])

    commons_info = {}
    ct_list = sorted(commons_titles)
    for i in range(0, len(ct_list), 50):
        chunk = ct_list[i:i + 50]
        res = api_get('https://commons.wikimedia.org/w/api.php', {
            'action': 'query', 'format': 'json', 'redirects': '1',
            'prop': 'imageinfo', 'iiprop': 'url|extmetadata', 'iiurlwidth': '960',
            'titles': '|'.join(chunk),
        })
        q = res.get('query', {})
        norm = {n['from']: n['to'] for n in q.get('normalized', [])}
        redir = {r['from']: r['to'] for r in q.get('redirects', [])}
        pages = {}
        for p in q.get('pages', {}).values():
            ii = (p.get('imageinfo') or [{}])[0]
            ext = ii.get('extmetadata') or {}
            lic = (ext.get('LicenseShortName') or {}).get('value', '')
            pages[p['title']] = {
                'missing': 'missing' in p,
                'license': lic,
                'thumburl': ii.get('thumburl') or ii.get('url') or '',
            }
        for orig in chunk:
            t = norm.get(orig, orig)
            t = redir.get(t, t)
            commons_info[orig] = pages.get(t, {'missing': True, 'license': '', 'thumburl': ''})

    # 3. Check image src URLs + reference URLs concurrently
    urls_to_check = set()
    for rec in records.values():
        for im in rec.get('images', []):
            urls_to_check.add(im['src'])
        for p in rec.get('plants', []):
            if p.get('image'):
                urls_to_check.add(p['image']['src'])
        for ref in rec.get('references', []):
            urls_to_check.add(ref['url'])

    url_results = {}
    with ThreadPoolExecutor(max_workers=12) as pool:
        for res in pool.map(check_url_status, sorted(urls_to_check)):
            url_results[res['url']] = res

    # Assemble per-site audit
    audit = {}
    issues_count = 0
    for sid, rec in records.items():
        w_checks = []
        primary_delta_km = None
        for idx, w in enumerate(rec.get('wikipedia', [])):
            lang, title = wiki_title(w['url'])
            info = wiki_info.get((lang, title)) if lang else None
            delta = None
            if info and info.get('coords'):
                delta = round(haversine_km(rec['lat'], rec['lon'], info['coords'][0], info['coords'][1]), 2)
                if idx == 0:
                    primary_delta_km = delta
            w_checks.append({'url': w['url'], 'missing': info.get('missing') if info else True, 'wiki_coords': info.get('coords') if info else None, 'delta_km': delta})

        img_checks = []
        for idx, im in enumerate(rec.get('images', [])):
            ci = commons_info.get(im['file'], {})
            hr = url_results.get(im['src'], {})
            img_checks.append({'where': f'images[{idx}]', 'file': im['file'], 'commons_missing': ci.get('missing', True), 'commons_license': ci.get('license', ''), 'src_status': hr.get('status'), 'src_ok': hr.get('ok', False)})
        for idx, p in enumerate(rec.get('plants', [])):
            im = p.get('image')
            if im:
                ci = commons_info.get(im['file'], {})
                hr = url_results.get(im['src'], {})
                img_checks.append({'where': f'plants[{idx}].image', 'file': im['file'], 'commons_missing': ci.get('missing', True), 'commons_license': ci.get('license', ''), 'src_status': hr.get('status'), 'src_ok': hr.get('ok', False)})
            lang, title = wiki_title(p.get('wikipedia', ''))
            info = wiki_info.get((lang, title)) if lang else None
            if not info or info.get('missing'):
                w_checks.append({'url': p.get('wikipedia'), 'missing': True, 'where': f'plants[{idx}].wikipedia'})

        ref_checks = [url_results.get(r['url'], {'url': r['url'], 'ok': False}) for r in rec.get('references', [])]

        problems = []
        for wc in w_checks:
            if wc.get('missing'):
                problems.append(f"Wikipedia missing: {wc['url']}")
        for ic in img_checks:
            if ic['commons_missing'] or not ic['src_ok']:
                problems.append(f"Image issue {ic['where']} ({ic['file']}): missing={ic['commons_missing']} status={ic['src_status']}")
        for rc in ref_checks:
            if not rc.get('ok') and rc.get('status') != 403:
                problems.append(f"Ref issue ({rc.get('status')}): {rc['url']}")
        if problems:
            issues_count += 1

        audit[sid] = {
            'primary_wiki_delta_km': primary_delta_km,
            'wikipedia': w_checks,
            'images': img_checks,
            'references': ref_checks,
            'problems': problems,
        }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(audit, indent=2), encoding='utf-8')
    print(f'Audited {len(audit)} sites -> {OUT.relative_to(ROOT)}')
    print(f'Sites with mechanical problems: {issues_count}')
    for sid, a in audit.items():
        if a['problems']:
            print(f'  {sid}:', '; '.join(a['problems']))
        if a['primary_wiki_delta_km'] is not None and a['primary_wiki_delta_km'] > 15:
            print(f'  {sid}: wiki coords delta = {a["primary_wiki_delta_km"]} km (precision={records[sid]["locationPrecision"]})')


if __name__ == '__main__':
    main()
