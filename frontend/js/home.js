/* Rebuilt with care by Baden Erb (badenerb.com) */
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
    .then(({ cemeteries, dataUpdated }) => {
      for (const c of cemeteries.slice().sort((a, b) => a.label.localeCompare(b.label, 'en-CA'))) {
        select.append(Object.assign(document.createElement('option'), { value: c.code, textContent: c.label }));
      }
      renderRecent(cemeteries);
      // Name a handful of cemeteries; past that, give the totals.
      const names = cemeteries.map(c => c.title);
      const total = cemeteries.reduce((n, c) => n + (c.count || 0), 0);
      const list = names.length > 4
        ? `${total.toLocaleString('en-CA')} records from ${names.length} cemeteries`
        : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
      const updated = dataUpdated
        ? ` Last updated ${new Date(`${dataUpdated}T12:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' })}.`
        : '';
      scope.textContent = `Now searchable: ${list}, with more on the way.${updated} `;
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
          el('h3', {}, el('a', { href: `cemeteries/${encodeURIComponent(c.code)}.html`, textContent: c.title })),
          el('p', { className: 'meta', textContent: c.place })),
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

/* ---------- A random quotation on each visit ---------- */
(() => {
  const quotes = window.CEMSEARCH_QUOTES || [];
  const text = document.getElementById('quote-text');
  const cite = document.getElementById('quote-cite');
  if (!quotes.length || !text || !cite) return;

  // Any quotation except the one shown last time, so a reload always changes it.
  const KEY = 'cemsearch.lastQuote';
  const last = Number(localStorage.getItem(KEY));
  let i = Math.floor(Math.random() * quotes.length);
  if (Number.isInteger(last) && last < quotes.length && quotes.length > 1) {
    i = Math.floor(Math.random() * (quotes.length - 1));
    if (i >= last) i += 1;
  }
  try { localStorage.setItem(KEY, String(i)); } catch { /* private browsing */ }

  const q = quotes[i];
  const lines = q.text.split('\n');
  text.replaceChildren('“', ...lines.flatMap((line, n) => n ? [document.createElement('br'), line] : [line]), '”');
  cite.replaceChildren(q.by);
  if (q.source) {
    const title = document.createElement('i');
    title.textContent = q.source;
    cite.append(', ', title);
  }
})();

/* Typing hint in the homepage "Last name" field: the placeholder types out a
 * surname, the cursor blinks, the name is erased and the next one typed, to
 * draw the eye to where a search starts.
 *
 * Computers only: it doesn't run on phones or tablets (small screens or no
 * mouse), for people who ask their device for less motion, while the field is
 * scrolled out of view or the tab is in the background. Once the visitor
 * clicks or tabs into the field it stops for good, and the example name is
 * cleared so the field is empty for them to type in. Changing the placeholder
 * costs next to nothing: no layout, and one small timer.
 */
(() => {
  const input = document.getElementById('last-name');
  if (!input) return;
  const wanted = matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine) ' +
                            'and (prefers-reduced-motion: no-preference)');
  // Common surnames in the records, mixing the collection's Scottish,
  // French-Canadian and Mohawk families. Added names are at most about 90 px
  // wide ("e.g. Maracle|"), so they fit the field at every desktop width.
  const NAMES = ['Henwood', 'McRae', 'Hawkins', 'Seguin', 'Fraser', 'Brant', 'Peters', 'Stewart',
                 'Leroux', 'McLeod', 'Moore', 'Maracle', 'Poirier', 'Grant', 'Harris', 'Munro',
                 'Snider', 'Erb', 'Murray', 'Mason', 'Dewar', 'Moon'];
  const PREFIX = 'e.g. ';
  const CARET = '|';

  let timer = null;
  let onScreen = true;
  let done = false;                           // the visitor has used the field
  // On computers the field opens on a random name from the list (phones keep
  // the page's "e.g. Henwood"), and the animation erases it straight away,
  // so the motion begins as the page loads; then it types the next name.
  // After that the names come in random order: each round types every name
  // once, freshly shuffled, never the same name twice in a row.
  let name, shown, phase, blinks, bag = [];
  const first = wanted.matches ? Math.floor(Math.random() * NAMES.length) : 0;
  const resting = wanted.matches ? PREFIX + NAMES[first] : input.placeholder;
  input.placeholder = resting;
  const reset = () => { name = first; shown = NAMES[first].length; phase = 'erase'; blinks = 0; };
  function nextName(current) {
    if (!bag.length) {
      bag = NAMES.map((_, i) => i);
      for (let i = bag.length - 1; i > 0; i--) {   // Fisher-Yates shuffle
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag[0] === current) bag.push(bag.shift());   // don't repeat the name just shown
    }
    return bag.shift();
  }
  reset();

  const active = () => !done && wanted.matches && onScreen && !document.hidden;

  function step() {
    timer = null;
    if (done) return;
    if (!active()) { input.placeholder = resting; reset(); return; }
    const word = NAMES[name];
    let delay;
    if (phase === 'type') {
      shown += 1;
      input.placeholder = PREFIX + word.slice(0, shown) + CARET;
      delay = 90 + Math.random() * 90;        // uneven, like a person typing
      if (shown === word.length) { phase = 'blink'; blinks = 0; delay = 500; }
    } else if (phase === 'blink') {           // cursor blinks on the finished name
      blinks += 1;
      input.placeholder = PREFIX + word + (blinks % 2 ? '' : CARET);
      delay = 500;
      if (blinks === 5) { phase = 'erase'; delay = 400; }
    } else {
      shown -= 1;
      input.placeholder = PREFIX + word.slice(0, shown) + CARET;
      delay = 45;
      if (shown === 0) { phase = 'type'; name = nextName(name); delay = 450; }
    }
    timer = setTimeout(step, delay);
  }

  function update() {
    if (done) return;
    if (active()) { if (!timer) timer = setTimeout(step, 150); }
    else { clearTimeout(timer); timer = null; input.placeholder = resting; reset(); }
  }

  // The visitor has found the field: stop, and clear the example name. Where
  // the animation never runs (phones), the field keeps its "e.g. Henwood".
  function stop() {
    if (done) return;
    done = true;
    clearTimeout(timer);
    timer = null;
    if (wanted.matches) input.placeholder = '';
  }
  input.addEventListener('focus', stop);
  input.addEventListener('input', stop);
  if (input.value) stop();                    // returned with the field filled in

  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; update(); }).observe(input);
  document.addEventListener('visibilitychange', update);
  wanted.addEventListener('change', update);
  update();
})();
