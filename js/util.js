// Shared helpers: DOM builders, categories, year formatting and image source resolution.
window.PX = window.PX || {};

(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /** HTML element with optional class and text. */
  PX.el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  /** SVG element with attributes. */
  PX.svgEl = (tag, attrs) => {
    const e = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v));
    return e;
  };
  PX.icon = (name) => { const s = PX.el('span', 'material-symbols-outlined', name); s.setAttribute('aria-hidden', 'true'); return s; };
  /** External link that opens in a new tab. */
  PX.link = (href, text, cls) => {
    const a = PX.el('a', cls, text);
    a.href = href; a.target = '_blank'; a.rel = 'noopener';
    return a;
  };

  // Category order, labels, icons, chip hue (<hue>-tonal) and dot colour (saturated cluster-<n> token).
  PX.CATEGORIES = [
    { id: 'rock-art', label: 'Rock art', icon: 'palette', hue: 'rose', dot: 7 },          // crimson
    { id: 'burial', label: 'Burial', icon: 'local_florist', hue: 'violet', dot: 5 },      // violet
    { id: 'residue', label: 'Residue', icon: 'science', hue: 'teal', dot: 2 },            // teal
    { id: 'artifact', label: 'Artifact', icon: 'museum', hue: 'sky', dot: 0 },            // blue
    { id: 'textual', label: 'Textual', icon: 'menu_book', hue: 'fuchsia', dot: 6 },       // orange
    { id: 'ethnographic', label: 'Ethnographic', icon: 'groups', hue: 'lime', dot: 3 },   // green
  ];
  // Dates are shown only as "years ago" (from 2026). No year 0: 1 BCE -> 1 CE is one year.
  PX.NOW_YEAR = 2026;
  const ageOf = (y) => PX.NOW_YEAR - y - (y < 0 ? 1 : 0);
  const niceAge = (a) => {
    const step = a < 100 ? 1 : a < 1000 ? 10 : a < 5000 ? 50 : a < 20000 ? 100 : 500;
    return Math.max(1, Math.round(a / step) * step);
  };
  const fmt = (n) => n.toLocaleString('en-GB');
  PX.yearsAgo = (s) => {
    const a1 = niceAge(ageOf(s.dateStart));
    const ongoing = s.dateEnd != null && s.dateEnd >= PX.NOW_YEAR;
    if (ongoing) return `${fmt(a1)} years ago to today`;
    const a2 = s.dateEnd == null ? a1 : niceAge(ageOf(s.dateEnd));
    return a1 === a2 ? `c. ${fmt(a1)} years ago` : `c. ${fmt(a1)}–${fmt(a2)} years ago`;
  };
  PX.CAT = Object.fromEntries(PX.CATEGORIES.map((c) => [c.id, c]));
  PX.catColour = (id) => `var(--md-sys-color-cluster-${(PX.CAT[id] || { dot: 0 }).dot})`;
  PX.EVIDENCE = { strong: 'Strong evidence', moderate: 'Moderate evidence', weak: 'Weak evidence' };

  /** "5000 BCE", "1500 CE", or "50,000 BP" for very old years (BP counted from 1950). */
  PX.formatYear = (y, preferBP) => {
    const fmt = (n) => (n >= 10000 ? n.toLocaleString('en-US') : String(n));
    if (preferBP || y <= -10000) return fmt(Math.round((1950 - y) / 100) * 100) + ' BP';
    return y < 0 ? fmt(-y) + ' BCE' : fmt(y) + ' CE';
  };

  PX.reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── Images ──
  // Neutral placeholder (no network), shown when both the cached copy and the remote file fail.
  PX.PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64"><rect width="96" height="64" fill="#9aa0a6" fill-opacity="0.18"/>' +
    '<path d="M30 46l12-14 9 10 6-6 9 10z" fill="#9aa0a6" fill-opacity="0.55"/><circle cx="62" cy="24" r="5" fill="#9aa0a6" fill-opacity="0.55"/></svg>');

  /** Best source for a schema Image object: the repo-cached copy (PX.IMAGE_MANIFEST, filled by CI) else the remote src. */
  PX.imgSrc = (image) => {
    if (!image || !image.src) return PX.PLACEHOLDER;
    const local = PX.IMAGE_MANIFEST && PX.IMAGE_MANIFEST[image.src];
    return local || image.src;
  };

  /** Point an <img> at an Image object with the fallback chain: cached copy → remote src → placeholder. */
  PX.attachImage = (img, image, alt) => {
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = alt != null ? alt : (image && (image.caption || image.file)) || '';
    const first = PX.imgSrc(image);
    img.dataset.stage = first === PX.PLACEHOLDER ? 'placeholder' : (image && first !== image.src ? 'local' : 'remote');
    if (img.dataset.stage === 'placeholder') img.classList.add('img-missing');
    img.onerror = () => {
      if (img.dataset.stage === 'local' && image && image.src) { img.dataset.stage = 'remote'; img.src = image.src; return; }
      if (img.dataset.stage !== 'placeholder') { img.dataset.stage = 'placeholder'; img.classList.add('img-missing'); img.src = PX.PLACEHOLDER; }
    };
    img.src = first;
    return img;
  };
})();
