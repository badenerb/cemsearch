/* CemSearch — the Contact page's report form.
 *
 * The website never sends or stores anything: the form is turned into an
 * email that opens in the visitor's own email app, addressed to the team.
 *
 * The form can be filled in from a link:
 *   contact.html?record=CANTON-94#report          a correction to that record
 *   contact.html?type=missing&cemetery=CANTON#report  a missing burial there
 */
(() => {
  const form = document.getElementById('report-form');
  if (!form) return;

  const ADDRESS = ['helpus', 'cemsearch.ca'].join('@');
  const $ = id => document.getElementById(id);
  const f = form.elements;
  const params = new URLSearchParams(location.search);
  let recordUid = '';

  /* ---------- Correction or missing burial ---------- */

  const TEXT = {
    correction: {
      label: 'What should be corrected?',
      hint: 'For example: “Death year should be 1872, not 1871.”',
      error: 'Please describe the correction.',
      subject: 'Correction',
      heading: 'What should be corrected',
    },
    missing: {
      label: 'What do you know about this burial?',
      hint: 'For example: who they were related to, and the inscription if there is a stone.',
      error: 'Please tell us what you know about this burial.',
      subject: 'Missing burial',
      heading: 'About this burial',
    },
  };
  const type = () => f.type.value === 'missing' ? 'missing' : 'correction';

  function applyType() {
    const t = TEXT[type()];
    $('r-details-label').firstChild.textContent = `${t.label} `;
    $('r-details-hint').textContent = t.hint;
    $('r-details-err').textContent = t.error;
  }
  form.querySelectorAll('input[name="type"]').forEach(r => r.addEventListener('change', applyType));

  /* ---------- Validation ---------- */

  const REQUIRED = [['r-surname', 'r-surname-err'], ['r-cemetery', 'r-cemetery-err'], ['r-details', 'r-details-err']];

  function check(input, error) {
    const ok = input.value.trim() !== '';
    input.setAttribute('aria-invalid', String(!ok));
    $(error).hidden = ok;
    return ok;
  }
  for (const [id, err] of REQUIRED) {
    $(id).addEventListener('input', () => { if ($(id).getAttribute('aria-invalid') === 'true') check($(id), err); });
  }

  /* ---------- Writing the email ---------- */

  const val = name => (f[name].value || '').trim();

  function compose() {
    const t = TEXT[type()];
    const name = [val('given'), val('surname')].filter(Boolean).join(' ');
    const subject = `${t.subject}: ${name}, ${val('cemetery')}${recordUid ? ` (record ${recordUid})` : ''}`;
    // Sections are separated by a blank line; empty optional lines are left out.
    const sections = [
      [`Report: ${type() === 'missing' ? 'A burial that is missing' : 'A correction to a record'}`,
       recordUid && `Record: ${new URL(`records/${recordUid}.html`, location.href).href}`],
      [`Last name: ${val('surname')}`,
       val('given') && `Given name(s): ${val('given')}`,
       val('maiden') && `Maiden name: ${val('maiden')}`,
       `Cemetery: ${val('cemetery')}`,
       val('location') && `Section, row, or stone: ${val('location')}`,
       val('born') && `Born: ${val('born')}`,
       val('died') && `Died: ${val('died')}`],
      [`${t.heading}:`, val('details')],
      ['Where the information comes from:', val('source') || '(not given)'],
      [val('name') && `From: ${val('name')}`, '(Written with the report form on the CemSearch website.)'],
    ];
    const body = sections.map(lines => lines.filter(Boolean).join('\n')).join('\n\n');
    return { subject, body };
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const results = REQUIRED.map(([id, err]) => check($(id), err));
    const firstBad = REQUIRED[results.indexOf(false)];
    if (firstBad) { $(firstBad[0]).focus(); return; }

    const { subject, body } = compose();
    $('report-preview').value = `To: ${ADDRESS}\nSubject: ${subject}\n\n${body}`;
    $('report-done').hidden = false;
    $('report-done').focus();
    location.href = `mailto:${ADDRESS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
  });

  $('report-copy').addEventListener('click', async () => {
    const status = $('report-copy-status');
    const text = $('report-preview').value;
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = 'Copied';
    } catch {
      $('report-preview').select();
      status.textContent = 'Press Ctrl+C (or ⌘C) to copy';
    }
    setTimeout(() => { status.textContent = ''; }, 4000);
  });

  /* ---------- Filling in from a record or cemetery link ---------- */

  const set = (name, value) => { if (value) f[name].value = value; };
  const { fullName, formatDate, plotParts, loadManifest, loadForUid } = window.CemRecords || {};

  async function prefill() {
    if (!loadManifest) return;
    const cemeteries = await loadManifest();
    $('r-cemetery-list').replaceChildren(...cemeteries.slice().sort((a, b) => a.name.localeCompare(b.name, 'en-CA')).map(c =>
      Object.assign(document.createElement('option'), { value: `${c.name} Cemetery` })));

    const uid = params.get('record') || '';
    if (/^[A-Z0-9_]+-[A-Z0-9@_]+-\d+$/i.test(uid)) {
      const { cemetery, records } = await loadForUid(uid);
      const r = records.find(x => x.uid === uid);
      if (!r) return;
      recordUid = uid;
      set('surname', r.surname); set('given', r.given); set('maiden', r.maiden);
      set('cemetery', `${cemetery.name} Cemetery, ${cemetery.location || ''}`.replace(/, $/, ''));
      set('location', plotParts(r).join(', '));
      set('born', formatDate(r.born)); set('died', formatDate(r.died));
      const note = $('report-record');
      const link = Object.assign(document.createElement('a'), { href: `records/${uid}.html`, textContent: fullName(r) });
      note.replaceChildren('Reporting a correction to the record for ', link, ` in ${cemetery.name} Cemetery. Check the details below and change anything that is wrong.`);
      note.hidden = false;
      $('r-details').focus({ preventScroll: true });
      return;
    }

    if (params.get('type') === 'missing') {
      f.type.value = 'missing';
      applyType();
      const c = cemeteries.find(x => x.code === params.get('cemetery'));
      if (c) set('cemetery', `${c.name} Cemetery, ${c.location || ''}`.replace(/, $/, ''));
    }
  }

  applyType();
  prefill().catch(() => { /* the form still works without the suggestions */ });
})();
