/* CemSearch — client-side burial record search.
 *
 * Loads data/cemeteries.json, then each cemetery's record file, and filters
 * in the browser. The search is kept in the URL (?last=...&lm=...) so results
 * can be bookmarked or shared, and so other pages can link straight to a search.
 */
(() => {
  const PAGE_SIZE = 25;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const FIELDS = ['last', 'lm', 'first', 'fm', 'born', 'died', 'range', 'cemetery', 'notes'];

  const $ = id => document.getElementById(id);
  const form = $('search-form');
  const els = {
    summary: $('collection-summary'), status: $('results-status'), empty: $('results-empty'),
    browseAll: $('browse-all'), tableWrap: $('results-table-wrap'), body: $('results-body'),
    pager: $('pager'), pagerInfo: $('pager-info'), cemetery: $('cemetery'), dialog: $('record'),
  };

  let records = [];          // every record, across all cemeteries
  let results = [];          // current filtered + sorted list
  let page = 0;
  let sort = { key: 'name', dir: 1 };

  /* ---------- Helpers ---------- */

  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

  // Standard American Soundex.
  function soundex(name) {
    const codes = { b: 1, f: 1, p: 1, v: 1, c: 2, g: 2, j: 2, k: 2, q: 2, s: 2, x: 2, z: 2,
                    d: 3, t: 3, l: 4, m: 5, n: 5, r: 6 };
    const letters = norm(name).replace(/[^a-z]/g, '');
    if (!letters) return '';
    let out = letters[0].toUpperCase();
    let prev = codes[letters[0]] || 0;
    for (const c of letters.slice(1)) {
      const code = codes[c] || 0;
      if (code && code !== prev) out += code;
      if (c !== 'h' && c !== 'w') prev = code;
    }
    return (out + '000').slice(0, 4);
  }

  // Does `value` match `query` under the chosen mode? Multi-word names match
  // if any word does (so "Ann" finds "Margaret Ann" with Starts with).
  function nameMatches(value, query, mode, storedSdx) {
    if (!value) return false;
    const v = norm(value);
    const q = norm(query);
    switch (mode) {
      case 'exact':    return v === q;
      case 'contains': return v.includes(q);
      case 'starts':   return v.startsWith(q) || v.split(/[\s-]+/).some(w => w.startsWith(q));
      case 'sounds': {
        const qs = soundex(q);
        return v.split(/[\s-]+/).some(w => soundex(w) === qs) || (storedSdx && storedSdx === qs);
      }
    }
    return false;
  }

  // Dates are "YYYYMMDD" with "?" for unknown digits.
  function year(d) {
    const y = (d || '').slice(0, 4);
    return /^\d{4}$/.test(y) ? Number(y) : null;
  }

  function formatDate(d) {
    if (!d) return '';
    const y = d.slice(0, 4), m = d.slice(4, 6), day = d.slice(6, 8);
    const month = /^\d\d$/.test(m) && +m >= 1 && +m <= 12 ? MONTHS[+m - 1] : '';
    const dd = month && /^\d\d$/.test(day) && +day > 0 ? String(+day) : '';
    return [dd, month, y].filter(Boolean).join(' ');
  }

  function formatAge(age) {
    if (!age) return '';
    const [y, m, d] = age;
    const parts = [];
    if (y != null) parts.push(`${y} yr${y === 1 ? '' : 's'}`);
    if (m) parts.push(`${m} mo${m === 1 ? '' : 's'}`);
    if (d) parts.push(`${d} day${d === 1 ? '' : 's'}`);
    return parts.join(', ');
  }

  const fullName = r => [r.given, r.surname].filter(Boolean).join(' ') || 'Unknown';
  const sortName = r => `${r.surname || ''}, ${r.given || ''}`.replace(/^, |, $/, '') || 'Unknown';
  const plotParts = r => [r.section && `Sec. ${r.section}`, r.row && `Row ${r.row}`, r.stone && `Stone ${r.stone}`]
    .filter(Boolean);

  // Location cell: each part stays on one line, but the cell can wrap between parts.
  function plotCell(r) {
    const td = el('td', { className: 'col-loc' });
    plotParts(r).forEach((part, i) => {
      if (i) td.append(' · ');
      td.append(el('span', { className: 'nw', textContent: part }));
    });
    return td;
  }
  const stoneKey = r => r.stone ? [r.code, r.section, r.row, r.stone].join('|') : null;

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    for (const c of children) if (c != null) node.append(c);
    return node;
  }

  /* ---------- Data ---------- */

  async function load() {
    const manifest = await fetch('data/cemeteries.json').then(r => r.json());
    const files = await Promise.all(manifest.cemeteries.map(c =>
      fetch(`data/${c.file}`).then(r => r.json()).then(d => ({ ...c, data: d }))));

    for (const c of files) {
      els.cemetery.append(el('option', { value: c.code, textContent: c.name }));
      for (const r of c.data.records) {
        records.push({ ...r, code: c.code, cemetery: c.name, uid: `${c.code}-${r.id}` });
      }
    }
    const n = records.length.toLocaleString();
    els.summary.textContent = `Searching ${n} burial records from ${files.length} ` +
      `cemeter${files.length === 1 ? 'y' : 'ies'}. More cemeteries will be added as they are converted.`;
    els.browseAll.disabled = false;
  }

  /* ---------- Search ---------- */

  function readForm() {
    const q = {};
    for (const f of FIELDS) q[f] = (form.elements[f].value || '').trim();
    return q;
  }

  function writeForm(q) {
    for (const f of FIELDS) if (q[f] != null && form.elements[f]) form.elements[f].value = q[f];
  }

  const hasCriteria = q => ['last', 'first', 'born', 'died', 'cemetery', 'notes'].some(f => q[f]);

  function search(q) {
    const range = Number(q.range) || 0;
    const born = q.born ? Number(q.born) : null;
    const died = q.died ? Number(q.died) : null;
    const notes = norm(q.notes).replace(/\s+/g, ' ');

    return records.filter(r => {
      if (q.cemetery && r.code !== q.cemetery) return false;
      if (q.last && !(nameMatches(r.surname, q.last, q.lm, r.sdx) ||
                      nameMatches(r.maiden, q.last, q.lm, r.msdx))) return false;
      if (q.first && !nameMatches(r.given, q.first, q.fm)) return false;
      if (born != null) { const y = year(r.born); if (y == null || Math.abs(y - born) > range) return false; }
      if (died != null) { const y = year(r.died); if (y == null || Math.abs(y - died) > range) return false; }
      if (notes && !norm(r.memo).replace(/\s+/g, ' ').includes(notes)) return false;
      return true;
    });
  }

  function sortResults() {
    const key = {
      name: r => (/^[?\s]*$/.test(r.surname || '') ? '~' : '') + sortName(r).toLowerCase(),  // unknown surnames last
      born: r => r.born || '~',     // unknown dates sort last
      died: r => r.died || '~',
      cemetery: r => `${r.cemetery} ${sortName(r)}`.toLowerCase(),
    }[sort.key];
    results.sort((a, b) => {
      const ka = key(a), kb = key(b);
      return (ka < kb ? -1 : ka > kb ? 1 : sortName(a).localeCompare(sortName(b))) * sort.dir;
    });
    document.querySelectorAll('.results-table th').forEach(th => th.removeAttribute('aria-sort'));
    const active = document.querySelector(`.sort[data-sort="${sort.key}"]`);
    if (active) active.closest('th').setAttribute('aria-sort', sort.dir === 1 ? 'ascending' : 'descending');
  }

  function run(q, { updateUrl = true, browse = false } = {}) {
    if (!browse && !hasCriteria(q)) {
      els.status.textContent = 'Enter at least one search term.';
      return;
    }
    results = browse ? records.slice() : search(q);
    page = 0;
    sortResults();
    render(q, browse);
    if (updateUrl) {
      const params = new URLSearchParams();
      if (browse) params.set('all', '1');
      else for (const f of FIELDS) if (q[f] && !isDefault(f, q[f])) params.set(f, q[f]);
      history.replaceState(null, '', `${location.pathname}?${params}`);
    }
  }

  const isDefault = (f, v) => ((f === 'lm' || f === 'fm') && v === 'contains') || (f === 'range' && v === '0');

  /* ---------- Rendering ---------- */

  function render(q, browse) {
    const n = results.length;
    els.empty.hidden = n > 0;
    els.tableWrap.hidden = n === 0;
    els.pager.hidden = n <= PAGE_SIZE;

    if (n === 0) {
      els.status.textContent = 'No records found.';
      els.empty.replaceChildren(
        el('p', { textContent: 'No records match your search. Try:' }),
        el('ul', { className: 'check-list' },
          el('li', { textContent: '“Sounds like” for the last name, if you aren’t sure of the spelling' }),
          el('li', { textContent: 'Removing the dates, or widening the year range' }),
          el('li', { textContent: 'Fewer words in “Notes contain”' })));
      return;
    }

    const label = browse ? 'All records' : 'Found';
    els.status.textContent = `${label}: ${n.toLocaleString()} record${n === 1 ? '' : 's'}` +
      (!browse && q.notes && n > 100 ? '. Tip: add more words to “Notes contain” to narrow this down.' : '');
    renderPage();
  }

  function renderPage() {
    const start = page * PAGE_SIZE;
    const rows = results.slice(start, start + PAGE_SIZE).map(r => {
      const link = el('a', { href: `#r=${r.uid}`, textContent: sortName(r) });
      link.addEventListener('click', e => { e.preventDefault(); openRecord(r); });
      const nameCell = el('td', {}, link);
      if (r.maiden) nameCell.append(el('span', { className: 'muted', textContent: ` (née ${r.maiden})` }));
      return el('tr', {},
        nameCell,
        el('td', { className: 'nw', textContent: formatDate(r.born) }),
        el('td', { className: 'nw', textContent: formatDate(r.died) }),
        el('td', { className: 'col-age', textContent: r.age && r.age[0] != null ? r.age[0] : '' }),
        el('td', { className: 'col-cem', textContent: r.cemetery }),
        plotCell(r));
    });
    els.body.replaceChildren(...rows);

    const pages = Math.ceil(results.length / PAGE_SIZE);
    els.pagerInfo.textContent = `Page ${page + 1} of ${pages}`;
    els.pager.querySelector('[data-page="prev"]').disabled = page === 0;
    els.pager.querySelector('[data-page="next"]').disabled = page >= pages - 1;
  }

  /* ---------- Record detail ---------- */

  function openRecord(r) {
    $('record-cemetery').textContent = `${r.cemetery} Cemetery`;
    $('record-name').textContent = fullName(r);
    $('record-dates').textContent = [formatDate(r.born) || '?', formatDate(r.died) || '?'].join(' – ');

    const sex = { M: 'Male', F: 'Female' }[r.sex] || 'Unknown';
    const buried = { Y: 'Yes', N: 'No — named on stone only' }[r.buried] || 'Unknown';
    const fields = [
      ['Surname', r.surname], ['Given name(s)', r.given], ['Maiden name', r.maiden],
      ['Sex', sex], ['Born', formatDate(r.born)], ['Died', formatDate(r.died)],
      ['Age', formatAge(r.age)], ['Buried here', buried],
      ['Section', r.section], ['Row', r.row], ['Plot', r.plot], ['Stone', r.stone],
    ].filter(([, v]) => v);
    $('record-fields').replaceChildren(...fields.map(([k, v]) =>
      el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));

    $('record-memo-wrap').hidden = !r.memo;
    $('record-memo').textContent = r.memo || '';

    const key = stoneKey(r);
    const others = key ? records.filter(o => o !== r && stoneKey(o) === key) : [];
    $('record-stone-wrap').hidden = others.length === 0;
    $('record-stone').replaceChildren(...others.map(o => {
      const a = el('a', { href: `#r=${o.uid}`, textContent: fullName(o) });
      a.addEventListener('click', e => { e.preventDefault(); openRecord(o); });
      return el('li', {}, a, el('span', { className: 'muted',
        textContent: ` ${[formatDate(o.born), formatDate(o.died)].filter(Boolean).join(' – ')}` }));
    }));

    history.replaceState(null, '', `${location.pathname}${location.search}#r=${r.uid}`);
    if (!els.dialog.open) els.dialog.showModal();
    els.dialog.scrollTop = 0;
  }

  function closeRecord() {
    els.dialog.close();
  }
  els.dialog.addEventListener('close', () =>
    history.replaceState(null, '', `${location.pathname}${location.search}`));

  /* ---------- Events ---------- */

  form.addEventListener('submit', e => { e.preventDefault(); run(readForm()); });
  $('clear').addEventListener('click', () => {
    form.reset();
    results = [];
    els.tableWrap.hidden = true;
    els.pager.hidden = true;
    els.empty.hidden = false;
    els.status.textContent = '';
    history.replaceState(null, '', location.pathname);
  });
  els.browseAll.addEventListener('click', () => { form.reset(); run(readForm(), { browse: true }); });

  document.querySelectorAll('.sort').forEach(btn => btn.addEventListener('click', () => {
    sort = { key: btn.dataset.sort, dir: sort.key === btn.dataset.sort ? -sort.dir : 1 };
    sortResults();
    page = 0;
    renderPage();
  }));

  els.pager.addEventListener('click', e => {
    const dir = e.target.dataset.page;
    if (!dir) return;
    page += dir === 'next' ? 1 : -1;
    renderPage();
    $('results-heading').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('record-close').addEventListener('click', closeRecord);
  els.dialog.addEventListener('click', e => { if (e.target === els.dialog) closeRecord(); });

  /* ---------- Start ---------- */

  load().then(() => {
    const params = new URLSearchParams(location.search);
    const q = Object.fromEntries(FIELDS.map(f => [f, params.get(f) || '']));
    if (!q.lm) q.lm = 'contains';   // Contains is the default: broadest useful match
    if (!q.fm) q.fm = 'contains';
    if (!q.range) q.range = '0';
    writeForm(q);
    if (params.get('all')) run(q, { updateUrl: false, browse: true });
    else if (hasCriteria(q)) run(q, { updateUrl: false });

    const m = location.hash.match(/^#r=(.+)$/);
    const target = m && records.find(r => r.uid === decodeURIComponent(m[1]));
    if (target) openRecord(target);
  }).catch(err => {
    console.error(err);
    els.summary.textContent = 'Sorry, the records could not be loaded. Please try again later.';
    els.status.textContent = 'Records unavailable.';
  });
})();
