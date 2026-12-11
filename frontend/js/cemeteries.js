/* Rebuilt with care by Baden Erb (badenerb.com) */
/* CemSearch — Cemeteries page: map controls and the list of searchable cemeteries. */
(() => {
  const card = document.getElementById('map-card');
  const map = document.getElementById('coverage-map');
  const fullBtn = document.getElementById('map-fullscreen');

  // Full screen applies to the whole map card so the toolbar stays visible.
  if (card.requestFullscreen) {
    fullBtn.addEventListener('click', () =>
      document.fullscreenElement ? document.exitFullscreen() : card.requestFullscreen());
    document.addEventListener('fullscreenchange', () => {
      fullBtn.textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
    });
  } else {
    fullBtn.hidden = true;   // e.g. iPhone Safari, which can't full-screen a div
  }

  // Reloading the embed returns it to its starting view.
  document.getElementById('map-reset').addEventListener('click', () => {
    map.src = map.src;
  });

  /* List the cemeteries that are searchable on this site, with a filter.
   * The box matches name, township, county or code, ignoring case and
   * accents; the dropdown narrows to one county. The filter is kept in the
   * address (?q=…&county=…) so a filtered list can be shared. */
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const $ = id => document.getElementById(id);
  const body = $('online-cemeteries'), q = $('cem-q'), county = $('cem-county');
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'");
  const LIMIT = 20;       // rows shown until "Show all" is pressed
  let rows = [], showAll = false;

  function apply({ updateUrl = true } = {}) {
    const words = norm(q.value).split(/\s+/).filter(Boolean);
    const want = county.value;
    let matched = 0;
    for (const r of rows) {
      const ok = (!want || r.county === want) && words.every(w => r.text.includes(w));
      if (ok) matched++;
      r.tr.hidden = !ok || (!showAll && matched > LIMIT);
    }
    const shown = showAll ? matched : Math.min(matched, LIMIT);
    const total = rows.length;
    const filtered = matched < total;
    $('cem-count').textContent = shown === matched
      ? (filtered ? `${matched} of ${total} cemeteries match` : `${total} cemeteries`)
      : `Showing ${shown} of ${matched} ${filtered ? 'matching ' : ''}cemeteries`;
    $('cem-more').hidden = shown === matched;
    $('cem-show-all').textContent = `Show all ${matched}`;
    $('cem-table-wrap').hidden = matched === 0;
    $('cem-none').hidden = matched > 0;
    if (updateUrl) {
      const params = new URLSearchParams(location.search);
      q.value.trim() ? params.set('q', q.value.trim()) : params.delete('q');
      want ? params.set('county', want) : params.delete('county');
      const qs = params.toString();
      history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
    }
  }

  fetch('data/cemeteries.json')
    .then(r => r.json())
    .then(m => m.cemeteries)   // record counts, titles and places are in the manifest (scripts/build_site.py)
    .then(cems => {
      cems = cems.slice().sort((a, b) => a.label.localeCompare(b.label, 'en-CA'));
      rows = cems.map(c => {
        const page = `cemeteries/${encodeURIComponent(c.code)}.html`;
        const tr = el('tr', {},
          el('th', { scope: 'row' }, el('a', { href: page, textContent: c.label })),
          el('td', { textContent: c.place }),
          el('td', { className: 'num', textContent: c.count.toLocaleString('en-CA') }),
          el('td', { className: 'cem-go' }, el('a', {
            href: `search.html?cemetery=${encodeURIComponent(c.code)}`, textContent: 'Search',
            ariaLabel: `Search ${c.label}`,
          })));
        return { tr, county: c.county || '', text: norm([c.label, c.place, c.county, c.code].join(' ')) };
      });
      body.replaceChildren(...rows.map(r => r.tr));
      const counties = [...new Set(cems.map(c => c.county).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en-CA'));
      county.append(...counties.map(n => el('option', { value: n, textContent: n })));
      const params = new URLSearchParams(location.search);
      q.value = params.get('q') || '';
      if (counties.includes(params.get('county'))) county.value = params.get('county');
      apply({ updateUrl: false });
    })
    .catch(() => {
      $('cem-count').textContent = 'The cemetery list could not be loaded. Please try again later.';
    });

  // A new search goes back to the first 20.
  q.addEventListener('input', () => { showAll = false; apply(); });
  county.addEventListener('change', () => { showAll = false; apply(); });
  $('cem-show-all').addEventListener('click', () => { showAll = true; apply({ updateUrl: false }); });
  $('cem-filter').addEventListener('submit', e => e.preventDefault());
  $('cem-clear').addEventListener('click', e => {
    e.preventDefault();
    q.value = ''; county.value = ''; showAll = false;
    apply();
    q.focus();
  });
})();
