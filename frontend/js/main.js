// Mobile navigation toggle
const toggle = document.querySelector('.nav-toggle');
const nav = document.getElementById('primary-nav');
if (toggle && nav) {
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    nav.classList.toggle('is-open', !open);
  });
}

// Footer year
const year = document.getElementById('year');
if (year) year.textContent = new Date().getFullYear();

// Tutorial: highlight the current section in the table of contents
const tocLinks = document.querySelectorAll('.toc a[href^="#"]');
if (tocLinks.length && 'IntersectionObserver' in window) {
  const byId = new Map([...tocLinks].map(a => [a.getAttribute('href').slice(1), a]));
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      tocLinks.forEach(a => a.removeAttribute('aria-current'));
      byId.get(entry.target.id)?.setAttribute('aria-current', 'true');
    });
  }, { rootMargin: '-20% 0px -70% 0px' });
  byId.forEach((_, id) => {
    const el = document.getElementById(id);
    if (el) observer.observe(el);
  });
}

// Email links are assembled here rather than written in the HTML, so the
// address isn't sitting in the page source for spam bots to collect.
document.querySelectorAll('.js-email').forEach(a => {
  const address = `${a.dataset.user}@${a.dataset.domain}`;
  const subject = a.dataset.subject ? `?subject=${encodeURIComponent(a.dataset.subject)}` : '';
  a.href = `mailto:${address}${subject}`;
  a.textContent = address;
});

// "Copy address" buttons beside email links, for people who use webmail
// or whose computer has no email app set up.
document.querySelectorAll('.js-copy-email').forEach(btn => {
  const address = `${btn.dataset.user}@${btn.dataset.domain}`;
  const label = btn.querySelector('span');
  const status = btn.parentElement.querySelector('.copy-status');
  let timer;
  btn.hidden = false;
  btn.addEventListener('click', async () => {
    let msg;
    try {
      await navigator.clipboard.writeText(address);
      label.textContent = 'Copied!';
      msg = `${address} copied to your clipboard.`;
    } catch {
      // No clipboard access (older browser or insecure page): select the
      // address so the visitor can copy it themselves.
      const link = btn.parentElement.querySelector('.js-email');
      const range = document.createRange();
      range.selectNodeContents(link);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      msg = 'Press Ctrl+C (or ⌘C on a Mac) to copy the selected address.';
    }
    if (status) status.textContent = msg;
    clearTimeout(timer);
    timer = setTimeout(() => {
      label.textContent = 'Copy address';
      if (status) status.textContent = '';
    }, 3000);
  });
});

// Donate buttons. Online donations aren't set up yet, so for now every
// Donate button opens a "coming soon" notice. Without JavaScript the links
// go to the "Support the project" section of the About page instead.
// When donations go live, point the links at the donation page and remove this.
(() => {
  const buttons = document.querySelectorAll('.js-donate');
  if (!buttons.length || !window.HTMLDialogElement) return;

  const contact = new URL('contact.html', document.querySelector('.brand')?.href || location.href).href;
  const dialog = document.createElement('dialog');
  dialog.className = 'notice-dialog';
  dialog.setAttribute('aria-labelledby', 'donate-title');
  dialog.innerHTML = `
    <form method="dialog">
      <button class="notice-close" value="close" aria-label="Close">×</button>
      <div class="notice-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/></svg>
      </div>
      <h2 id="donate-title">Donations coming soon</h2>
      <p>Thank you for wanting to support CemSearch! Online donations aren’t set up yet. We’re working on it, so please check back soon.</p>
      <p class="muted">Have a question in the meantime? <a href="${contact}">Contact us</a>.</p>
      <div class="notice-actions"><button class="btn btn-primary" value="close" autofocus>Close</button></div>
    </form>`;
  document.body.append(dialog);
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });   // click outside to close

  buttons.forEach(b => b.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    document.getElementById('primary-nav')?.classList.remove('is-open');   // close the phone menu
    dialog.showModal();
  }));
})();

// Other places that show the current year.
document.querySelectorAll('.js-year').forEach(el => { el.textContent = new Date().getFullYear(); });
