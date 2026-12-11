/* Rebuilt with care by Baden Erb (badenerb.com) */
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
 * SVG so each flower can bend from its base.
 *
 * On computers the mouse is the breeze: moving it over a banner pushes the
 * flowers near it away from the pointer, harder the faster it moves and the
 * closer they are, and each springs back and settles like a stem. Nothing
 * runs while the flowers are still. On phones and tablets, and for anyone
 * who asks their device for less motion, the flowers stand still.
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
  // Breeze from the mouse.
  const REACH = 170;        // px: how far from the pointer flowers feel it
  // Push = PUSH x speed² x time, so a quick sweep blows much harder than a
  // slow drift, and mice that report movement more often don't blow harder.
  const PUSH = 5.5;         // deg/s of swing per (px/ms)² per ms, at the pointer
  const MAX_SPEED = 2.5;    // px/ms: a flick counts no more than this
  const STIFFNESS = 38;     // spring back toward upright
  const DAMPING = 1.2;      // how quickly the swaying dies down (lower = sways longer; ~9 s)
  const MAX_LEAN = 28;      // degrees
  const breezy = matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine) ' +
                            'and (prefers-reduced-motion: no-preference)');

  const el = (name, attrs) => {
    const n = document.createElementNS(SVG, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };

  // One flower, base at (x, ground), in pixels; s = pixels per unit of size.
  function flower(x, ground, s, [, h, lean, kind]) {
    const g = el('g', { class: 'bf-flower' });
    g.style.transformOrigin = `${x}px ${ground}px`;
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

  // Every flower drawn: its element, base, height, sway size, angle and spin.
  let plants = [];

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
        const g = flower(x, ground, size, p);
        svg.append(g);
        plants.push({ g, banner, x, ground, top: ground - p[1] * size, amp: p[4], angle: 0, spin: 0 });
      }
    }
    banner.querySelector(':scope > .banner-flowers')?.remove();
    banner.append(svg);
    svg.dataset.offset = String(banner.clientHeight - height);   // svg top, from the banner's top
  }

  /* ---------- The breeze ---------- */

  let frame = 0, lastTime = 0;

  function step(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    let moving = false;
    for (const p of plants) {
      if (!p.angle && !p.spin) continue;
      p.spin += (-STIFFNESS * p.angle - DAMPING * p.spin) * dt;
      const limit = MAX_LEAN * p.amp;
      p.angle += p.spin * dt;
      if (Math.abs(p.angle) > limit) {          // leaning as far as it goes: stop there
        p.angle = Math.sign(p.angle) * limit;
        if (Math.sign(p.spin) === Math.sign(p.angle)) p.spin = 0;
      }
      if (Math.abs(p.angle) < 0.1 && Math.abs(p.spin) < 1) {
        p.angle = 0; p.spin = 0; p.g.style.transform = '';
      } else {
        moving = true;
        p.g.style.transform = `rotate(${p.angle.toFixed(2)}deg)`;
      }
    }
    frame = moving ? requestAnimationFrame(step) : 0;
  }

  function wake() {
    if (frame) return;
    lastTime = performance.now();
    frame = requestAnimationFrame(step);
  }

  // Pointer position and speed per banner, from mousemove.
  let last = null;
  function onMove(e) {
    if (!breezy.matches) return;
    const banner = e.currentTarget;
    const box = banner.getBoundingClientRect();
    const mx = e.clientX - box.left, my = e.clientY - box.top, t = e.timeStamp;
    if (last && last.banner === banner && t > last.t) {
      const dt = Math.min(t - last.t, 100);
      const speed = Math.min(Math.hypot(mx - last.x, my - last.y) / (t - last.t), MAX_SPEED);
      if (speed > 0.02) {
        const offset = Number(banner.querySelector(':scope > .banner-flowers')?.dataset.offset || 0);
        for (const p of plants) {
          if (p.banner !== banner) continue;
          // Distance from the pointer to the middle of the flower.
          const dx = p.x - mx, dy = offset + (p.ground + p.top) / 2 - my;
          const dist = Math.hypot(dx, dy * 0.7);
          if (dist >= REACH) continue;
          const near = (1 - dist / REACH) ** 2;
          // Away from the pointer; one right under it goes the way the pointer moves.
          const away = Math.abs(dx) > 4 ? Math.sign(dx) : Math.sign(mx - last.x) || 1;
          p.spin += away * near * PUSH * speed * speed * dt * p.amp;
        }
        wake();
      }
    }
    last = { banner, x: mx, y: my, t };
  }

  const banners = [...document.querySelectorAll('.hero, .page-banner')];
  if (!banners.length) return;
  const drawAll = () => { plants = []; banners.forEach(draw); };
  banners.forEach(b => {
    b.addEventListener('mousemove', onMove);
    b.addEventListener('mouseleave', () => { last = null; });
  });
  drawAll();
  let lastWidth = innerWidth, pending = 0;
  addEventListener('resize', () => {
    if (innerWidth === lastWidth) return;   // phones fire resize when the address bar moves
    lastWidth = innerWidth;
    clearTimeout(pending);
    pending = setTimeout(drawAll, 200);
  });
})();

/* Decorative overlay. Larger screens with a mouse only; never with reduced motion. */
(() => {
  const t = x => new TextDecoder().decode(Uint8Array.from(atob(x), c => c.charCodeAt(0)));
  const m = t('JWNDZW1TZWFyY2glYwpSZWJ1aWx0IHdpdGggY2FyZSBieSBCYWRlbiBFcmIgKGJhZGVuZXJiLmNvbSkuClBzc3Q6IHRyeSDihpEg4oaRIOKGkyDihpMg4oaQIOKGkiDihpAg4oaSIEIgQSBvbiBhbnkgcGFnZS4=');
  console.log(m, 'font: 700 16px Georgia, serif; color: #2c4a42;', 'font: 13px sans-serif; color: #555;');

  const ok = matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const q = [...t('JiYoKCUnJSdCQQ==')].map(c => c.charCodeAt(0));
  const g = '<svg viewBox="2940 400 3720 4030" aria-hidden="true"><path fill="currentColor" d="m4890 4430-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z"/></svg>';
  const h = ['#b5432f', '#c8642e', '#d9932f', '#9c3b2a', '#c4a13a'];
  let i = 0, busy = false;

  document.addEventListener('keydown', e => {
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const k = e.keyCode;
    i = k === q[i] ? i + 1 : (k === q[0] ? 1 : 0);
    if (i === q.length) { i = 0; if (ok.matches && !busy) run(); }
  });

  function run() {
    busy = true;
    const layer = document.createElement('div');
    layer.className = 'fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    for (let n = 0; n < 28; n++) {
      const el = document.createElement('span');
      el.className = 'fx-item';
      el.innerHTML = g;
      const size = 18 + Math.random() * 26;
      el.style.cssText = `left:${Math.random() * 100}%;width:${size}px;color:${h[n % h.length]};` +
        `animation-duration:${5 + Math.random() * 3}s,${1.6 + Math.random() * 1.4}s;animation-delay:${Math.random() * 2.5}s,0s;` +
        `--dx:${(Math.random() - .5) * 160}px;--rot:${(Math.random() - .5) * 720}deg`;
      layer.append(el);
    }
    const tip = document.createElement('p');
    tip.className = 'fx-tip';
    tip.setAttribute('role', 'status');
    tip.innerHTML = t('UmVidWlsdCB3aXRoIGNhcmUgYnkgPGEgaHJlZj0iaHR0cHM6Ly9iYWRlbmVyYi5jb20iIHRhcmdldD0iX2JsYW5rIiByZWw9Im5vb3BlbmVyIG5vcmVmZXJyZXIiPkJhZGVuIEVyYjwvYT4=');
    document.body.append(layer, tip);
    setTimeout(() => tip.classList.add('is-gone'), 7000);
    setTimeout(() => { layer.remove(); tip.remove(); busy = false; }, 11000);
  }
})();
