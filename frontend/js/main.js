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

/* Flowers among the headstones along the bottom of every dark banner.
 *
 * The headstone row is a repeating background (styles.css, .hero::after and
 * .page-banner::after: a 240 x 70 tile shown 480px wide on the homepage and
 * 330 x 48 on other pages, centred). This draws a matching layer of flower
 * silhouettes at the stones' feet and in the gaps between them, as an inline
 * SVG so each flower can bend from its base. On computers a breeze passes
 * through every few seconds, left to right; on phones and tablets, and for
 * anyone who asks their device for less motion, the flowers stand still
 * (styles.css, .banner-flowers).
 */
(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  // In tile units (the tile is 240 wide; the ground is at y = 52):
  // x, height, lean, kind (d = daisy, t = trillium, b = bud) and sway size.
  const PLANTS = [
    [5, 11, -1, 'd', 1.0], [22, 7, 1, 'b', 0.7], [37, 13, 1.5, 't', 1.1], [44, 9, -1, 'd', 0.9],
    [63, 6, 0, 'b', 0.6], [83, 12, -1.5, 'd', 1.0], [88, 8, 1, 'b', 0.8], [117, 10, 1, 't', 1.0],
    [125, 14, -1, 'd', 1.2], [141, 7, 0.5, 'b', 0.7], [161, 11, 1.5, 'd', 1.0], [197, 13, -1, 't', 1.1],
    [218, 6, 0, 'b', 0.6], [236, 10, 1, 'd', 0.9],
  ];
  const GUST_CROSSING = 2.4;   // seconds for the breeze to cross the banner

  const el = (name, attrs) => {
    const n = document.createElementNS(SVG, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };

  // One flower, base at (x, ground), in pixels; s = pixels per unit of size.
  function flower(x, ground, s, [, h, lean, kind, amp], delay) {
    const g = el('g', { class: 'bf-flower' });
    g.style.transformOrigin = `${x}px ${ground}px`;
    g.style.setProperty('--amp', amp);
    g.style.animationDelay = `${delay.toFixed(2)}s`;
    const top = [x + lean * s, ground - h * s];
    g.append(el('path', {
      class: 'bf-stem', d: `M${x} ${ground}Q${x + lean * s * 0.2} ${ground - h * s * 0.55} ${top[0]} ${top[1]}`,
    }));
    // A leaf partway up.
    const ly = ground - h * s * 0.35, side = lean >= 0 ? -1 : 1;
    g.append(el('path', {
      class: 'bf-leaf',
      d: `M${x} ${ly}q${side * 3 * s} ${-1.5 * s} ${side * 4 * s} ${-3.5 * s}q${-side * 3 * s} ${0.2 * s} ${-side * 4 * s} ${3.5 * s}z`,
    }));
    const [cx, cy] = top;
    if (kind === 'b') {
      g.append(el('ellipse', { class: 'bf-bloom', cx, cy, rx: 1.3 * s, ry: 2 * s }));
    } else if (kind === 't') {
      // Trillium: three broad petals.
      for (const a of [-90, 30, 150]) {
        g.append(el('ellipse', {
          class: 'bf-bloom', cx, cy: cy - 2.2 * s, rx: 1.5 * s, ry: 2.4 * s,
          transform: `rotate(${a + 90} ${cx} ${cy})`,
        }));
      }
    } else {
      for (let a = 0; a < 360; a += 60) {
        g.append(el('ellipse', {
          class: 'bf-bloom', cx, cy: cy - 1.6 * s, rx: 1.1 * s, ry: 1.7 * s, transform: `rotate(${a} ${cx} ${cy})`,
        }));
      }
      g.append(el('circle', { class: 'bf-heart', cx, cy, r: 0.8 * s }));
    }
    return g;
  }

  function draw(banner) {
    const hero = banner.classList.contains('hero');
    const tileW = hero ? 480 : 330, height = hero ? 70 : 48;
    const width = banner.clientWidth;
    // Tiles stretch sideways (tileW / 240) more than up (height / 70);
    // flowers are placed with the first and sized with the second, so they
    // keep their shape.
    const sx = tileW / 240, size = 1.8 * height / 70, ground = 52 * height / 70;
    const svg = el('svg', {
      class: 'banner-flowers', width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true', focusable: 'false',
    });
    // The background tiles are centred ("bottom" = centre bottom).
    const origin = width / 2 - tileW / 2;
    for (let k = Math.floor(-origin / tileW) - 1; origin + k * tileW < width; k++) {
      for (const p of PLANTS) {
        const x = origin + k * tileW + p[0] * sx;
        if (x < -10 || x > width + 10) continue;
        svg.append(flower(x, ground, size, p, (x / width) * GUST_CROSSING));
      }
    }
    banner.querySelector(':scope > .banner-flowers')?.remove();
    banner.append(svg);
  }

  const banners = [...document.querySelectorAll('.hero, .page-banner')];
  if (!banners.length) return;
  const drawAll = () => banners.forEach(draw);
  drawAll();
  let lastWidth = innerWidth, pending = 0;
  addEventListener('resize', () => {
    if (innerWidth === lastWidth) return;   // phones fire resize when the address bar moves
    lastWidth = innerWidth;
    clearTimeout(pending);
    pending = setTimeout(drawAll, 200);
  });
})();
