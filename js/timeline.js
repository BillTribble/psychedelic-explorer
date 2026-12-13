// Chronological timeline panel with non-linear (log years BP) axis and Prev / Next stepping through the tour order.
window.PX = window.PX || {};

PX.timeline = (function () {
  const REF_YEAR = 2026;
  const MIN_AGE = 20;
  const MAX_AGE = 26000;
  const LOG_MIN = Math.log(MIN_AGE);
  const LOG_MAX = Math.log(MAX_AGE);

  const TICKS = [
    { y: -20000, label: '20k BP' },
    { y: -8000, label: '8000 BCE' },
    { y: -4000, label: '4000 BCE' },
    { y: -1500, label: '1500 BCE' },
    { y: -500, label: '500 BCE' },
    { y: 1, label: '1 CE' },
    { y: 500, label: '500 CE' },
    { y: 1000, label: '1000 CE' },
    { y: 1500, label: '1500 CE' },
    { y: 1800, label: '1800 CE' },
    { y: 1950, label: '1950' },
  ];

  const TASSILI_START = -7050;
  const isDeferredWeak = (s) => s.dateStart < TASSILI_START && s.evidence === 'weak';

  const speed = 0.5;
  let hooks = {}, allSites = [], tourSites = [];
  let currentId = null;

  let elStart = null, elPrev = null, elNext = null;
  let elTrack = null, elSvg = null;
  let nodeEls = new Map();

  function xForYear(year, width, pad = 22) {
    const age = Math.min(MAX_AGE, Math.max(MIN_AGE, REF_YEAR - year));
    const frac = (LOG_MAX - Math.log(age)) / (LOG_MAX - LOG_MIN);
    return pad + frac * Math.max(10, width - 2 * pad);
  }

  function computeTour() {
    tourSites = [...allSites.filter((s) => !isDeferredWeak(s)), ...allSites.filter(isDeferredWeak)];
  }

  function renderTrack() {
    if (!elTrack || !elSvg) return;
    const rect = elTrack.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width || elTrack.clientWidth || 600));
    const h = Math.max(48, Math.round(rect.height || elTrack.clientHeight || 58));
    elSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    elSvg.replaceChildren();
    nodeEls.clear();

    const axisY = h - 20;
    const pad = 24;
    elSvg.appendChild(PX.svgEl('line', { class: 'tl-axis', x1: pad, y1: axisY, x2: w - pad, y2: axisY }));

    let lastLabelX = -999;
    TICKS.forEach((tk) => {
      const x = xForYear(tk.y, w, pad);
      elSvg.appendChild(PX.svgEl('line', { class: 'tl-tick', x1: x.toFixed(1), y1: axisY - 4, x2: x.toFixed(1), y2: axisY + 4 }));
      if (x - lastLabelX >= 56) {
        const txt = PX.svgEl('text', { class: 'tl-tick-label', x: x.toFixed(1), y: h - 4 });
        txt.textContent = tk.label;
        elSvg.appendChild(txt);
        lastLabelX = x;
      }
    });

    // Stagger overlapping dots across 3 horizontal rows above the axis.
    const laneLastX = [-999, -999, -999];
    const laneYs = [axisY - 12, axisY - 22, axisY - 32];
    const minGap = 11;

    allSites.forEach((s) => {
      const x = xForYear(s.dateStart, w, pad);
      let lane = 0;
      for (let i = 0; i < laneLastX.length; i++) {
        if (x - laneLastX[i] >= minGap) { lane = i; break; }
        if (laneLastX[i] < laneLastX[lane]) lane = i;
      }
      laneLastX[lane] = x;
      const y = laneYs[lane];

      const g = PX.svgEl('g', {
        class: 'tl-node' + (s.id === currentId ? ' tl-node-active' : ''),
        transform: `translate(${x.toFixed(1)},${y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'data-id': s.id,
        'aria-label': `${s.dateLabel}: ${s.name}`,
      });
      const title = PX.svgEl('title');
      title.textContent = `${s.dateLabel} · ${s.name} (${s.country})${s.disputed ? ' · Disputed' : ''}`;
      g.appendChild(title);
      g.appendChild(PX.svgEl('circle', { class: 'tl-node-hit', r: 10 }));
      g.appendChild(PX.svgEl('circle', { class: 'tl-node-dot', r: 4.2, fill: PX.catColour(s.category) }));

      const choose = () => { hooks.onSelect && hooks.onSelect(s, { fly: true }); };
      g.addEventListener('click', choose);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
      elSvg.appendChild(g);
      nodeEls.set(s.id, g);
    });

    if (currentId && nodeEls.get(currentId)) {
      elSvg.appendChild(nodeEls.get(currentId));
    }
  }

  // ── Mobile sheet: full-screen timeline, two screens wide, scrolls sideways, site names beside the dots ──
  let elFab = null, elSheet = null, elSheetScroll = null, elSheetSvg = null;
  const shortName = (n) => { const t = n.replace(/\s*\(.*?\)\s*/g, ' ').replace(/['‘’"“”]/g, '').trim(); return t.length > 24 ? t.slice(0, 23).trimEnd() + '…' : t; };

  function renderSheet() {
    const vw = elSheetScroll.clientWidth || window.innerWidth;
    const h = Math.max(320, elSheetScroll.clientHeight || 600);
    const w = Math.round(vw * 2);
    const pad = 28;
    const axisY = h - 30;
    elSheetSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    elSheetSvg.setAttribute('width', w);
    elSheetSvg.setAttribute('height', h);
    elSheetSvg.replaceChildren();

    // Pack each dot + name into the lowest lane where it doesn't collide with the previous label.
    const placed = [], laneEnd = [];
    allSites.forEach((s) => {
      const x = xForYear(s.dateStart, w, pad);
      const label = shortName(s.name);
      const right = x + 12 + label.length * 6.1;
      let lane = laneEnd.findIndex((end) => x - 8 > end);
      if (lane < 0) { lane = laneEnd.length; laneEnd.push(0); }
      laneEnd[lane] = right;
      placed.push({ s, x, lane, label });
    });
    const lanes = laneEnd.length;
    const laneH = Math.max(14, Math.min(30, (axisY - 24) / Math.max(1, lanes)));

    let lastLabelX = -999;
    TICKS.forEach((tk) => {
      const xn = xForYear(tk.y, w, pad), x = xn.toFixed(1);
      elSheetSvg.appendChild(PX.svgEl('line', { class: 'tl-sheet-grid', x1: x, y1: 12, x2: x, y2: axisY }));
      if (xn - lastLabelX < 66) return;
      const txt = PX.svgEl('text', { class: 'tl-tick-label', x, y: h - 10 });
      txt.textContent = tk.label;
      elSheetSvg.appendChild(txt);
      lastLabelX = xn;
    });
    elSheetSvg.appendChild(PX.svgEl('line', { class: 'tl-axis', x1: pad, y1: axisY, x2: w - pad, y2: axisY }));

    placed.forEach(({ s, x, lane, label }) => {
      const y = axisY - 16 - lane * laneH;
      const g = PX.svgEl('g', {
        class: 'tl-node' + (s.id === currentId ? ' tl-node-active' : ''),
        transform: `translate(${x.toFixed(1)},${y.toFixed(1)})`,
        tabindex: '0', role: 'button', 'data-id': s.id,
        'aria-label': `${s.dateLabel}: ${s.name}`,
      });
      g.appendChild(PX.svgEl('rect', { class: 'tl-node-hit', x: -12, y: -12, width: 24 + label.length * 6.1, height: 24 }));
      g.appendChild(PX.svgEl('circle', { class: 'tl-node-dot', r: 6, fill: PX.catColour(s.category) }));
      const t = PX.svgEl('text', { class: 'tl-sheet-label', x: 11, y: 4 });
      t.textContent = label;
      g.appendChild(t);
      const choose = () => { closeSheet(); hooks.onSelect && hooks.onSelect(s, { fly: true }); };
      g.addEventListener('click', choose);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
      elSheetSvg.appendChild(g);
    });
  }

  function openSheet() {
    if (hooks.onUserInteract) hooks.onUserInteract();
    elSheet.hidden = false;
    elFab.setAttribute('aria-expanded', 'true');
    renderSheet();
    const cur = currentId && elSheetSvg.querySelector(`.tl-node[data-id="${CSS.escape(currentId)}"]`);
    const target = cur || elSheetSvg.querySelector(`.tl-node[data-id="${CSS.escape((tourSites[0] || {}).id || '')}"]`);
    if (target) {
      const x = target.transform.baseVal.consolidate().matrix.e;
      elSheetScroll.scrollLeft = Math.max(0, x - elSheetScroll.clientWidth / 2);
    }
    elSheet.querySelector('#tl-sheet-close').focus({ preventScroll: true });
  }

  function closeSheet() {
    if (!elSheet || elSheet.hidden) return;
    elSheet.hidden = true;
    elFab.setAttribute('aria-expanded', 'false');
  }

  /** Before any site is chosen, one big Start button stands in for Prev / Next. */
  function syncTransport() {
    if (!elStart) return;
    const started = !!currentId;
    elStart.hidden = started;
    elPrev.hidden = !started;
    elNext.hidden = !started;
  }

  function setCurrent(id) {
    currentId = id || null;
    syncTransport();
    nodeEls.forEach((g, gid) => {
      const on = gid === currentId;
      g.classList.toggle('tl-node-active', on);
      if (on && g.parentNode) g.parentNode.appendChild(g);
    });
  }

  function step(delta) {
    if (!tourSites.length) return;
    const curIdx = tourSites.findIndex((s) => s.id === currentId);
    let nextIdx;
    if (curIdx < 0) nextIdx = delta >= 0 ? 0 : tourSites.length - 1;
    else nextIdx = (curIdx + delta + tourSites.length) % tourSites.length;
    const site = tourSites[nextIdx];
    hooks.onSelect && hooks.onSelect(site, { fly: true });
  }

  function init(sites, h) {
    allSites = sites.slice();
    computeTour();
    hooks = h || {};

    elStart = document.getElementById('tl-start');
    elPrev = document.getElementById('tl-prev');
    elNext = document.getElementById('tl-next');
    elTrack = document.getElementById('tl-track');
    elSvg = document.getElementById('tl-svg');

    elStart.addEventListener('click', () => { step(1); elNext.focus(); });
    elPrev.addEventListener('click', () => step(-1));
    elNext.addEventListener('click', () => step(1));

    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const dlg = document.getElementById('lightbox');
      if (dlg && dlg.open) return;
      if (elSheet && !elSheet.hidden) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    });

    elFab = document.getElementById('tl-fab');
    elSheet = document.getElementById('tl-sheet');
    elSheetScroll = document.getElementById('tl-sheet-scroll');
    elSheetSvg = document.getElementById('tl-sheet-svg');
    elFab.addEventListener('click', openSheet);
    document.getElementById('tl-sheet-close').addEventListener('click', () => { closeSheet(); elFab.focus(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !elSheet.hidden) closeSheet(); });
    window.addEventListener('resize', () => { if (!elSheet.hidden) renderSheet(); });

    renderTrack();

    if (window.ResizeObserver) {
      new ResizeObserver(() => requestAnimationFrame(renderTrack)).observe(elTrack);
    }
  }

  return {
    init,
    setCurrent,
    setStageNote: () => {},
    step,
    /** The guided tour order: Tassili first, chronological to the present, pre-Tassili weak-evidence sites last. */
    tourSites: () => tourSites.slice(),
    getSpeed: () => speed,
  };
})();
