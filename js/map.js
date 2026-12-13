// World map: equirectangular SVG (PX.WORLD from tools/build_world.py), drag to pan, wheel / pinch to zoom, one marker
// per site, and flyTo(site): one smooth van Wijk & Nuij arc (js/zoom.js) from the current view to the site's regional
// view, pulling out only as far as the hop needs (never past the world fit), with the destination country highlighted. Pan/zoom gestures and marker fanning follow groove-explorer's js/nodemap.js.
window.PX = window.PX || {};

PX.map = (function () {
  const WORLD = PX.WORLD || { width: 21600, height: 8640, top: 84, unit: 60, countries: [] };
  const U = WORLD.unit || WORLD.width / 360;
  const PAD = 24, DOT_R = 6.5, HIT_R = 18, TAP_MOVE = 8, CLUSTER_PX = 11;
  const CLOSE_DEG = 0.09; // deepest zoom: the shorter viewport side spans ~0.09° (~10 km)
  const SPAN = { exact: 9, approximate: 11.5 }; // degrees across the shorter side when arriving at a site (regional/coastline scale)
  const LABEL_ZOOM = 4; // labels show from this many times the world-fit zoom

  let hooks = {}, host = null, svg = null, gWorld = null, gMarkers = null;
  const countryEl = new Map(), countryById = new Map();
  let markers = [], visible = null, currentId = null, highlighted = null;
  let view = { x: 0, y: 0, k: 1 }, fitK = 1, w = 0, h = 0, fitted = false;
  let flight = null; // { raf, resolve }
  let gesturing = false, renderQueued = false;

  const project = (lon, lat) => [(lon + 180) * U, (WORLD.top - lat) * U];
  const clampK = (k) => Math.min(maxK(), Math.max(fitK * 0.8, k));
  function maxK() { return Math.min(w, h) / (CLOSE_DEG * U); }

  // ── Build ──
  function build() {
    host = document.getElementById('map');
    svg = PX.svgEl('svg', { class: 'map-svg', role: 'application', 'aria-label': 'World map. Drag to pan, scroll or pinch to zoom.' });
    const defs = PX.svgEl('defs');
    const clip = PX.svgEl('clipPath', { id: 'map-clip' });
    clip.appendChild(PX.svgEl('rect', { x: 0, y: 0, width: WORLD.width, height: WORLD.height }));
    defs.appendChild(clip); svg.appendChild(defs);
    gWorld = PX.svgEl('g', { class: 'map-world' });
    const inner = PX.svgEl('g', { 'clip-path': 'url(#map-clip)' });
    inner.appendChild(PX.svgEl('rect', { class: 'map-ocean', x: 0, y: 0, width: WORLD.width, height: WORLD.height }));
    const gc = PX.svgEl('g', { class: 'map-countries' });
    WORLD.countries.forEach((c) => {
      const p = PX.svgEl('path', { d: c.d, class: 'country' });
      if (c.id) { p.dataset.id = c.id; countryEl.set(c.id, p); countryById.set(c.id, c); }
      gc.appendChild(p);
    });
    inner.appendChild(gc);
    gWorld.appendChild(inner);
    gMarkers = PX.svgEl('g', { class: 'map-markers' });
    svg.appendChild(gWorld); svg.appendChild(gMarkers);
    host.insertBefore(svg, host.firstChild);
    bindGestures();
    if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(() => { if (!gesturing) resize(); })).observe(host);
    resize();
  }

  /** Replace the markers with one per site (sites already chronological). */
  function setSites(sites) {
    gMarkers.replaceChildren();
    markers = sites.map((s) => {
      const g = PX.svgEl('g', { class: 'marker' + (s.disputed ? ' marker-disputed' : ''), tabindex: '0', role: 'button', 'data-id': s.id,
        'aria-label': `${s.name}, ${s.dateLabel}${s.disputed ? ', disputed' : ''}` });
      const title = PX.svgEl('title'); title.textContent = `${s.name} · ${s.dateLabel}${s.disputed ? ' · Disputed' : ''}`;
      g.appendChild(title);
      g.appendChild(PX.svgEl('circle', { class: 'marker-halo', r: DOT_R + 7 }));
      if (s.disputed) g.appendChild(PX.svgEl('circle', { class: 'marker-ring', r: DOT_R + 3.5 }));
      g.appendChild(PX.svgEl('circle', { class: 'marker-dot', r: DOT_R, fill: PX.catColour(s.category) }));
      const label = PX.svgEl('text', { class: 'marker-label', 'text-anchor': 'middle', y: -(DOT_R + 8) });
      label.textContent = s.name.length > 34 ? s.name.slice(0, 32) + '…' : s.name;
      g.appendChild(label);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); hooks.onSelect && hooks.onSelect(s); } });
      gMarkers.appendChild(g);
      const [wx, wy] = project(s.lon, s.lat);
      return { site: s, g, label, wx, wy, sx: 0, sy: 0, dir: null };
    });
    render();
  }

  // ── View maths ──
  function worldFit() {
    const k = Math.min((w - 2 * PAD) / WORLD.width, (h - 2 * PAD) / WORLD.height);
    return { k, x: (w - WORLD.width * k) / 2, y: (h - WORLD.height * k) / 2 };
  }
  /** View that shows a lon/lat box (degrees) with padding; k clamped to the zoom limits. */
  function boxView(minLon, minLat, maxLon, maxLat, pad = PAD * 2) {
    const [x0, y0] = project(minLon, maxLat), [x1, y1] = project(maxLon, minLat);
    const bw = Math.max(1e-6, x1 - x0), bh = Math.max(1e-6, y1 - y0);
    const k = clampK(Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh));
    return { k, x: w / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k };
  }
  // Zoom-space views [cx, cy, size]: size = the viewport's SHORTER side in map units, so both ends of a hop fit on screen.
  const toZ = (v) => { const s = Math.min(w, h) / v.k; return [(w / 2 - v.x) / v.k, (h / 2 - v.y) / v.k, s]; };
  const fromZ = ([cx, cy, s]) => { const k = Math.min(w, h) / s; return { k, x: w / 2 - cx * k, y: h / 2 - cy * k }; };
  /** fromZ, but never zoomed out past the world fit (long hops pull out to the whole world at most). */
  const fromZClamped = (z) => { const k = Math.max(fitK, Math.min(w, h) / z[2]); return { k, x: w / 2 - z[0] * k, y: h / 2 - z[1] * k }; };
  const RHO = 1.55; // van Wijk curvature: lower = less pull-out on the way

  function resize() {
    if (!host) return;
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const c = w ? [(w / 2 - view.x) / view.k, (h / 2 - view.y) / view.k] : null; // keep the centre steady
    w = r.width; h = r.height;
    svg.setAttribute('width', w); svg.setAttribute('height', h);
    fitK = worldFit().k;
    if (!fitted) { view = worldFit(); fitted = true; }
    else if (c) { view.x = w / 2 - c[0] * view.k; view.y = h / 2 - c[1] * view.k; }
    render();
  }

  // ── Render ──
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; render(); });
  }

  // Markers that would touch on screen fan into a small ring (as in groove-explorer), measured in pixels, so they stay
  // apart at every zoom and split into their true places as you zoom in.
  function placeOnScreen(list) {
    const P = list.map((m) => [view.x + m.wx * view.k, view.y + m.wy * view.k]), taken = new Set();
    P.forEach((p, i) => {
      if (taken.has(i)) return;
      const g = [i]; taken.add(i);
      P.forEach((q, j) => { if (!taken.has(j) && Math.abs(p[0] - q[0]) < CLUSTER_PX && Math.hypot(p[0] - q[0], p[1] - q[1]) < CLUSTER_PX) { g.push(j); taken.add(j); } });
      if (g.length === 1) { Object.assign(list[i], { sx: p[0], sy: p[1], dir: null }); return; }
      const cx = g.reduce((a, j) => a + P[j][0], 0) / g.length, cy = g.reduce((a, j) => a + P[j][1], 0) / g.length;
      const gap = 2 * DOT_R + 6;
      const r = Math.max(10, g.length === 2 ? gap / 2 : gap / (2 * Math.sin(Math.PI / g.length)));
      const dir = (j) => (Math.hypot(P[j][0] - cx, P[j][1] - cy) < 0.5 ? -Math.PI / 2 + j * 1e-3 : Math.atan2(P[j][1] - cy, P[j][0] - cx));
      const order = g.slice().sort((a, b) => dir(a) - dir(b)), a0 = dir(order[0]);
      order.forEach((j, n) => { const a = a0 + (2 * Math.PI * n) / g.length; Object.assign(list[j], { sx: cx + r * Math.cos(a), sy: cy + r * Math.sin(a), dir: a }); });
    });
  }

  function render() {
    if (!svg || !w) return;
    gWorld.setAttribute('transform', `matrix(${view.k} 0 0 ${view.k} ${view.x.toFixed(2)} ${view.y.toFixed(2)})`);
    const shown = markers.filter((m) => !visible || visible.has(m.site.id));
    markers.forEach((m) => { const on = !visible || visible.has(m.site.id); if (m._shown !== on) { m._shown = on; m.g.style.display = on ? '' : 'none'; } });
    placeOnScreen(shown);
    const zoomed = view.k / fitK >= LABEL_ZOOM;
    shown.forEach((m) => {
      m.g.setAttribute('transform', `translate(${m.sx.toFixed(1)},${m.sy.toFixed(1)})`);
      const cur = m.site.id === currentId;
      const on = zoomed || cur;
      if (m._label !== on) { m._label = on; m.label.classList.toggle('marker-label-on', on); }
      // In a ring, labels point outward, away from the other members.
      const a = m.dir, c = a == null ? 0 : Math.cos(a), s = a == null ? -1 : Math.sin(a);
      m.label.setAttribute('x', (c * (DOT_R + 8)).toFixed(1));
      m.label.setAttribute('y', (s * (DOT_R + 8) + (s > 0.3 ? 10 : s < -0.3 ? 0 : 4)).toFixed(1));
      m.label.setAttribute('text-anchor', c > 0.35 ? 'start' : c < -0.35 ? 'end' : 'middle');
    });
  }

  function markerAt(px, py) {
    let best = null, bd = Infinity;
    markers.forEach((m) => {
      if (visible && !visible.has(m.site.id)) return;
      const d = Math.hypot(m.sx - px, m.sy - py);
      if (d <= HIT_R && d < bd) { bd = d; best = m; }
    });
    return best;
  }

  function zoomAt(px, py, factor) {
    const k = clampK(view.k * factor);
    view.x = px - ((px - view.x) / view.k) * k;
    view.y = py - ((py - view.y) / view.k) * k;
    view.k = k;
    queueRender();
  }

  // ── Gestures: one pointer pans, two pinch-zoom, wheel zooms, a still tap on a marker selects it ──
  function userInteracted() {
    if (flight) cancelFlight();
    hooks.onUserInteract && hooks.onUserInteract();
  }

  function bindGestures() {
    const pts = new Map();
    let tap = null, last = null, moved = false;
    const local = (e) => { const r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const pair = () => { const [a, b] = [...pts.values()]; return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };

    svg.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button > 0) return;
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* capture only keeps a drag going off the map */ }
      gesturing = true; moved = false;
      const p = local(e); pts.set(e.pointerId, p);
      const m = pts.size === 1 && markerAt(p.x, p.y);
      tap = m ? { site: m.site, x: p.x, y: p.y } : null;
      last = pts.size === 2 ? pair() : p;
      if (pts.size === 2) { tap = null; userInteracted(); }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = local(e); pts.set(e.pointerId, p);
      if (pts.size === 1) {
        if (!moved && Math.hypot(p.x - (tap ? tap.x : last.x), p.y - (tap ? tap.y : last.y)) > TAP_MOVE) { moved = true; tap = null; userInteracted(); }
        if (moved) { view.x += p.x - last.x; view.y += p.y - last.y; queueRender(); }
        last = moved ? p : last;
      } else if (pts.size === 2) {
        const q = pair();
        if (last && last.d) { view.x += q.cx - last.cx; view.y += q.cy - last.cy; zoomAt(q.cx, q.cy, q.d / last.d); }
        last = q;
      }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (tap && pts.size === 0 && e.type === 'pointerup') hooks.onSelect && hooks.onSelect(tap.site);
      tap = null;
      last = pts.size === 1 ? [...pts.values()][0] : null;
      if (pts.size === 0) { gesturing = false; resize(); }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      userInteracted();
      const p = local(e);
      zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    }, { passive: false });
  }

  // ── Flights ──
  function cancelFlight() {
    if (!flight) return;
    cancelAnimationFrame(flight.raf);
    const r = flight.resolve; flight = null;
    host && host.classList.remove('map-flying');
    r(false);
  }

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  /** Animate one leg from the current view to `target` (a view, or a function returning one) over `ms`. */
  function leg(target, ms, f) {
    return new Promise((resolve) => {
      const t0 = performance.now();
      flight.legResolve = resolve;
      const frame = (now) => {
        if (!flight) return resolve(false);
        const t = Math.min(1, (now - t0) / ms);
        view = (f.clamp ? fromZClamped : fromZ)(f(ease(t)));
        render();
        if (t < 1) flight.raf = requestAnimationFrame(frame);
        else resolve(true);
      };
      flight.raf = requestAnimationFrame(frame);
    });
  }

  /** Arrival view: regional coastline/border scale (~9° exact, ~11.5° approximate across the shorter side). */
  function siteView(site) {
    const span = SPAN[site.locationPrecision] || SPAN.approximate;
    const [px, py] = project(site.lon, site.lat);
    const k = clampK(Math.min(w, h) / (span * U));
    return { k, x: w / 2 - px * k, y: h / 2 - py * k };
  }

  /**
   * Fly to a site along a single van Wijk & Nuij arc from wherever the view is now: it pulls out just far enough for
   * the previous and next places to share the screen (clamped at the world fit), then settles on the site's regional
   * view. The destination country is highlighted as the flight starts.
   * opts.duration = ms at 1× (default: natural van Wijk duration, clamped 0.7-3.2 s); opts.speed divides it.
   * Resolves true when it lands, false if cancelled (user drag/zoom, another flyTo, cancelFlight()).
   */
  function flyTo(site, opts = {}) {
    cancelFlight();
    if (!svg || !w) resize();
    const speed = opts.speed || 1;
    return new Promise((resolve) => {
      flight = { raf: 0, resolve };
      const done = (ok) => { if (flight && flight.resolve === resolve) { flight = null; host.classList.remove('map-flying'); delete host.dataset.stage; resolve(ok); } };
      highlight(site.countryCode);
      const target = siteView(site);
      if (PX.reducedMotion() || opts.instant) { view = target; render(); return done(true); }
      const f = PX.interpolateZoom(toZ(view), toZ(target), RHO);
      if (f.S < 0.02) { view = target; render(); return done(true); }
      f.clamp = true;
      const natural = Math.min(3200, Math.max(700, f.duration * 0.9));
      const ms = (opts.duration || natural) / speed;
      host.classList.add('map-flying');
      host.dataset.stage = 'site';
      if (hooks.onStage) hooks.onStage('site', site);
      leg(target, ms, f).then((ok) => done(ok));
    });
  }

  function highlight(code) {
    if (highlighted && countryEl.get(highlighted)) countryEl.get(highlighted).classList.remove('country-on');
    highlighted = code || null;
    if (highlighted && countryEl.get(highlighted)) {
      const p = countryEl.get(highlighted);
      p.classList.add('country-on');
      p.parentNode.appendChild(p); // draw on top so its border shows all round
    }
  }

  function setCurrent(id) {
    currentId = id;
    markers.forEach((m) => {
      const on = m.site.id === id;
      m.g.classList.toggle('marker-current', on);
      if (on) m.g.parentNode.appendChild(m.g);
    });
    render();
  }

  /** Animated zoom/fit for the map buttons (simple van Wijk glide). */
  function glideTo(target, ms = 600) {
    cancelFlight();
    return new Promise((resolve) => {
      flight = { raf: 0, resolve };
      const f = PX.interpolateZoom(toZ(view), toZ(target));
      leg(target, PX.reducedMotion() ? 1 : ms, f).then((ok) => { if (flight && flight.resolve === resolve) { flight = null; resolve(ok); } });
    });
  }

  return {
    init(h) { hooks = h || {}; build(); },
    setSites,
    setVisible(ids) { visible = ids; render(); },
    setCurrent,
    flyTo,
    cancelFlight,
    highlight,
    isFlying: () => !!flight,
    zoomBy(f) { const t = { ...view }; const k = clampK(view.k * f); t.x = w / 2 - ((w / 2 - view.x) / view.k) * k; t.y = h / 2 - ((h / 2 - view.y) / view.k) * k; t.k = k; hooks.onUserInteract && hooks.onUserInteract(); return glideTo(t, 350); },
    fitWorld() { hooks.onUserInteract && hooks.onUserInteract(); return glideTo(worldFit(), 700); },
    resize,
    /** For tests: current view, zoom relative to the world fit, highlighted country, flight stage. */
    state: () => ({ view: { ...view }, zoom: view.k / fitK, fitK, maxZoom: maxK() / fitK, highlighted, flying: !!flight, stage: host && host.dataset.stage, w, h }),
    project,
  };
})();
