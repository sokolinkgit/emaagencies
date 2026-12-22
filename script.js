/* Profound Clad: phone menu, footer year and Christmas lights. */
(() => {
  'use strict';

  const root = document.documentElement;
  const nav = document.getElementById('site-nav');
  const toggle = document.querySelector('.menu-toggle');
  const header = document.querySelector('.site-header');

  function setMenu(open) {
    // The pink bar above the header scrolls away, so measure where the menu starts.
    nav.style.setProperty('--nav-top', `${Math.round(header.getBoundingClientRect().bottom)}px`);
    root.classList.toggle('menu-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('.menu-label').textContent = open ? 'Close' : 'Menu';
  }

  toggle.addEventListener('click', () => setMenu(!root.classList.contains('menu-open')));
  nav.addEventListener('click', event => { if (event.target.closest('a, button')) setMenu(false); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !root.classList.contains('menu-open')) return;
    setMenu(false);
    toggle.focus();
  });
  window.matchMedia('(min-width: 961px)').addEventListener('change', () => setMenu(false));

  const today = new Date();
  document.getElementById('year').textContent = today.getFullYear();

  // Lights go up on 1 December and come down after 6 January, every year.
  const month = today.getMonth();
  root.classList.toggle('is-christmas', month === 11 || (month === 0 && today.getDate() <= 6));
})();
