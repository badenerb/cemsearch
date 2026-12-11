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

  // List the cemeteries that are searchable on this site.
  const list = document.getElementById('online-cemeteries');
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

  fetch('data/cemeteries.json')
    .then(r => r.json())
    .then(m => m.cemeteries)   // record counts are in the manifest (scripts/build_site.py)
    .then(cems => {
      list.replaceChildren(...cems.slice().sort((a, b) => a.name.localeCompare(b.name, 'en-CA')).map(c => el('li', { className: 'cemetery-item' },
        el('div', {},
          el('h3', {}, el('a', { href: `cemeteries/${encodeURIComponent(c.code)}.html`, textContent: `${c.name} Cemetery` })),
          el('p', { className: 'meta', textContent: c.location ? `${c.location}, Ontario` : 'Ontario' }),
          el('p', { className: 'meta' }, el('a', { href: `cemeteries/${encodeURIComponent(c.code)}.html`,
                                                   textContent: 'History, map and details →' }))),
        el('a', { className: 'badge badge-link', href: `search.html?cemetery=${encodeURIComponent(c.code)}`,
                  textContent: `Search ${c.count.toLocaleString('en-CA')} records` }))));
    })
    .catch(() => {
      list.replaceChildren(el('li', { className: 'cemetery-item' },
        el('p', { className: 'meta', textContent: 'The cemetery list could not be loaded. Please try again later.' })));
    });
})();
