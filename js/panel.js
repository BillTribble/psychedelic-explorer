// Site detail panel and image lightbox.
window.PX = window.PX || {};

PX.panel = (function () {
  let hooks = {}, elPanel = null, elBody = null, elDlg = null, elLbImg = null, elLbCap = null, elLbPrev = null, elLbNext = null;
  let activeSite = null, lbItems = [], lbIndex = 0;

  function fmtCoord(lat, lon) {
    const ns = lat >= 0 ? 'N' : 'S', ew = lon >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lon).toFixed(4)}° ${ew}`;
  }

  function openLightbox(items, idx) {
    if (!items || !items.length || !elDlg) return;
    lbItems = items;
    lbIndex = Math.max(0, Math.min(idx, items.length - 1));
    renderLightbox();
    if (!elDlg.open) elDlg.showModal();
  }

  function renderLightbox() {
    const item = lbItems[lbIndex];
    if (!item) return;
    elLbImg.className = '';
    PX.attachImage(elLbImg, item.image, item.caption);
    elLbCap.replaceChildren();
    if (item.caption) elLbCap.appendChild(PX.el('span', null, item.caption));
    const meta = [item.image.credit, item.image.license].filter(Boolean).join(' · ');
    if (meta) elLbCap.appendChild(PX.el('span', null, (item.caption ? ' — ' : '') + meta));
    if (item.image.page) {
      elLbCap.appendChild(document.createTextNode(' · '));
      elLbCap.appendChild(PX.link(item.image.page, 'Commons'));
    }
    const multi = lbItems.length > 1;
    elLbPrev.hidden = !multi;
    elLbNext.hidden = !multi;
  }

  function stepLightbox(delta) {
    if (!lbItems.length) return;
    lbIndex = (lbIndex + delta + lbItems.length) % lbItems.length;
    renderLightbox();
  }

  function makeImageCard(im, allImages, lbIdx) {
    const fig = PX.el('figure', 'gallery-card');
    const btn = PX.el('button', 'gallery-thumb');
    btn.type = 'button';
    btn.title = 'Enlarge image';
    const img = document.createElement('img');
    PX.attachImage(img, im, im.caption);
    btn.appendChild(img);
    btn.addEventListener('click', () => openLightbox(allImages, lbIdx));
    fig.appendChild(btn);

    const cap = PX.el('figcaption', 'gallery-cap');
    if (im.caption) cap.appendChild(PX.el('div', 'gallery-cap-text', im.caption));
    const creditLine = PX.el('div', 'gallery-credit');
    const parts = [im.credit, im.license].filter(Boolean).join(' · ');
    if (parts) creditLine.appendChild(document.createTextNode(parts + (im.page ? ' · ' : '')));
    if (im.page) creditLine.appendChild(PX.link(im.page, 'Commons'));
    if (creditLine.childNodes.length) cap.appendChild(creditLine);
    fig.appendChild(cap);
    return fig;
  }

  function renderSection(title, child) {
    const sec = PX.el('section', 'panel-section');
    sec.appendChild(PX.el('h3', 'panel-section-title', title));
    sec.appendChild(child);
    return sec;
  }

  function open(site) {
    if (!site || !elPanel) return;
    activeSite = site;
    elPanel.hidden = false;
    elBody.scrollTop = 0;
    elBody.replaceChildren();

    // Header: chips, title, altNames, date + location
    const head = PX.el('div', 'panel-header');
    const chips = PX.el('div', 'panel-chips');
    const cat = PX.CAT[site.category] || { label: site.category, icon: 'place' };
    const catChip = PX.el('span', `chip chip-cat-${site.category}`);
    catChip.appendChild(PX.icon(cat.icon));
    catChip.appendChild(PX.el('span', null, cat.label));
    chips.appendChild(catChip);

    // Disputed already says it all for weak-evidence sites: show one chip, not both.
    if (!(site.disputed === true && site.evidence === 'weak')) {
      const evLabel = PX.EVIDENCE[site.evidence] || site.evidence;
      chips.appendChild(PX.el('span', `chip chip-evidence-${site.evidence}`, evLabel));
    }

    if (site.disputed === true) {
      const dChip = PX.el('span', 'chip chip-disputed');
      dChip.appendChild(PX.icon('warning'));
      dChip.appendChild(PX.el('span', null, 'Disputed'));
      chips.appendChild(dChip);
    }
    if (site.locationPrecision === 'approximate') {
      chips.appendChild(PX.el('span', 'chip chip-muted', 'Approximate region'));
    }
    head.appendChild(chips);
    head.appendChild(PX.el('h2', 'panel-title', site.name));
    if (site.altNames && site.altNames.length) {
      head.appendChild(PX.el('div', 'panel-alts', 'Also known as: ' + site.altNames.join(', ')));
    }
    const meta = PX.el('div', 'panel-meta');
    const mDate = PX.el('span', 'panel-meta-item');
    mDate.appendChild(PX.icon('schedule'));
    mDate.appendChild(PX.el('span', null, site.dateLabel));
    meta.appendChild(mDate);

    const place = [site.region, site.country].filter(Boolean).join(', ');
    const mLoc = PX.el('span', 'panel-meta-item');
    mLoc.appendChild(PX.icon('location_on'));
    mLoc.appendChild(PX.el('span', null, `${place} (${fmtCoord(site.lat, site.lon)})`));
    meta.appendChild(mLoc);
    head.appendChild(meta);
    elBody.appendChild(head);

    // Collect all images for lightbox navigation (site images + plant images)
    const allImages = [];
    (site.images || []).forEach((im) => allImages.push({ image: im, caption: im.caption || site.name }));
    const plantImgOffset = allImages.length;
    (site.plants || []).forEach((p) => {
      if (p.image && p.image.src) allImages.push({ image: p.image, caption: `${p.common} (${p.scientific})` });
    });

    if (site.plants && site.plants.length) {
      const list = PX.el('div', 'plant-list');
      let pImgCursor = plantImgOffset;
      site.plants.forEach((p) => {
        const card = PX.el('div', 'plant-card');
        if (p.image && p.image.src) {
          const idx = pImgCursor++;
          const btn = PX.el('button', 'plant-thumb');
          btn.type = 'button';
          btn.title = `${p.common} — click to enlarge`;
          const img = document.createElement('img');
          PX.attachImage(img, p.image, `${p.common} (${p.scientific})`);
          btn.appendChild(img);
          btn.addEventListener('click', () => openLightbox(allImages, idx));
          card.appendChild(btn);
        }
        const info = PX.el('div', 'plant-info');
        const names = PX.el('div', 'plant-names');
        names.appendChild(PX.el('span', 'plant-common', p.common));
        names.appendChild(PX.el('span', 'plant-sci', p.scientific));
        info.appendChild(names);
        if (p.compounds && p.compounds.length) {
          const comps = PX.el('div', 'plant-compounds');
          p.compounds.forEach((c) => comps.appendChild(PX.el('span', 'compound-pill', c)));
          info.appendChild(comps);
        }
        if (p.wikipedia) info.appendChild(PX.link(p.wikipedia, 'Wikipedia article ↗', 'plant-wiki'));
        card.appendChild(info);
        list.appendChild(card);
      });
      elBody.appendChild(renderSection('Plants & Substances', list));
    }

    if (site.otherRoutes && site.otherRoutes.length) {
      const list = PX.el('ul', 'route-list');
      site.otherRoutes.forEach((r) => {
        const li = PX.el('li', 'route-card');
        const head = PX.el('div', 'route-head');
        head.appendChild(PX.el('span', 'route-name', r.name));
        const hyp = r.basis === 'hypothesis';
        head.appendChild(PX.el('span', `route-basis route-basis-${hyp ? 'hypothesis' : 'documented'}`, hyp ? 'Hypothesis' : 'Documented'));
        li.appendChild(head);
        if (r.note) li.appendChild(PX.el('div', 'route-note', r.note));
        list.appendChild(li);
      });
      elBody.appendChild(renderSection('Other Routes to Altered States', list));
    }

    if (site.images && site.images.length) {
      const grid = PX.el('div', 'gallery-grid');
      site.images.forEach((im, idx) => grid.appendChild(makeImageCard(im, allImages, idx)));
      elBody.appendChild(renderSection('Site & Artifacts', grid));
    }

    elBody.appendChild(PX.el('p', 'panel-summary', site.summary));

    if (site.findings && site.findings.length) {
      const ul = PX.el('ul', 'findings-list');
      site.findings.forEach((f) => ul.appendChild(PX.el('li', null, f)));
      elBody.appendChild(renderSection('Key Findings', ul));
    }

    if (site.disputed === true && site.disputeNote) {
      const box = PX.el('div', 'dispute-box');
      box.appendChild(PX.icon('gavel'));
      box.appendChild(PX.el('div', null, site.disputeNote));
      elBody.appendChild(box);
    }

    if (site.details && site.details.length) {
      const prose = PX.el('div', 'details-prose');
      site.details.forEach((para) => prose.appendChild(PX.el('p', null, para)));
      elBody.appendChild(renderSection('Archaeological & Historical Context', prose));
    }

    if (site.wikipedia && site.wikipedia.length) {
      const pills = PX.el('div', 'link-pills');
      site.wikipedia.forEach((w) => {
        const a = PX.link(w.url, '', 'link-pill');
        a.appendChild(PX.icon('open_in_new'));
        a.appendChild(PX.el('span', 'link-pill-text', w.title));
        pills.appendChild(a);
      });
      elBody.appendChild(renderSection('Wikipedia', pills));
    }

    if (site.references && site.references.length) {
      const ol = PX.el('ol', 'ref-list');
      site.references.forEach((r) => {
        const li = document.createElement('li');
        li.appendChild(PX.link(r.url, r.title));
        ol.appendChild(li);
      });
      elBody.appendChild(renderSection('References', ol));
    }
  }

  function close() {
    if (!elPanel) return;
    elPanel.hidden = true;
    activeSite = null;
    hooks.onClose && hooks.onClose();
  }

  function init(h) {
    hooks = h || {};
    elPanel = document.getElementById('panel');
    elBody = document.getElementById('panel-body');
    elDlg = document.getElementById('lightbox');
    elLbImg = document.getElementById('lb-img');
    elLbCap = document.getElementById('lb-cap');
    elLbPrev = document.getElementById('lb-prev');
    elLbNext = document.getElementById('lb-next');

    document.getElementById('panel-close').addEventListener('click', close);
    const grip = elPanel.querySelector('.panel-grip');
    if (grip) grip.addEventListener('click', close);

    if (elDlg) {
      document.getElementById('lb-close').addEventListener('click', () => elDlg.close());
      elLbPrev.addEventListener('click', () => stepLightbox(-1));
      elLbNext.addEventListener('click', () => stepLightbox(1));
      elDlg.addEventListener('click', (e) => {
        if (swipedAt && performance.now() - swipedAt < 400) return; // a swipe that ended on the backdrop isn't a tap
        if (e.target === elDlg) elDlg.close();
      });

      // Swipe left / right to change image; the image follows the finger, then springs back or moves on.
      let sx = 0, sy = 0, sid = null, dragging = false, swipedAt = 0;
      const setDrag = (dx) => {
        elLbImg.style.transition = dx ? 'none' : 'transform 200ms ease, opacity 200ms ease';
        elLbImg.style.transform = dx ? `translateX(${dx}px)` : '';
        elLbImg.style.opacity = dx ? String(Math.max(0.35, 1 - Math.abs(dx) / 500)) : '';
      };
      elDlg.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' || e.target.closest('button, a')) return;
        sid = e.pointerId; sx = e.clientX; sy = e.clientY; dragging = false;
      });
      elDlg.addEventListener('pointermove', (e) => {
        if (e.pointerId !== sid) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (!dragging && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) dragging = true;
        if (dragging) setDrag(dx);
      });
      const endSwipe = (e) => {
        if (e.pointerId !== sid) return;
        sid = null;
        if (!dragging) return;
        dragging = false;
        swipedAt = performance.now();
        const dx = e.clientX - sx;
        setDrag(0);
        if (e.type === 'pointerup' && Math.abs(dx) > 50) stepLightbox(dx < 0 ? 1 : -1);
      };
      elDlg.addEventListener('pointerup', endSwipe);
      elDlg.addEventListener('pointercancel', endSwipe);
      elDlg.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
      });
    }
  }

  return { init, open, close, current: () => activeSite };
})();
