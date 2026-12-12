#!/usr/bin/env python3
"""Build js/world-countries.js: one SVG path per country for the map (js/map.js).

    python3 tools/build_world.py [countries-50m.json]

Input: world-atlas's countries-50m.json (TopoJSON of Natural Earth 1:50m admin-0 countries, public domain;
https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json, ~750 KB). Defaults to .cache/countries-50m.json
and downloads it there once if missing.

Projection (shared with js/map.js): equirectangular, WIDTH map units for 360 degrees of longitude, latitude TOP at
y = 0, Antarctica dropped. Paths use relative commands on an integer grid (U units per degree) to keep the file small.
Adapted from groove-explorer's py/build_world_outline.py (same antimeridian handling).

Output:
    PX.WORLD = { width, height, top, bottom, unit, countries: [{ id, name, d, bbox: [minLon, minLat, maxLon, maxLat] }] }
`id` is the ISO 3166-1 numeric code as a zero-padded string (world-atlas ids; null for a few disputed areas such as
Kosovo or N. Cyprus). `bbox` is the bounding box of the country's main landmass cluster (the largest polygon plus any
sizeable polygon close to it), so France means metropolitan France rather than France + French Guiana. Longitudes in a
bbox may run past 180 for countries that straddle the antimeridian (Russia, Fiji).
"""
import json, math, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'js' / 'world-countries.js'
CACHE = ROOT / '.cache' / 'countries-50m.json'
URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json'
U = 60                   # map units per degree; integer grid = 1/60 degree (~1.8 km), finer than 1:50m data
WIDTH = 360 * U
TOP, BOTTOM = 84, -60    # latitude window (drops Antarctica)
NEAR_DEG = 3.0           # polygons this close to the main landmass join its bbox
MIN_AREA_FRAC = 0.002    # ...if at least this fraction of the largest polygon's area


def proj(lon, lat):
    return round((lon + 180) * U), round((TOP - max(BOTTOM, min(TOP, lat))) * U)


def ring_area(pts):
    a = 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        a += x0 * y1 - x1 * y0
    return abs(a) / 2


def unwrap(pts):
    """Rings that cross 180 degrees jump from +180 to -180; make them continuous (lon may leave [-180, 180])."""
    out, prev = [], None
    for lon, lat in pts:
        if prev is not None:
            while lon - prev > 180: lon -= 360
            while prev - lon > 180: lon += 360
        out.append((lon, lat)); prev = lon
    mean = sum(lon for lon, _ in out) / len(out)
    shift = -360 * round(mean / 360)
    return [(lon + shift, lat) for lon, lat in out]


def path_for(rings):
    """Relative-command SVG path for a list of rings (each a list of (lon, lat)); overhangs past an edge are drawn
    again on the other side (the map clips to its frame), like the reference build."""
    parts = []
    for pts in rings:
        lons = [lon for lon, _ in pts]
        copies = [0] + ([360] if min(lons) < -180 else []) + ([-360] if max(lons) > 180 else [])
        for extra in copies:
            xy = []
            for lon, lat in pts:
                p = proj(lon + extra, lat)
                if not xy or p != xy[-1]:
                    xy.append(p)
            if len(xy) > 1 and xy[0] == xy[-1]:
                xy.pop()
            if len(xy) < 3:
                continue
            seg = [f'M{xy[0][0]} {xy[0][1]}l']
            nums = []
            for (x0, y0), (x1, y1) in zip(xy, xy[1:]):
                nums += [x1 - x0, y1 - y0]
            # Space only where the next number is not negative (the minus sign separates on its own).
            s = ''
            for i, n in enumerate(nums):
                s += (str(n) if (i == 0 or n < 0) else ' ' + str(n))
            parts.append(seg[0] + s + 'z')
    return ''.join(parts)


def main(src):
    topo = json.loads(Path(src).read_text())
    sx, sy = topo['transform']['scale']
    tx, ty = topo['transform']['translate']
    arcs = []
    for arc in topo['arcs']:                      # quantised, delta-encoded
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx; y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)

    def ring(idx):
        pts = []
        for i in idx:
            a = arcs[i] if i >= 0 else arcs[~i][::-1]
            pts.extend(a if not pts else a[1:])
        return pts

    countries = []
    for g in topo['objects']['countries']['geometries']:
        if g['type'] == 'Polygon':
            polys = [g['arcs']]
        elif g['type'] == 'MultiPolygon':
            polys = g['arcs']
        else:
            continue
        name = (g.get('properties') or {}).get('name', '')
        cid = g.get('id')
        if cid == '010' or name == 'Antarctica':
            continue
        rings_out, poly_info = [], []
        for poly in polys:
            outer = None
            for k, r in enumerate(poly):
                pts = ring(r)
                if max(lat for _, lat in pts) < BOTTOM:
                    continue
                pts = unwrap(pts)
                rings_out.append(pts)
                if k == 0:
                    outer = pts
            if outer:
                lons = [p[0] for p in outer]; lats = [p[1] for p in outer]
                coslat = math.cos(math.radians(sum(lats) / len(lats)))
                poly_info.append({'bbox': [min(lons), min(lats), max(lons), max(lats)],
                                  'area': ring_area([(lo * coslat, la) for lo, la in outer])})
        if not rings_out:
            continue
        # Main-landmass bbox: grow from the largest polygon by sizeable polygons within NEAR_DEG.
        poly_info.sort(key=lambda p: -p['area'])
        bb = list(poly_info[0]['bbox'])
        big = poly_info[0]['area']
        changed = True
        used = {0}
        while changed:
            changed = False
            for i, p in enumerate(poly_info):
                if i in used or p['area'] < big * MIN_AREA_FRAC:
                    continue
                b = p['bbox']
                gap_x = max(0, b[0] - bb[2], bb[0] - b[2])
                gap_y = max(0, b[1] - bb[3], bb[1] - b[3])
                if max(gap_x, gap_y) <= NEAR_DEG:
                    bb = [min(bb[0], b[0]), min(bb[1], b[1]), max(bb[2], b[2]), max(bb[3], b[3])]
                    used.add(i); changed = True
        countries.append({'id': cid, 'name': name, 'd': path_for(rings_out),
                          'bbox': [round(v, 3) for v in bb]})
    countries.sort(key=lambda c: c['name'])
    world = {'width': WIDTH, 'height': (TOP - BOTTOM) * U, 'top': TOP, 'bottom': BOTTOM, 'unit': U,
             'countries': countries}
    body = json.dumps(world, ensure_ascii=False, separators=(',', ':'))
    body = body.replace('},{"id"', '},\n{"id"')  # one country per line: readable diffs
    OUT.write_text('// Generated by tools/build_world.py from Natural Earth 1:50m admin-0 countries (public domain, via\n'
                   '// world-atlas 2.0.2). Equirectangular, ' + f'{WIDTH} x {(TOP - BOTTOM) * U} map units ({U}/degree), '
                   f'{TOP}N at the top. Do not edit.\n'
                   'window.PX = window.PX || {};\n'
                   f'PX.WORLD = {body};\n', encoding='utf-8')
    print('wrote', OUT, OUT.stat().st_size, 'bytes,', len(countries), 'countries')


if __name__ == '__main__':
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else CACHE
    if not src.exists():
        src.parent.mkdir(parents=True, exist_ok=True)
        print('downloading', URL)
        req = urllib.request.Request(URL, headers={'User-Agent': 'PsychedelicExplorer/1.0'})
        src.write_bytes(urllib.request.urlopen(req).read())
    main(src)
