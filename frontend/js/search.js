/* Rebuilt with care by Baden Erb (badenerb.com) */
/* CemSearch — client-side burial record search.
 *
 * The page never downloads the whole collection. A search with a last name
 * fetches only the surname files it needs (data/search/, built by
 * scripts/build_site.py): one file for "Sounds like", or for the other
 * match types, the files for the surnames that match (from the list in
 * data/search/surnames.json). A last name is required, so no search lists
 * a whole cemetery. The filters then run in the browser. The search is kept in the URL (?last=...&lm=...) so results can be
 * bookmarked or shared, and so other pages can link straight to a search.
 *
 * Clicking a name opens a quick view; from there "View full record" goes to
 * its record page. Name links point at the record page too, so opening one in a new
 * tab goes straight to the full page.
 */
(() => {
  const {
    norm, soundex, year, formatDate, lifeSpan, shortSpan, fullName, sortName,
    plotParts, stoneKey, recordUrl, el, fieldList,
    loadManifest, loadCemetery, loadSearchFile, loadForUid,
  } = window.CemRecords;

  const PAGE_SIZES = [20, 50, 75, 100];
  // A last name matching more surname groups than this (one letter with
  // "Contains", say) would mean downloading most of the collection, so the
  // visitor is asked for more letters.
  const MAX_GROUPS = 150;
  const DEFAULT_PER = 20;
  const PER_KEY = 'cemsearch.perPage';   // remembers the visitor's choice
  const FIELDS = ['last', 'lm', 'first', 'fm', 'born', 'died', 'range', 'cemetery', 'notes'];

  const $ = id => document.getElementById(id);
  const form = $('search-form');
  const els = {
    summary: $('collection-summary'), status: $('results-status'), empty: $('results-empty'),
    tableWrap: $('results-table-wrap'), body: $('results-body'),
    pager: $('pager'), pagerInfo: $('pager-info'), cemetery: $('cemetery'), dialog: $('record'),
    toolbar: $('results-toolbar'), range: $('results-range'),
    results: document.querySelector('.results'),
  };

  let cemeteries = [];       // from the manifest, with record counts
  let results = [];          // current filtered + sorted list
  let page = 0;
  let perPage = DEFAULT_PER;
  let sort = { key: 'name', dir: 1 };

  /* ---------- Matching ---------- */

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

  // Location cell: each part stays on one line, but the cell can wrap between parts.
  function plotCell(r) {
    const td = el('td', { className: 'col-loc' });
    plotParts(r).forEach((part, i) => {
      if (i) td.append(' · ');
      td.append(el('span', { className: 'nw', textContent: part }));
    });
    return td;
  }

  // A link to a record: opens the quick view, but is a real link to the full page.
  function recordLink(r, text) {
    const a = el('a', { href: recordUrl(r), textContent: text });
    a.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;  // new tab: full page
      e.preventDefault();
      openRecord(r);
    });
    return a;
  }

  /* ---------- Data ---------- */

  async function load() {
    cemeteries = await loadManifest();
    for (const c of cemeteries.slice().sort((a, b) => a.label.localeCompare(b.label, 'en-CA'))) {
      els.cemetery.append(el('option', { value: c.code, textContent: c.label }));
    }
    const n = cemeteries.reduce((sum, c) => sum + (c.count || 0), 0).toLocaleString('en-CA');
    const k = cemeteries.length;
    els.summary.textContent = `Searching ${n} burial records from ${k} ` +
      `cemeter${k === 1 ? 'y' : 'ies'}. More cemeteries will be added as they are converted.`;
    els.results.removeAttribute('aria-busy');
  }

  // Files already fetched this visit, so changing a filter doesn't fetch again.
  const cache = new Map();
  const once = (key, load) => cache.get(key) || cache.set(key, load()).get(key);

  const byCode = code => cemeteries.find(c => c.code === code);
  const tag = r => {
    const c = byCode(r.code) || {};
    return { ...r, cemetery: c.title || r.code, place: c.place || '', uid: `${r.code}-${r.id}` };
  };
  const groupRecords = key => once(`g:${key}`, () =>
    loadSearchFile(key).then(d => (d ? d.records.map(tag) : [])));
  const cemeteryRecords = code => once(`c:${code}`, () => {
    const c = byCode(code);
    return c ? loadCemetery(c) : Promise.resolve([]);
  });
  const surnameList = () => once('names', () => loadSearchFile('surnames')
    .then(d => (d ? { names: d.names, counts: d.counts || [] } : { names: [], counts: [] })));

  // The surname files that can hold a match for the last-name search.
  async function surnameKeys(last, mode) {
    if (mode === 'sounds') return [soundex(last)].filter(Boolean);
    const keys = new Set();
    const { names, counts } = await surnameList();
    let matched = 0, records = 0;
    names.forEach((name, i) => {
      if (nameMatches(name, last, mode)) {
        matched += 1;
        records += counts[i] || 0;
        for (const word of norm(name).split(/[\s-]+/)) keys.add(soundex(word) || '_');
      }
    });
    if (keys.size > MAX_GROUPS) throw new TooBroad(matched, records);
    return [...keys];
  }

  // A last-name search matching so many names that loading them all would be
  // too slow. It knows how many names matched and roughly how many records
  // (a person matching on both surname and maiden name counts twice).
  class TooBroad extends Error {
    constructor(names, records) { super('too broad'); this.names = names; this.records = records; }
  }

  /* ---------- Tips for searches with too many results ---------- */

  const MANY = 100;   // more results than this: suggest ways to narrow them down
  const tutorialLink = () => el('a', { href: 'tutorial.html#searching', textContent: 'Search tips in the tutorial' });
  const listText = items => (items.length < 2 ? items.join('')
    : `${items.slice(0, -1).join(', ')}${items.length > 2 ? ',' : ''} or ${items.at(-1)}`);
  function showTip(content, kind) {
    const tip = $('results-tip');
    if (content) tip.replaceChildren(content); else tip.replaceChildren();
    tip.hidden = !content;
    tip.classList.toggle('results-alert', kind === 'alert');
    tip.setAttribute('role', kind === 'alert' ? 'alert' : 'note');
  }

  // The records a search has to look through: the matching surname files.
  async function candidates(q) {
    const keys = await surnameKeys(q.last, q.lm);
    const lists = await Promise.all(keys.map(groupRecords));
    const unique = new Map();
    for (const r of lists.flat()) unique.set(r.uid, r);   // a record can be in several files
    return [...unique.values()];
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

  // A last name is required: the search is built around it, and without one
  // a search could list a whole cemetery.
  const hasCriteria = q => Boolean(q.last);

  function search(q, records) {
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

  const isDefault = (f, v) => ((f === 'lm' || f === 'fm') && v === 'contains') || (f === 'range' && v === '0');

  let runId = 0;   // a newer search wins if an older one is still loading

  async function run(q, { updateUrl = true } = {}) {
    if (!hasCriteria(q)) {
      els.status.textContent = 'Enter a last name to search.';
      form.elements.last.focus();
      return;
    }
    const id = ++runId;
    els.status.textContent = 'Searching…';
    els.results.setAttribute('aria-busy', 'true');
    let found;
    try {
      found = search(q, await candidates(q));
    } catch (err) {
      if (id !== runId) return;
      els.results.removeAttribute('aria-busy');
      if (err instanceof TooBroad) {
        const fmt = v => v.toLocaleString('en-CA');
        els.status.textContent = 'Too many to list';
        const icon = el('span', { className: 'alert-icon', ariaHidden: 'true', textContent: '!' });
        showTip(el('div', { className: 'too-many' }, icon,
          el('div', {},
            el('p', { className: 'too-many-title', textContent: 'Too many names to list' }),
            el('p', { className: 'too-many-count' },
              `“${q.last}” matches `, el('strong', { textContent: `${fmt(err.names)} last names` }),
              ', about ', el('strong', { textContent: `${fmt(err.records)} records` }), '.'),
            el('p', {}, 'Make the last name more specific: type more of it, or choose ',
              el('strong', { textContent: 'Starts with' }), ', ', el('strong', { textContent: 'Exact' }), ' or ',
              el('strong', { textContent: 'Sounds like' }), ' under “Match last name”. Then add a first name, a year or a cemetery to narrow the list.'),
            el('p', {}, tutorialLink()))), 'alert');
        els.empty.hidden = true; els.tableWrap.hidden = true; els.pager.hidden = true; els.toolbar.hidden = true;
        // Side-by-side layout: put the cursor back in the last name. Stacked
        // (phones, tablets): the alert is below the form, so bring it into view.
        if (matchMedia('(max-width: 960px)').matches) {
          $('results-tip').scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          form.elements.last.focus();
        }
      } else {
        console.error(err);
        els.status.textContent = 'Sorry, the search could not be completed. Please try again.';
      }
      return;
    }
    if (id !== runId) return;
    els.results.removeAttribute('aria-busy');
    results = found;
    page = 0;
    sortResults();
    render(q);
    if (updateUrl) {
      const params = new URLSearchParams();
      for (const f of FIELDS) if (q[f] && !isDefault(f, q[f])) params.set(f, q[f]);
      history.replaceState(null, '', `${location.pathname}?${params}`);
      writePerToUrl();
    }
  }

  /* ---------- Results per page ---------- */

  const validPer = v => (PAGE_SIZES.includes(Number(v)) ? Number(v) : null);

  // The page size goes in the address (when not the default) so a shared
  // link shows the same view.
  function writePerToUrl() {
    const params = new URLSearchParams(location.search);
    if (perPage === DEFAULT_PER) params.delete('per'); else params.set('per', perPage);
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
  }

  function setPerPage(n) {
    // Keep the first record now on screen in view after the change.
    const first = page * perPage;
    perPage = n;
    page = Math.floor(first / perPage);
    try { localStorage.setItem(PER_KEY, String(n)); } catch { /* private mode */ }
    document.querySelectorAll('.per-page-btn').forEach(b =>
      b.setAttribute('aria-pressed', String(Number(b.dataset.per) === n)));
  }

  /* ---------- Rendering ---------- */

  function render(q) {
    const n = results.length;
    showTip(null);
    els.empty.hidden = n > 0;
    els.tableWrap.hidden = n === 0;
    els.pager.hidden = n <= perPage;
    els.toolbar.hidden = n <= PAGE_SIZES[0];   // nothing to choose with 20 or fewer

    if (n === 0) {
      els.status.textContent = 'No records found.';
      els.empty.replaceChildren(
        el('p', { textContent: 'No records match your search. Try:' }),
        el('ul', { className: 'check-list' },
          el('li', { textContent: '“Sounds like” for the last name, if you aren’t sure of the spelling' }),
          el('li', { textContent: 'Removing the dates, or widening the year range' }),
          el('li', { textContent: 'Choosing “All cemeteries”' }),
          el('li', { textContent: 'Fewer words in “Notes contain”' })));
      return;
    }

    els.status.textContent = `Found: ${n.toLocaleString('en-CA')} record${n === 1 ? '' : 's'}`;
    if (n > MANY) {
      // Suggest only the fields this search hasn't used yet.
      const ideas = [
        !q.first && 'a first name',
        !q.born && !q.died && 'a birth or death year (with a year range if you aren’t sure)',
        !q.cemetery && 'a cemetery',
        q.notes ? 'more words in “Notes contain”' : null,
      ].filter(Boolean);
      showTip(el('p', {},
        `That’s ${n.toLocaleString('en-CA')} records to look through. `,
        ideas.length ? `To narrow them down, add ${listText(ideas)}. ` : 'Try a more specific last name to narrow them down. ',
        tutorialLink()));
    }
    renderPage();
  }

  function renderPage() {
    const start = page * perPage;
    const shown = results.slice(start, start + perPage);
    const rows = shown.map(r => {
      const nameCell = el('td', {}, recordLink(r, sortName(r)));
      if (r.maiden) nameCell.append(el('span', { className: 'muted', textContent: ` (née ${r.maiden})` }));
      return el('tr', { className: 'result-row', recordRef: r },
        nameCell,
        el('td', { className: 'nw', textContent: formatDate(r.born) }),
        el('td', { className: 'nw', textContent: formatDate(r.died) }),
        el('td', { className: 'col-age', textContent: r.age && r.age[0] != null ? r.age[0] : '' }),
        el('td', { className: 'col-cem', textContent: r.cemetery }),
        plotCell(r));
    });
    els.body.replaceChildren(...rows);

    const pages = Math.ceil(results.length / perPage);
    const fmt = x => x.toLocaleString('en-CA');
    els.range.textContent = `Showing ${fmt(start + 1)}–${fmt(start + shown.length)} of ${fmt(results.length)}`;
    els.pager.hidden = results.length <= perPage;
    els.pagerInfo.textContent = `Page ${page + 1} of ${pages}`;
    els.pager.querySelector('[data-page="prev"]').disabled = page === 0;
    els.pager.querySelector('[data-page="next"]').disabled = page >= pages - 1;
  }

  /* ---------- Quick view ---------- */

  function openRecord(r) {
    $('record-cemetery').textContent = r.cemetery;
    $('record-name').textContent = fullName(r);
    $('record-name').dataset.uid = r.uid;
    $('record-dates').textContent = lifeSpan(r);
    $('record-fields').replaceChildren(...fieldList(r));

    $('record-memo-wrap').hidden = !r.memo;
    $('record-memo').textContent = r.memo || '';

    // Others on the stone can have different surnames (a married daughter),
    // so they come from the cemetery's own file, loaded when needed.
    $('record-stone-wrap').hidden = true;
    const key = stoneKey(r);
    if (key) {
      cemeteryRecords(r.code).then(all => {
        if ($('record-name').dataset.uid !== r.uid) return;   // another record opened meanwhile
        const others = all.filter(o => o.uid !== r.uid && stoneKey(o) === key);
        $('record-stone-wrap').hidden = others.length === 0;
        $('record-stone').replaceChildren(...others.map(o =>
          el('li', {}, recordLink(o, fullName(o)), el('span', { className: 'muted', textContent: ` ${shortSpan(o)}` }))));
      }).catch(() => { /* the quick view still works without it */ });
    }

    $('record-full').href = recordUrl(r);

    history.replaceState(null, '', `${location.pathname}${location.search}#r=${r.uid}`);
    if (!els.dialog.open) els.dialog.showModal();
    els.dialog.scrollTop = 0;
  }

  const closeRecord = () => els.dialog.close();
  els.dialog.addEventListener('close', () =>
    history.replaceState(null, '', `${location.pathname}${location.search}`));

  /* ---------- Events ---------- */

  form.addEventListener('submit', e => { e.preventDefault(); run(readForm()); });
  $('clear').addEventListener('click', () => {
    form.reset();
    results = [];
    els.tableWrap.hidden = true;
    els.pager.hidden = true;
    els.toolbar.hidden = true;
    els.empty.hidden = false;
    els.status.textContent = '';
    history.replaceState(null, '', location.pathname);
  });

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

  document.querySelectorAll('.per-page-btn').forEach(btn => btn.addEventListener('click', () => {
    const n = Number(btn.dataset.per);
    if (n === perPage) return;
    setPerPage(n);
    renderPage();
    writePerToUrl();
  }));

  // The whole row opens the quick view, not just the name. The name stays a
  // real link for keyboard and screen-reader users. Ctrl/⌘-click or
  // middle-click a row to open the full record in a new tab.
  function rowRecord(e) {
    const tr = e.target.closest('tr.result-row');
    if (!tr || e.target.closest('a, button')) return null;      // links handle themselves
    if (getSelection().toString()) return null;                 // let people copy text
    return tr.recordRef;
  }
  els.body.addEventListener('click', e => {
    const r = rowRecord(e);
    if (!r) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey) window.open(recordUrl(r), '_blank', 'noopener');
    else openRecord(r);
  });
  els.body.addEventListener('auxclick', e => {
    const r = e.button === 1 && rowRecord(e);
    if (r) { e.preventDefault(); window.open(recordUrl(r), '_blank', 'noopener'); }
  });

  $('record-close').addEventListener('click', closeRecord);
  els.dialog.addEventListener('click', e => { if (e.target === els.dialog) closeRecord(); });

  /* ---------- Start ---------- */

  load().then(() => {
    const params = new URLSearchParams(location.search);
    let saved = null;
    try { saved = localStorage.getItem(PER_KEY); } catch { /* private mode */ }
    setPerPage(validPer(params.get('per')) || validPer(saved) || DEFAULT_PER);
    const q = Object.fromEntries(FIELDS.map(f => [f, params.get(f) || '']));
    if (!q.lm) q.lm = 'contains';   // Contains is the default: broadest useful match
    if (!q.fm) q.fm = 'contains';
    if (!q.range) q.range = '0';
    writeForm(q);
    if (hasCriteria(q)) run(q, { updateUrl: false });
    else if (q.cemetery) {
      // From a "Search this cemetery" link: the cemetery is chosen; ask for a name.
      const c = byCode(q.cemetery);
      if (c) els.status.textContent = `Enter a last name to search ${c.label}.`;
      form.elements.last.focus();
    }

    // A shared link to an open quick view (#r=CANTON-104-0).
    const m = location.hash.match(/^#r=(.+)$/);
    if (m) {
      const uid = decodeURIComponent(m[1]);
      loadForUid(uid).then(({ records }) => {
        const target = records.find(r => r.uid === uid);
        if (target) openRecord(target);
      }).catch(() => {});
    }
  }).catch(err => {
    console.error(err);
    els.summary.textContent = 'Sorry, the records could not be loaded. Please try again later.';
    els.status.textContent = 'Records unavailable.';
    els.results.removeAttribute('aria-busy');
    els.empty.replaceChildren(el('p', { textContent: 'Sorry, the records could not be loaded. Please refresh the page or try again later.' }));
  });
})();
