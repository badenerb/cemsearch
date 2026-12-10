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

// Other places that show the current year.
document.querySelectorAll('.js-year').forEach(el => { el.textContent = new Date().getFullYear(); });
