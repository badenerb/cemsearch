/* Rebuilt with care by Baden Erb (badenerb.com) */
/* CemSearch — shared record helpers, used by the search page (quick view)
 * and the full record page, so both always show a record the same way.
 *
 * Records come from data/cemeteries.json (the list of cemeteries) and one
 * JSON file per cemetery. Each record gets a site-wide id, `uid`, of the
 * form "<CEMETERY CODE>-<record id>", e.g. "CANTON-94".
 */
window.CemRecords = (() => {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ---------- Text ---------- */

  // Lower-case and strip accents, for matching.
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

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

  /* ---------- Dates and ages ---------- */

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

  const lifeSpan = r => (r.born || r.died)
    ? [formatDate(r.born) || '?', formatDate(r.died) || '?'].join(' – ')
    : 'Dates not recorded';
  const shortSpan = r => [formatDate(r.born), formatDate(r.died)].filter(Boolean).join(' – ');

  /* ---------- Names and places ---------- */

  const fullName = r => [r.given, r.surname].filter(Boolean).join(' ') || 'Unknown';
  const sortName = r => `${r.surname || ''}, ${r.given || ''}`.replace(/^, |, $/, '') || 'Unknown';
  const plotParts = r => [r.section && `Sec. ${r.section}`, r.row && `Row ${r.row}`, r.stone && `Stone ${r.stone}`]
    .filter(Boolean);
  // Same cemetery and stone number: the old site's Plot ID (CANTON104;).
  const stoneKey = r => r.stone ? `${r.code}|${r.stone}` : null;
  // Each record has a pre-built page (made by scripts/build_site.py).
  const recordUrl = r => `records/${encodeURIComponent(r.uid)}.html`;

  // The labelled facts shown for a record, in display order, blanks removed.
  function detailFields(r) {
    const sex = { M: 'Male', F: 'Female' }[r.sex] || 'Unknown';
    const buried = { Y: 'Yes', N: 'No — named on stone only' }[r.buried] || 'Unknown';
    return [
      ['Surname', r.surname], ['Given name(s)', r.given], ['Maiden name', r.maiden],
      ['Sex', sex], ['Born', formatDate(r.born)], ['Died', formatDate(r.died) || 'Not recorded'],
      ['Age', formatAge(r.age)], ['Buried here', buried],
      ['Section', r.section], ['Row', r.row], ['Plot', r.plot], ['Stone', r.stone],
    ].filter(([, v]) => v);
  }

  /* ---------- DOM ---------- */

  // Build an element. Text always goes in via textContent, never as HTML.
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    for (const c of children) if (c != null) node.append(c);
    return node;
  }

  const fieldList = r => detailFields(r).map(([k, v]) =>
    el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v })));

  /* ---------- Data ---------- */

  const getJson = url => fetch(url).then(res => {
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.json();
  });

  // The manifest: the cemeteries (with record counts) and the search files' version.
  let manifest = null;
  const loadManifestData = () => manifest || (manifest = getJson('data/cemeteries.json'));
  const loadManifest = () => loadManifestData().then(m => m.cemeteries);

  // One of the search files made by scripts/build_site.py: a surname group
  // ('H535') or the list of every surname ('surnames'). A group nobody is in
  // has no file, so a 404 means "no records".
  async function loadSearchFile(name) {
    const { searchVersion = '' } = await loadManifestData();
    const res = await fetch(`data/search/${encodeURIComponent(name)}.json?v=${searchVersion}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`search file ${name}: ${res.status}`);
    return res.json();
  }

  // One cemetery's records, each tagged with its cemetery and site-wide uid.
  function loadCemetery(c) {
    return getJson(`data/${c.file}`).then(d => d.records.map(r =>
      ({ ...r, code: c.code, cemetery: c.title, place: c.place, uid: `${c.code}-${r.id}` })));
  }

  // Just the records of the cemetery a uid belongs to.
  async function loadForUid(uid) {
    // uid = CODE-stone-n (CANTON-163-1); cemetery codes never contain a hyphen.
    const code = uid.slice(0, uid.indexOf('-'));
    const cemeteries = await loadManifest();
    const cemetery = cemeteries.find(c => c.code === code);
    if (!cemetery) return { cemetery: null, records: [] };
    return { cemetery, records: await loadCemetery(cemetery) };
  }

  return {
    norm, soundex, year, formatDate, formatAge, lifeSpan, shortSpan,
    fullName, sortName, plotParts, stoneKey, recordUrl, detailFields,
    el, fieldList, loadManifest, loadCemetery, loadForUid, loadSearchFile,
  };
})();
