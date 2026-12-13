// App entry point: wires map, timeline, detail panel, search, theme toggle, legend, and URL hash.
window.PX = window.PX || {};

(function () {
  const sites = Array.isArray(PX.SITES) ? PX.SITES : [];
  const byId = new Map(sites.map((s) => [s.id, s]));

  function syncThemeBtn() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    btn.querySelector('.material-symbols-outlined').textContent = isDark ? 'light_mode' : 'dark_mode';
    btn.title = isDark ? 'Switch to light theme' : 'Switch to dark theme';
  }

  function initTheme() {
    const btn = document.getElementById('theme-toggle');
    syncThemeBtn();
    if (btn) {
      btn.addEventListener('click', () => {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const next = isDark ? 'light' : 'dark';
        try { localStorage.setItem('px-theme', next); } catch (e) {}
        if (window.PX_applyTheme) window.PX_applyTheme();
        syncThemeBtn();
      });
    }
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeBtn);
  }

  function buildLegend() {
    const leg = document.getElementById('map-legend');
    if (!leg) return;
    leg.replaceChildren();
    PX.CATEGORIES.forEach((c) => {
      const item = PX.el('span', 'legend-item');
      const dot = PX.el('span', 'legend-dot');
      dot.style.background = PX.catColour(c.id);
      item.appendChild(dot);
      item.appendChild(PX.el('span', null, c.label));
      leg.appendChild(item);
    });
  }

  function buildSearch(onPick) {
    const actions = document.querySelector('.app-bar-actions');
    if (!actions) return;
    const wrap = PX.el('div', 'site-search is-collapsed');
    const opener = PX.el('button', 'icon-btn site-search-open');
    opener.type = 'button';
    opener.title = 'Search sites';
    opener.setAttribute('aria-label', 'Search sites, plants, countries');
    opener.appendChild(PX.icon('search'));
    const field = PX.el('div', 'site-search-field');
    field.appendChild(PX.icon('search'));
    const input = document.createElement('input');
    input.type = 'search';
    input.id = 'site-search-input';
    input.name = 'q';
    input.className = 'site-search-input';
    input.placeholder = 'Find site, plant, country…';
    input.setAttribute('aria-label', 'Find site, plant, or country');
    const clear = PX.el('button', 'site-search-clear');
    clear.type = 'button';
    clear.hidden = true;
    clear.setAttribute('aria-label', 'Clear search');
    clear.appendChild(PX.icon('close'));
    field.appendChild(input);
    field.appendChild(clear);

    const results = PX.el('div', 'site-search-results');
    results.hidden = true;
    wrap.appendChild(opener);
    wrap.appendChild(field);
    wrap.appendChild(results);

    // Collapsed to a search icon until tapped; folds back when emptied and left, or after a pick / Esc.
    const expand = () => { wrap.classList.remove('is-collapsed'); input.focus(); };
    const collapse = () => { input.value = ''; render(''); wrap.classList.add('is-collapsed'); };
    opener.addEventListener('click', expand);
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { collapse(); opener.focus(); } });
    wrap.addEventListener('focusout', () => setTimeout(() => {
      if (!wrap.contains(document.activeElement) && !input.value.trim()) collapse();
    }, 0));
    actions.insertBefore(wrap, actions.firstChild);

    function render(q) {
      const term = q.trim().toLowerCase();
      clear.hidden = !term;
      if (!term) { results.hidden = true; results.replaceChildren(); return; }
      const hits = sites.filter((s) => {
        const hay = [
          s.name, s.country, s.region, s.dateLabel,
          ...(s.altNames || []),
          ...(s.plants || []).flatMap((p) => [p.common, p.scientific, ...(p.compounds || [])]),
        ].join(' ').toLowerCase();
        return hay.includes(term);
      }).slice(0, 12);
      results.replaceChildren();
      if (!hits.length) {
        results.appendChild(PX.el('div', 'search-empty', 'No matching sites'));
      } else {
        hits.forEach((s) => {
          const btn = PX.el('button', 'search-item');
          btn.type = 'button';
          const dot = PX.el('span', 'search-dot');
          dot.style.background = PX.catColour(s.category);
          const main = PX.el('div', 'search-main');
          main.appendChild(PX.el('div', 'search-name', s.name));
          main.appendChild(PX.el('div', 'search-meta', `${PX.yearsAgo(s)} · ${s.country}${s.disputed ? ' · Disputed' : ''}`));
          btn.appendChild(dot);
          btn.appendChild(main);
          btn.addEventListener('click', () => {
            collapse();
            onPick(s);
          });
          results.appendChild(btn);
        });
      }
      results.hidden = false;
    }

    input.addEventListener('input', () => render(input.value));
    input.addEventListener('focus', () => { if (input.value.trim()) render(input.value); });
    clear.addEventListener('click', () => { input.value = ''; render(''); input.focus(); });
    document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) results.hidden = true; });
  }

  function updateHash(site) {
    const next = site ? `#site=${encodeURIComponent(site.id)}` : window.location.pathname + window.location.search;
    try { history.replaceState(null, '', next); } catch (e) {}
  }

  function boot() {
    initTheme();
    buildLegend();

    const sub = document.getElementById('app-sub');
    if (sub && sites.length) {
      sub.textContent = `${sites.length} sites · Step through with Prev / Next, from Tassili n'Ajjer, ${PX.yearsAgo({ dateStart: -7050 })}`;
    }

    const mapHost = document.getElementById('map');
    const stagePill = PX.el('div', 'map-stage-pill');
    stagePill.id = 'map-stage-pill';
    mapHost.appendChild(stagePill);

    function selectSite(site, opts = {}) {
      if (!site) return;
      PX.map.setCurrent(site.id);
      PX.timeline.setCurrent(site.id);
      PX.panel.open(site);
      PX.map.resize();
      updateHash(site);
      if (opts.fly !== false) {
        PX.map.flyTo(site, { speed: PX.timeline.getSpeed(), instant: !!opts.instant });
      }
    }

    PX.map.init({
      onSelect(site) {
        selectSite(site, { fly: true });
      },
      onUserInteract() {
        cancelIntro();
      },
      onStage(stage, site) {
        stagePill.textContent = `${site.name} · ${site.country}`;
      },
    });
    PX.map.setSites(sites);

    PX.panel.init({
      onClose() {
        PX.map.resize();
        updateHash(null);
      },
    });

    PX.timeline.init(sites, {
      onSelect(site, opts) {
        selectSite(site, opts);
      },
      flyToSite(site, speed) {
        return PX.map.flyTo(site, { speed });
      },
    });

    buildSearch((site) => {
      selectSite(site, { fly: true });
    });

    document.getElementById('zoom-in').addEventListener('click', () => PX.map.zoomBy(1.8));
    document.getElementById('zoom-out').addEventListener('click', () => PX.map.zoomBy(1 / 1.8));
    document.getElementById('zoom-fit').addEventListener('click', () => { PX.map.highlight(null); PX.map.fitWorld(); });

    // Load site from #site=<id> hash if present; otherwise start on the whole world and, if the visitor does
    // nothing for INTRO_IDLE_MS, fly into the first tour stop (Tassili) and open it — once, no auto-advance.
    const m = window.location.hash.match(/^#site=([^&]+)/);
    const target = m && byId.get(decodeURIComponent(m[1]));
    if (target) setTimeout(() => selectSite(target, { fly: true }), 80);
    else startIntro();

    function startIntro() {
      const first = PX.timeline.tourSites()[0];
      if (!first) return;
      introTimer = setTimeout(() => { introTimer = 0; stopIntroListeners(); selectSite(first, { fly: true }); }, INTRO_IDLE_MS);
      INTRO_EVENTS.forEach((ev) => document.addEventListener(ev, cancelIntro, { capture: true, passive: true }));
    }
  }

  // Any action before the intro fires (map pan / zoom, marker, timeline, Prev / Next, search, keys) cancels it.
  const INTRO_IDLE_MS = 5000;
  const INTRO_EVENTS = ['pointerdown', 'wheel', 'keydown', 'touchstart'];
  let introTimer = 0;
  function stopIntroListeners() {
    INTRO_EVENTS.forEach((ev) => document.removeEventListener(ev, cancelIntro, { capture: true }));
  }
  function cancelIntro() {
    if (!introTimer) return;
    clearTimeout(introTimer);
    introTimer = 0;
    stopIntroListeners();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
