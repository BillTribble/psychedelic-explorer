#!/usr/bin/env python3
"""Validate site records against data/SCHEMA.md.

    python3 tools/check_data.py                 # data/sites/*.json (or data/sample/*.json if there are none)
    python3 tools/check_data.py data/sample     # a folder
    python3 tools/check_data.py data/sites/tel-arad.json ...   # specific files
    python3 tools/check_data.py --quiet         # only files with problems

Prints one report line per file (OK / WARN / ERROR, then the problems) and a summary. Exit code 1 if any file has an
error. Warnings (e.g. a site with no images, unknown extra keys) never fail the run.
Importable: `validate(record, filename_stem, world_ids) -> (errors, warnings)` is reused by tools/build_data.py.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORLD_JS = ROOT / 'js' / 'world-countries.js'

CATEGORIES = {'rock-art', 'burial', 'residue', 'artifact', 'textual', 'ethnographic'}
EVIDENCE = {'strong', 'moderate', 'weak'}
PRECISION = {'exact', 'approximate'}
KEYS = ['id', 'name', 'altNames', 'country', 'countryCode', 'region', 'lat', 'lon', 'locationPrecision', 'dateStart',
        'dateEnd', 'dateLabel', 'category', 'evidence', 'disputed', 'disputeNote', 'summary', 'details', 'findings',
        'plants', 'images', 'wikipedia', 'references']
IMAGE_KEYS = ['file', 'page', 'src', 'caption', 'credit', 'license']
PLANT_KEYS = ['common', 'scientific', 'compounds', 'wikipedia', 'image']
OPTIONAL_KEYS = ['otherRoutes']
ROUTE_KEYS = ['name', 'note', 'basis']
ROUTE_BASIS = {'documented', 'hypothesis'}
ID_RE = re.compile(r'^[a-z0-9]+(?:-[a-z0-9]+)*$')


def world_ids():
    """ISO numeric ids present in js/world-countries.js (empty set if it is missing)."""
    if not WORLD_JS.exists():
        return set()
    return set(re.findall(r'"id":"(\d{3})"', WORLD_JS.read_text(encoding='utf-8')))


def is_https(u):
    return isinstance(u, str) and re.match(r'^https://[^\s/]+\.[^\s/]+\S*$', u) is not None


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def str_list(v):
    return isinstance(v, list) and all(isinstance(x, str) for x in v)


def check_image(img, where, errs, warns):
    if not isinstance(img, dict):
        errs.append(f'{where}: must be an Image object'); return
    for k in IMAGE_KEYS:
        if k not in img:
            errs.append(f'{where}.{k}: missing')
        elif not isinstance(img[k], str):
            errs.append(f'{where}.{k}: must be a string')
    for k in set(img) - set(IMAGE_KEYS):
        warns.append(f'{where}.{k}: unknown key')
    if isinstance(img.get('file'), str) and not img['file'].startswith('File:'):
        errs.append(f'{where}.file: must be a Commons title starting "File:"')
    for k in ('page', 'src'):
        if isinstance(img.get(k), str) and not is_https(img[k]):
            errs.append(f'{where}.{k}: must be an https URL')
    if is_https(img.get('page')) and 'commons.wikimedia.org' not in img['page']:
        warns.append(f'{where}.page: not a commons.wikimedia.org page')
    if is_https(img.get('src')) and not re.search(r'(upload|thumb)\.wikimedia\.org', img['src']):
        errs.append(f'{where}.src: only Wikimedia Commons images may be used')
    for k in ('credit', 'license'):
        if isinstance(img.get(k), str) and not img[k].strip():
            warns.append(f'{where}.{k}: empty')


def check_links(v, where, errs, warns, min_len=0):
    if not isinstance(v, list):
        errs.append(f'{where}: must be a list'); return
    if len(v) < min_len:
        errs.append(f'{where}: needs at least {min_len} entr{"y" if min_len == 1 else "ies"}')
    for i, l in enumerate(v):
        w = f'{where}[{i}]'
        if not isinstance(l, dict):
            errs.append(f'{w}: must be {{title, url}}'); continue
        if not isinstance(l.get('title'), str) or not l['title'].strip():
            errs.append(f'{w}.title: missing or empty')
        if not is_https(l.get('url')):
            errs.append(f'{w}.url: must be an https URL')
        for k in set(l) - {'title', 'url'}:
            warns.append(f'{w}.{k}: unknown key')


def validate(rec, stem, ids):
    """Return (errors, warnings) for one record. `ids` = set of valid country codes (empty = skip that check)."""
    errs, warns = [], []
    if not isinstance(rec, dict):
        return ['top level must be a JSON object'], []
    for k in KEYS:
        if k not in rec:
            errs.append(f'{k}: missing')
    for k in set(rec) - set(KEYS) - set(OPTIONAL_KEYS):
        warns.append(f'{k}: unknown key')
    g = rec.get
    # strings
    for k in ('id', 'name', 'country', 'countryCode', 'region', 'dateLabel', 'summary', 'disputeNote'):
        if k in rec and not isinstance(g(k), str):
            errs.append(f'{k}: must be a string')
    for k in ('id', 'name', 'country', 'dateLabel', 'summary'):
        if isinstance(g(k), str) and not g(k).strip():
            errs.append(f'{k}: empty')
    if isinstance(g('region'), str) and not g('region').strip():
        warns.append('region: empty')
    if isinstance(g('id'), str):
        if g('id') != stem:
            errs.append(f'id: "{g("id")}" does not match filename "{stem}.json"')
        if not ID_RE.match(g('id')):
            errs.append('id: must be kebab-case (a-z, 0-9, -)')
    if 'altNames' in rec and not str_list(g('altNames')):
        errs.append('altNames: must be a list of strings')
    cc = g('countryCode')
    if isinstance(cc, str):
        if not re.fullmatch(r'\d{3}', cc):
            errs.append(f'countryCode: "{cc}" must be a 3-digit zero-padded ISO numeric code')
        elif ids and cc not in ids:
            errs.append(f'countryCode: "{cc}" is not a country in js/world-countries.js')
    # numbers
    for k, lo, hi in (('lat', -90, 90), ('lon', -180, 180)):
        if k in rec:
            if not is_num(g(k)):
                errs.append(f'{k}: must be a number')
            elif not lo <= g(k) <= hi:
                errs.append(f'{k}: {g(k)} out of range [{lo}, {hi}]')
    for k in ('dateStart', 'dateEnd'):
        if k in rec:
            if not is_int(g(k)):
                errs.append(f'{k}: must be an integer year (BCE negative)')
            elif g(k) == 0:
                warns.append(f'{k}: there is no year 0 (use -1 or 1)')
    if is_int(g('dateStart')) and is_int(g('dateEnd')) and g('dateEnd') < g('dateStart'):
        errs.append('dateEnd: earlier than dateStart')
    # enums
    for k, allowed in (('locationPrecision', PRECISION), ('category', CATEGORIES), ('evidence', EVIDENCE)):
        if k in rec and g(k) not in allowed:
            errs.append(f'{k}: "{g(k)}" not one of {sorted(allowed)}')
    if 'disputed' in rec and not isinstance(g('disputed'), bool):
        errs.append('disputed: must be true or false')
    if g('disputed') is True and not (isinstance(g('disputeNote'), str) and g('disputeNote').strip()):
        errs.append('disputeNote: required (non-empty) when disputed is true')
    if g('disputed') is False and isinstance(g('disputeNote'), str) and g('disputeNote').strip():
        warns.append('disputeNote: set but disputed is false (it will not be shown)')
    # lists
    for k in ('details', 'findings'):
        if k in rec and not str_list(g(k)):
            errs.append(f'{k}: must be a list of strings')
    if str_list(g('details')) and not g('details'):
        warns.append('details: empty')
    plants = g('plants')
    if 'plants' in rec:
        if not isinstance(plants, list):
            errs.append('plants: must be a list')
        else:
            for i, p in enumerate(plants):
                w = f'plants[{i}]'
                if not isinstance(p, dict):
                    errs.append(f'{w}: must be an object'); continue
                for k in ('common', 'scientific'):
                    if not isinstance(p.get(k), str) or not p[k].strip():
                        errs.append(f'{w}.{k}: missing or empty')
                if not str_list(p.get('compounds', None)):
                    errs.append(f'{w}.compounds: must be a list of strings')
                if not is_https(p.get('wikipedia')):
                    errs.append(f'{w}.wikipedia: must be an https URL')
                if p.get('image') in (None, {}):
                    warns.append(f'{w}.image: none')
                else:
                    check_image(p['image'], f'{w}.image', errs, warns)
                for k in set(p) - set(PLANT_KEYS):
                    warns.append(f'{w}.{k}: unknown key')
    routes = g('otherRoutes')
    if 'otherRoutes' in rec:
        if not isinstance(routes, list):
            errs.append('otherRoutes: must be a list')
        else:
            for i, r in enumerate(routes):
                w = f'otherRoutes[{i}]'
                if not isinstance(r, dict):
                    errs.append(f'{w}: must be an object'); continue
                for k in ('name', 'note'):
                    if not isinstance(r.get(k), str) or not r[k].strip():
                        errs.append(f'{w}.{k}: missing or empty')
                if r.get('basis') not in ROUTE_BASIS:
                    errs.append(f'{w}.basis: "{r.get("basis")}" not one of {sorted(ROUTE_BASIS)}')
                for k in set(r) - set(ROUTE_KEYS):
                    warns.append(f'{w}.{k}: unknown key')
    images = g('images')
    if 'images' in rec:
        if not isinstance(images, list):
            errs.append('images: must be a list')
        else:
            if not images:
                warns.append('images: none')
            if len(images) > 4:
                warns.append(f'images: {len(images)} (schema suggests 1-4)')
            for i, im in enumerate(images):
                check_image(im, f'images[{i}]', errs, warns)
    if 'wikipedia' in rec:
        check_links(g('wikipedia'), 'wikipedia', errs, warns, 1)
    if 'references' in rec:
        check_links(g('references'), 'references', errs, warns, 0)
        if isinstance(g('references'), list) and not g('references'):
            warns.append('references: none')
    return errs, warns


def default_files():
    sites = sorted((ROOT / 'data' / 'sites').glob('*.json'))
    return sites if sites else sorted((ROOT / 'data' / 'sample').glob('*.json'))


def main(argv):
    quiet = '--quiet' in argv
    args = [a for a in argv if not a.startswith('--')]
    files = []
    for a in args:
        p = Path(a)
        files += sorted(p.glob('*.json')) if p.is_dir() else [p]
    if not args:
        files = default_files()
    if not files:
        print('no site files found'); return 1
    ids = world_ids()
    if not ids:
        print('warning: js/world-countries.js not found; countryCode not checked against the map')
    n_err = n_warn = 0
    seen = {}
    for f in files:
        try:
            rec = json.loads(f.read_text(encoding='utf-8'))
        except Exception as e:  # noqa: BLE001 - report any parse/read failure
            errs, warns = [f'invalid JSON: {e}'], []
        else:
            errs, warns = validate(rec, f.stem, ids)
            rid = rec.get('id') if isinstance(rec, dict) else None
            if rid in seen:
                errs.append(f'id: duplicate of {seen[rid]}')
            seen[rid] = f.name
        status = 'ERROR' if errs else 'WARN ' if warns else 'OK   '
        n_err += bool(errs); n_warn += bool(warns)
        if quiet and not errs and not warns:
            continue
        try:
            rel = f.resolve().relative_to(ROOT)
        except ValueError:
            rel = f
        print(f'{status} {rel}')
        for e in errs:
            print(f'    error: {e}')
        for w in warns:
            print(f'    warn:  {w}')
    print(f'\n{len(files)} file(s): {len(files) - n_err} valid, {n_err} with errors, {n_warn} with warnings')
    return 1 if n_err else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
