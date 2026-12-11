/* CemSearch — full record page.
 *
 * Two modes:
 *  - records/<CODE>-<id>.html: pre-built by scripts/build_site.py with all
 *    content in the HTML (readable by search engines without JavaScript).
 *    Here the script only wires up the buttons.
 *  - record.html?id=<CODE>-<id>: the template, filled in from the data. The
 *    published site redirects it to the pre-built page.
 *
 * In template mode, loads only the cemetery the record belongs to. Sections for photographs
 * are in place: when records gain a `photos` list
 * ([{ src, caption }], paths relative to the site), they are shown here.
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

  function renderPhotos(r) {
    const photos = Array.isArray(r.photos) ? r.photos : [];
    $('rec-photos-empty').hidden = photos.length > 0;
    $('rec-photos').hidden = photos.length === 0;
    $('rec-photos').replaceChildren(...photos.map(p =>
      el('figure', { className: 'photo' },
        el('a', { href: p.src, target: '_blank', rel: 'noopener' },
          el('img', { src: p.src, alt: p.caption || `Photograph for ${fullName(r)}`, loading: 'lazy' })),
        p.caption ? el('figcaption', { textContent: p.caption }) : null)));
  }

  function citation(r) {
    const accessed = new Date().toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
    const place = plotParts(r).join(', ');
    const url = new URL(recordUrl(r), location.href).href;
    return `CemSearch, ${r.cemetery} Cemetery (${r.location ? `${r.location}, ` : ''}Ontario), ` +
      `burial record for ${fullName(r)} (${lifeSpan(r)})${place ? `, ${place}` : ''}. ${url}. Accessed ${accessed}.`;
  }

  function render(r, all) {
    const name = fullName(r);
    document.title = `${name} | CemSearch`;
    $('crumb-name').textContent = name;
    $('rec-correct').href = `contact.html?record=${encodeURIComponent(r.uid)}#report`;
    $('rec-cemetery').textContent = `${r.cemetery} Cemetery`;
    $('rec-name').textContent = name;
    $('rec-dates').textContent = lifeSpan(r);
    $('rec-sub').textContent = r.maiden ? `Née ${r.maiden}` : '';

    // Plot location is shown in the Burial Location panel, so leave it out here.
    const PLOT = ['Section', 'Row', 'Plot', 'Stone'];
    $('rec-fields').replaceChildren(...detailFields(r).filter(([k]) => !PLOT.includes(k)).map(([k, v]) =>
      el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
    $('rec-memo-wrap').hidden = !r.memo;
    $('rec-memo').textContent = r.memo || '';
    renderPhotos(r);

    const key = stoneKey(r);
    const others = key ? all.filter(o => o !== r && stoneKey(o) === key) : [];
    $('rec-stone-wrap').hidden = others.length === 0;
    $('rec-stone').replaceChildren(...others.map(o =>
      el('li', {},
        el('a', { href: recordUrl(o), textContent: fullName(o) }),
        el('span', { className: 'muted', textContent: shortSpan(o) }))));

    $('rec-cem-name').textContent = `${r.cemetery} Cemetery`;
    $('rec-cem-place').textContent = r.location ? `${r.location}, Ontario` : 'Ontario';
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

  if (!/^.+-\d+$/.test(uid)) { notFound(); return; }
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
