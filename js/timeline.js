// Chronological timeline panel with non-linear (log years BP) axis, filters, and Play/Pause flight tour.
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

  let hooks = {}, allSites = [], tourSites = [];
  let currentId = null, playing = false, speed = 1, playRunId = 0, dwellTimer = 0;

  let elPlay = null, elPlayIcon = null, elPrev = null, elNext = null;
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
      g.appendChild(PX.svgEl('circle', { class: 'tl-node-halo', r: 8.5 }));
      if (s.disputed) g.appendChild(PX.svgEl('circle', { class: 'tl-node-ring', r: 6 }));
      g.appendChild(PX.svgEl('circle', { class: 'tl-node-dot', r: 4.2, fill: PX.catColour(s.category) }));

      const choose = () => { pause(); hooks.onSelect && hooks.onSelect(s, { fly: true }); };
      g.addEventListener('click', choose);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
      elSvg.appendChild(g);
      nodeEls.set(s.id, g);
    });

    if (currentId && nodeEls.get(currentId)) {
      elSvg.appendChild(nodeEls.get(currentId));
    }
  }

  function setCurrent(id) {
    currentId = id || null;
    nodeEls.forEach((g, gid) => {
      const on = gid === currentId;
      g.classList.toggle('tl-node-active', on);
      if (on && g.parentNode) g.parentNode.appendChild(g);
    });
  }

  function sleep(ms, runId) {
    return new Promise((resolve) => {
      dwellTimer = setTimeout(() => resolve(runId === playRunId && playing), ms);
    });
  }

  function syncPlayButton() {
    if (!elPlay || !elPlayIcon) return;
    elPlayIcon.textContent = playing ? 'pause' : 'play_arrow';
    elPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    elPlay.title = playing ? 'Pause (Space)' : 'Play (Space)';
  }

  async function runTour(startIdx, runId) {
    for (let i = startIdx; i < tourSites.length; i++) {
      if (!playing || runId !== playRunId) return;
      const site = tourSites[i];
      setCurrent(site.id);
      hooks.onSelect && hooks.onSelect(site, { fly: false });
      const ok = await (hooks.flyToSite ? hooks.flyToSite(site, speed) : Promise.resolve(true));
      if (!ok || !playing || runId !== playRunId) return;
      const dwellMs = Math.round(5200 / speed);
      const keptGoing = await sleep(dwellMs, runId);
      if (!keptGoing) return;
    }
    if (runId === playRunId) {
      playing = false;
      syncPlayButton();
    }
  }

  function play() {
    if (!tourSites.length) return;
    if (playing) return;
    playing = true;
    const runId = ++playRunId;
    syncPlayButton();
    const curIdx = tourSites.findIndex((s) => s.id === currentId);
    const startIdx = curIdx < 0 || curIdx >= tourSites.length - 1 ? 0 : curIdx + 1;
    runTour(startIdx, runId);
  }

  function pause() {
    if (!playing) return;
    playing = false;
    playRunId++;
    clearTimeout(dwellTimer);
    syncPlayButton();
  }

  function togglePlay() {
    if (playing) pause();
    else play();
  }

  function step(delta) {
    if (!tourSites.length) return;
    pause();
    const curIdx = tourSites.findIndex((s) => s.id === currentId);
    let nextIdx;
    if (curIdx < 0) nextIdx = delta >= 0 ? 0 : tourSites.length - 1;
    else nextIdx = (curIdx + delta + tourSites.length) % tourSites.length;
    const site = tourSites[nextIdx];
    hooks.onSelect && hooks.onSelect(site, { fly: true });
  }

  function setSpeed(val) {
    speed = Number(val) || 1;
    document.querySelectorAll('#tl-speed button').forEach((b) => {
      b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === speed));
    });
  }

  function init(sites, h) {
    allSites = sites.slice();
    computeTour();
    hooks = h || {};

    elPlay = document.getElementById('tl-play');
    elPlayIcon = elPlay.querySelector('.material-symbols-outlined');
    elPrev = document.getElementById('tl-prev');
    elNext = document.getElementById('tl-next');
    elTrack = document.getElementById('tl-track');
    elSvg = document.getElementById('tl-svg');

    elPlay.addEventListener('click', togglePlay);
    elPrev.addEventListener('click', () => step(-1));
    elNext.addEventListener('click', () => step(1));
    document.querySelectorAll('#tl-speed button').forEach((b) => {
      b.addEventListener('click', () => setSpeed(b.dataset.speed));
    });

    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const dlg = document.getElementById('lightbox');
      if (dlg && dlg.open) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    });

    renderTrack();

    if (window.ResizeObserver) {
      new ResizeObserver(() => requestAnimationFrame(renderTrack)).observe(elTrack);
    }
  }

  return {
    init,
    setCurrent,
    setStageNote: () => {},
    play,
    pause,
    step,
    getSpeed: () => speed,
    isPlaying: () => playing,
  };
})();
