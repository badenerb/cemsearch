/* Rebuilt with care by Baden Erb (badenerb.com) */
/* CemSearch — full record page.
 *
 * Two modes:
 *  - records/<CODE>-<id>.html: pre-built by scripts/build_site.py with all
 *    content in the HTML (readable by search engines without JavaScript).
 *    Here the script only wires up the buttons.
 *  - record.html?id=<CODE>-<id>: the template, filled in from the data. The
 *    published site redirects it to the pre-built page.
 *
 * In template mode, loads only the cemetery the record belongs to.
 */
(() => {
  const $ = id => document.getElementById(id);

  function wireCopy(getText) {
    $('rec-cite-copy').addEventListener('click', async e => {
      try {
        await navigator.clipboard.writeText(getText());
        e.target.textContent = 'Copied';
      } catch {
        e.target.textContent = 'Select the text above to copy';
      }
      setTimeout(() => { e.target.textContent = 'Copy citation'; }, 2500);
    });
  }

  if (document.body.hasAttribute('data-static-record')) {
    $('rec-print').addEventListener('click', () => window.print());
    setBackLink();
    const accessed = document.querySelector('.js-accessed');
    if (accessed) accessed.textContent = new Date().toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
    wireCopy(() => $('rec-cite').textContent.trim());
    return;
  }

  const {
    lifeSpan, shortSpan, fullName, plotParts, stoneKey, recordUrl, el, detailFields, loadForUid,
  } = window.CemRecords;
  const uid = new URLSearchParams(location.search).get('id') || '';

  function notFound() {
    document.title = 'Record not found | CemSearch';
    $('rec-name').textContent = 'Record not found';
    $('crumb-name').textContent = 'Not found';
    $('rec-missing').hidden = false;
  }

  // "Back to search" returns to the exact results the visitor came from.
  function setBackLink() {
    try {
      const ref = new URL(document.referrer);
      if (ref.origin === location.origin && ref.pathname.endsWith('/search.html')) {
        ref.hash = '';
        $('rec-back').href = ref.href;
        $('rec-back').textContent = '← Back to results';
        $('crumb-search').href = ref.href;
      }
    } catch { /* no referrer: keep the plain search link */ }
  }

  function citation(r) {
    const accessed = new Date().toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
    const place = plotParts(r).join(', ');
    const url = new URL(recordUrl(r), location.href).href;
    return `CemSearch, ${r.cemetery} (${r.place}), ` +
      `burial record for ${fullName(r)} (${lifeSpan(r)})${place ? `, ${place}` : ''}. ${url}. Accessed ${accessed}.`;
  }

  function render(r, all) {
    const name = fullName(r);
    document.title = `${name} | CemSearch`;
    $('crumb-name').textContent = name;
    $('rec-correct').href = `contact.html?record=${encodeURIComponent(r.uid)}#report`;
    // Share the record's own page, which has the og: tags Facebook reads.
    $('rec-share').href = 'https://www.facebook.com/sharer/sharer.php?u=' +
      encodeURIComponent(new URL(`records/${r.uid}.html`, location.href).href);
    $('rec-cemetery').textContent = r.cemetery;
    $('rec-name').textContent = name;
    $('rec-dates').textContent = lifeSpan(r);
    $('rec-sub').textContent = r.maiden ? `Née ${r.maiden}` : '';

    // Plot location is shown in the Burial Location panel, so leave it out here.
    const PLOT = ['Section', 'Row', 'Plot', 'Stone'];
    $('rec-fields').replaceChildren(...detailFields(r).filter(([k]) => !PLOT.includes(k)).map(([k, v]) =>
      el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
    $('rec-memo-wrap').hidden = !r.memo;
    $('rec-memo').textContent = r.memo || '';

    const key = stoneKey(r);
    const others = key ? all.filter(o => o !== r && stoneKey(o) === key) : [];
    $('rec-stone-wrap').hidden = others.length === 0;
    $('rec-stone').replaceChildren(...others.map(o =>
      el('li', {},
        el('a', { href: recordUrl(o), textContent: fullName(o) }),
        el('span', { className: 'muted', textContent: shortSpan(o) }))));

    $('rec-cem-name').textContent = r.cemetery;
    $('rec-cem-place').textContent = r.place;
    const plot = [['Section', r.section], ['Row', r.row], ['Plot', r.plot], ['Stone', r.stone]].filter(([, v]) => v);
    $('rec-plot').replaceChildren(...plot.map(([k, v]) =>
      el('div', {}, el('dt', { textContent: v }), el('dd', { textContent: k }))));
    $('rec-cem-search').href = `search.html?cemetery=${encodeURIComponent(r.code)}`;
    $('rec-cem-about').href = `cemeteries/${encodeURIComponent(r.code)}.html`;

    const cite = citation(r);
    $('rec-cite').textContent = cite;
    wireCopy(() => cite);

    $('rec-actions').hidden = false;
    $('rec-body').hidden = false;
  }

  $('rec-print').addEventListener('click', () => window.print());
  setBackLink();

  if (!/^[A-Za-z0-9_]+-[A-Za-z0-9@_]+-\d+$/.test(uid)) { notFound(); return; }
  loadForUid(uid)
    .then(({ records }) => {
      const r = records.find(x => x.uid === uid);
      if (r) render(r, records); else notFound();
    })
    .catch(err => {
      console.error(err);
      $('rec-name').textContent = 'Record unavailable';
      $('rec-missing').hidden = false;
      $('rec-missing').querySelector('p').textContent = 'Sorry, the records could not be loaded. Please try again later.';
    });
})();
