/* CemSearch — homepage search form.
 * The form submits to search.html, which reads the search from the URL.
 * This script fills the cemetery list and keeps blank fields out of the URL.
 */
(() => {
  const form = document.getElementById('home-search');
  const select = document.getElementById('cemetery');
  const scope = document.getElementById('search-scope');

  fetch('data/cemeteries.json')
    .then(r => r.json())
    .then(({ cemeteries }) => {
      for (const c of cemeteries) {
        select.append(Object.assign(document.createElement('option'), { value: c.code, textContent: c.name }));
      }
      renderRecent(cemeteries);
      const names = cemeteries.map(c => `${c.name} Cemetery`);
      const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
      scope.textContent = `Now searchable: ${list}, with more on the way. `;
    })
    .catch(() => {
      // The search form still works without the list; replace the spinner with a link.
      const list = document.getElementById('recent-cemeteries');
      if (list) list.innerHTML = '<li class="cemetery-item"><p class="meta">The cemetery list could not be loaded. See all cemeteries on the <a href="cemeteries.html">Cemeteries page</a>.</p></li>';
    });

  // "Newly added cemeteries": the last four in the list (new ones are
  // appended to data/cemeteries.json), newest first.
  function renderRecent(cemeteries) {
    const list = document.getElementById('recent-cemeteries');
    if (!list) return;
    if (!cemeteries.length) { list.closest('.section')?.remove(); return; }
    const el = (tag, props = {}, ...kids) => {
      const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n;
    };
    list.replaceChildren(...cemeteries.slice(-4).reverse().map(c => {
      const href = `search.html?cemetery=${encodeURIComponent(c.code)}`;
      return el('li', { className: 'cemetery-item' },
        el('div', {},
          el('h3', {}, el('a', { href: `cemeteries/${encodeURIComponent(c.code)}.html`, textContent: `${c.name} Cemetery` })),
          el('p', { className: 'meta', textContent: c.location ? `${c.location}, Ontario` : 'Ontario' })),
        el('a', { className: 'badge badge-link', href, textContent: 'Search records' }));
    }));
  }

  // Leave empty fields out so the results URL stays short and shareable.
  form.addEventListener('submit', () => {
    for (const el of form.elements) {
      if (el.name && !el.value.trim()) el.disabled = true;
    }
  });
  // Re-enable them if the visitor comes back with the Back button.
  window.addEventListener('pageshow', () => {
    for (const el of form.elements) el.disabled = false;
  });
})();
