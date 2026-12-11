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

// Other places that show the current year.
document.querySelectorAll('.js-year').forEach(el => { el.textContent = new Date().getFullYear(); });
