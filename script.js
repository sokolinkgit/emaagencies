/* Profound Clad — storefront behaviour: mobile menu, reveal on scroll,
   category tiles that drive the boutique filters, active nav link, footer year.
   Collection filtering/rendering itself lives in store.js (window.PC). */

/* Mobile menu */
const menu = document.querySelector('.menu-toggle');
const nav = document.querySelector('nav');
if (menu && nav) {
  menu.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    menu.textContent = open ? '×' : '☰';
  });
  nav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    nav.classList.remove('open');
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', 'Open navigation');
    menu.textContent = '☰';
  }));
}

/* Category tiles: set the boutique filter, then scroll to the boutique. */
document.querySelectorAll('[data-shop-filter]').forEach(tile => {
  tile.addEventListener('click', () => {
    const key = tile.getAttribute('data-shop-filter');
    if (window.PC && typeof window.PC.setFilter === 'function' && key) {
      window.PC.setFilter(key);
    }
    const collection = document.getElementById('collection');
    if (collection && typeof collection.scrollIntoView === 'function') collection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

/* Reveal elements as they scroll into view. */
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const revealEls = document.querySelectorAll('.reveal');
if (reduceMotion || !('IntersectionObserver' in window)) {
  revealEls.forEach(el => el.classList.add('inview'));
} else {
  const revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('inview');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  revealEls.forEach(el => revealObserver.observe(el));
}

/* Highlight the nav link for the section currently in view. */
if ('IntersectionObserver' in window && nav) {
  const sectionObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        nav.querySelectorAll('a').forEach(link => {
          const active = link.hash === '#' + entry.target.id;
          link.classList.toggle('active', active);
          if (active) link.setAttribute('aria-current', 'location');
          else link.removeAttribute('aria-current');
        });
      }
    });
  }, { rootMargin: '-15% 0px -55% 0px', threshold: 0 });
  document.querySelectorAll('main section[id]').forEach(section => sectionObserver.observe(section));
}

const yearEl = document.querySelector('#year');
if (yearEl) yearEl.textContent = new Date().getFullYear();

/* Decorative imagery falls back to the boutique logo — never a broken image. */
function useLogoFallback(image) {
  if (image.dataset.logoFallbackApplied) return;
  image.dataset.logoFallbackApplied = 'true';
  image.src = 'assets/profoundclad.jpeg';
  image.alt = 'Profound Clad — Thika Town ladies boutique';
}
['hero-image'].forEach(id => {
  const img = document.getElementById(id);
  if (img) img.addEventListener('error', () => useLogoFallback(img), { once: true });
});

/* Product cards (rendered by store.js): failed photos get a graceful placeholder. */
function showProductPlaceholder(image) {
  if (image.dataset.fallbackApplied) return;
  image.dataset.fallbackApplied = 'true';
  image.src = 'assets/photo-unavailable.svg';
  image.alt = 'Photo coming soon — WhatsApp 0722 583 659 for photos of this piece';
}
document.addEventListener('error', event => {
  const image = event.target;
  if (image instanceof HTMLImageElement && image.closest('#products-grid')) showProductPlaceholder(image);
}, true);
document.querySelectorAll('#products-grid img').forEach(image => {
  if (image.complete && image.naturalWidth === 0) showProductPlaceholder(image);
});
