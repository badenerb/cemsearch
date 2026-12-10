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
      const names = cemeteries.map(c => `${c.name} Cemetery`);
      const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
      scope.textContent = `Now searchable: ${list}, with more on the way. `;
    })
    .catch(() => { /* the form still works without the list */ });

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
