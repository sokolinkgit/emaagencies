/* ==========================================================================
   Profound Clad: loads products from Supabase and draws the shop.
   No build step and no libraries. admin.js uses window.ProfoundClad (bottom).
   ========================================================================== */
(() => {
  'use strict';

  // The publishable key is meant to be public. It can only call the pc_*
  // functions in supabase/schema.sql, and every change needs an admin session.
  const SUPABASE_URL = 'https://egwzpwjsvzadfpuybwui.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_WNE4J_MKPa_kf6tlN2S7cw_bzxtKJGe';
  const WHATSAPP = 'https://wa.me/254722583659';
  const TOKEN_KEY = 'pc_admin_token';
  const NO_PHOTO = 'assets/photo-unavailable.svg';

  const CATEGORIES = {
    clothes: { label: 'Clothes', onTheWay: 'New clothes are on the way' },
    bags: { label: 'Bags', onTheWay: 'New bags are on the way' },
    jewellery: { label: 'Jewellery', onTheWay: 'New jewellery is on the way' },
    shoes: { label: 'Shoes', onTheWay: 'New shoes are on the way' }
  };

  const $ = id => document.getElementById(id);
  const shop = $('shop');
  const grid = $('products-grid');
  const filters = $('filters');
  const note = $('shop-note');
  const itemDialog = $('item-dialog');

  let products = [];
  let status = 'loading';                 // loading, ready or error
  let filter = 'all';
  let token = readToken();
  let loads = 0;

  /* ------------------------------------------------------------- Supabase */
  class ShopError extends Error {
    constructor(message, kind) { super(message); this.kind = kind; }
  }

  async function request(path, body, headers, timeout) {
    let response, text;
    try {
      response = await fetch(SUPABASE_URL + path, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, ...headers },
        body,
        signal: AbortSignal.timeout ? AbortSignal.timeout(timeout) : undefined
      });
      text = await response.text();
    } catch {
      throw new ShopError('No connection. Check your internet and try again.', 'offline');
    }

    let data;
    try { data = JSON.parse(text); } catch { /* not JSON: reported below */ }
    if (response.ok && data !== undefined) return data;

    if (data?.code === '28000') throw new ShopError(data.message, 'session');
    if (data?.code === 'PGRST202' || data?.code === '42883') {
      throw new ShopError('The shop database is not set up yet. Run supabase/schema.sql in the Supabase SQL Editor, then try again.', 'setup');
    }
    throw new ShopError(data?.message || `The shop server had a problem (${response.status}). Try again in a minute.`, 'server');
  }

  const rpc = (name, args) =>
    request('/rest/v1/rpc/' + name, JSON.stringify(args), { 'Content-Type': 'application/json' }, 20000);

  // Uploads a JPEG and returns its public address. See part 6 of schema.sql.
  async function uploadPhoto(blob) {
    const ticket = await rpc('pc_admin_photo_ticket', { p_token: token || null });
    const form = new FormData();
    form.append('cacheControl', '31536000');
    form.append('', blob, 'photo.jpg');
    const file = `${ticket.bucket}/${ticket.path}`;
    try {
      await request('/storage/v1/object/' + file, form, { 'x-upsert': 'false' }, 90000);
    } catch (error) {
      if (error.kind === 'offline') throw error;
      throw new ShopError(`The photo could not be uploaded (${error.message}). Try again, or use a photo link instead.`, 'server');
    }
    return `${SUPABASE_URL}/storage/v1/object/public/${file}`;
  }

  async function load() {
    const run = ++loads;
    try {
      const list = await rpc('pc_list_products', { p_token: token || null });
      if (run !== loads) return;          // a newer load has started
      products = list;
      status = 'ready';
    } catch (error) {
      if (run !== loads) return;
      console.warn('Shop:', error.message);
      // Before the database is set up the shop is simply empty.
      if (error.kind === 'setup') status = 'ready';
      else if (!products.length) status = 'error';
    }
    render();
    syncItem();
  }

  /* -------------------------------------------------------------- helpers */
  function readToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
  }

  // Signs this tab in (with a token) or out (without one).
  function setToken(value) {
    token = value || '';
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch { /* private browsing: signed in until the page is closed */ }
    render();
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', '#i-' + name);
    svg.append(use);
    return svg;
  }

  const priceText = product => product.price_kes ? 'KSh ' + product.price_kes.toLocaleString('en-KE') : 'Ask for the price';
  const itemHash = product => '#' + product.code;
  const chatUrl = message => `${WHATSAPP}?text=${encodeURIComponent(message)}`;

  function orderUrl(product) {
    return chatUrl([
      'Hi Profound Clad! I’d like to order:',
      `${product.name} (${product.code})`,
      product.price_kes ? priceText(product) : 'What is the price?',
      location.origin + location.pathname + itemHash(product),
      product.sizes && 'My size: '
    ].filter(Boolean).join('\n'));
  }

  function setPhoto(img, url) {
    img.onerror = () => { img.onerror = null; img.src = NO_PHOTO; };
    img.src = /^(https?:\/\/|assets\/)/i.test(url) ? url : NO_PHOTO;
  }

  /* ---------------------------------------------------------- the shop */
  const visible = () => products.filter(product => product.is_active || token);

  function render() {
    const all = visible();
    const shown = all.filter(product => filter === 'all' || product.category === filter);
    const state = status === 'loading' ? 'loading'
      : all.length ? (shown.length ? 'products' : 'none')
      : status === 'error' ? 'error' : 'empty';

    document.documentElement.classList.toggle('is-admin', Boolean(token));
    shop.dataset.state = state;
    renderFilters(all);

    if (state === 'loading') grid.replaceChildren(...Array.from({ length: 4 }, () => el('div', 'skeleton')));
    else grid.replaceChildren(...shown.map(card));

    $('shop-empty').hidden = state !== 'empty';
    $('shop-empty').querySelector('h2').textContent = token ? 'Your shop is empty'
      : CATEGORIES[filter]?.onTheWay || 'New pieces are on the way';

    note.hidden = state !== 'none' && state !== 'error';
    if (state === 'none') {
      fillNote(`No ${CATEGORIES[filter].label.toLowerCase()} on the site yet`,
        'WhatsApp us on 0722 583 659 to ask what’s in the boutique, or see everything else.', 'See everything');
    } else if (state === 'error') {
      fillNote('The shop didn’t load', 'Check your internet and try again, or WhatsApp us on 0722 583 659.', 'Try again');
    }

    $('shop-status').textContent = {
      loading: 'Loading the shop', products: `${shown.length} ${shown.length === 1 ? 'product' : 'products'}`,
      none: '', error: 'The shop did not load', empty: 'No products yet'
    }[state];
  }

  function fillNote(title, text, action) {
    note.querySelector('h3').textContent = title;
    note.querySelector('p').textContent = text;
    $('shop-note-action').textContent = action;
  }

  function renderFilters(all) {
    filters.hidden = !all.length;
    if (!filters.children.length) {
      for (const [key, label] of [['all', 'All'], ...Object.entries(CATEGORIES).map(([key, category]) => [key, category.label])]) {
        const button = el('button', '', label);
        button.type = 'button';
        button.dataset.filter = key;
        button.append(' ', el('span'));
        filters.append(button);
      }
    }
    for (const button of filters.children) {
      const key = button.dataset.filter;
      button.setAttribute('aria-pressed', String(key === filter));
      button.querySelector('span').textContent = key === 'all' ? all.length : all.filter(product => product.category === key).length;
    }
    for (const link of document.querySelectorAll('.site-nav [data-shop]')) {
      if (link.dataset.shop === filter) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  }

  function setFilter(key) {
    filter = CATEGORIES[key] ? key : 'all';
    render();
  }

  function card(product) {
    const article = el('article', product.is_active ? 'card' : 'card card-hidden');

    const photo = el('a', `card-photo fit-${product.image_fit}`);
    photo.href = itemHash(product);
    photo.dataset.item = '';
    photo.tabIndex = -1;                  // the name below is the same link
    photo.setAttribute('aria-hidden', 'true');
    const img = el('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    setPhoto(img, product.image_url);
    photo.append(img);
    if (product.tag) photo.append(el('span', 'tag', product.tag));

    const name = el('h3');
    const link = el('a', '', product.name);
    link.href = itemHash(product);
    link.dataset.item = '';
    name.append(link);

    article.append(photo, name, el('p', 'card-price', priceText(product)));
    if (product.sizes) article.append(el('p', 'card-sizes', product.sizes));
    article.append(token ? adminButtons(product) : orderButton(product));
    return article;
  }

  function orderButton(product) {
    const foot = el('div', 'card-foot');
    const order = el('a', 'button button-black');
    order.href = orderUrl(product);
    order.target = '_blank';
    order.rel = 'noopener';
    order.setAttribute('aria-label', `Order ${product.name} on WhatsApp`);
    const label = el('span', '', 'Order');
    label.append(el('span', 'wide', ' on WhatsApp'));
    order.append(icon('whatsapp'), label);
    foot.append(order);
    return foot;
  }

  function adminButtons(product) {
    const foot = el('div', 'card-foot card-admin');
    for (const [action, label, style] of [['edit', 'Edit', 'button-black'], ['delete', 'Delete', 'button-outline']]) {
      const button = el('button', 'button ' + style, label);
      button.type = 'button';
      button.dataset[action] = product.id;
      button.setAttribute('aria-label', `${label} ${product.name}`);
      foot.append(button);
    }
    return foot;
  }

  /* -------------------------------------------------- one product, up close
     Each product has its own address (#PC-001), so it can be shared, and the
     phone's back button closes the view instead of leaving the site. */
  let openedHere = false;

  const itemFromUrl = () => {
    const code = location.hash.slice(1).toUpperCase();
    return code && visible().find(product => product.code.toUpperCase() === code);
  };

  function syncItem() {
    const product = itemFromUrl();
    if (!product) {
      if (itemDialog.open) itemDialog.close();
      return;
    }
    const tag = $('item-tag');
    tag.textContent = product.tag;
    tag.hidden = !product.tag;
    $('item-name').textContent = product.name;
    $('item-price').textContent = priceText(product);
    $('item-description').textContent = product.description;
    $('item-sizes').textContent = product.sizes;
    $('item-sizes-row').hidden = !product.sizes;
    $('item-code').textContent = product.code;
    $('item-order').href = orderUrl(product);
    const img = $('item-photo');
    img.parentElement.className = `item-photo fit-${product.image_fit}`;
    img.alt = product.name;
    setPhoto(img, product.image_url);
    if (!itemDialog.open) itemDialog.showModal();
    itemDialog.scrollTop = 0;
  }

  itemDialog.addEventListener('close', () => {
    if (itemFromUrl()) {
      if (openedHere) history.back();
      else history.replaceState(null, '', location.pathname + location.search);
    }
    openedHere = false;
  });
  window.addEventListener('hashchange', syncItem);

  /* --------------------------------------------------------------- clicks */
  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    const category = target?.closest('[data-shop]');
    const button = target?.closest('[data-filter]');
    if (category) setFilter(category.dataset.shop);
    if (button) setFilter(button.dataset.filter);
    if (target?.closest('[data-item]')) openedHere = true;
  });

  $('shop-note-action').addEventListener('click', () => {
    if (status !== 'error') return setFilter('all');
    status = 'loading';
    render();
    load();
  });

  for (const link of document.querySelectorAll('[data-whatsapp]')) {
    link.href = chatUrl('Hi Profound Clad! What’s new in the boutique?');
  }

  /* ---------------------------------------------------------------- start */
  window.ProfoundClad = {
    rpc, uploadPhoto, load, setToken, setFilter, setPhoto,
    getToken: () => token,
    getProduct: id => products.find(product => product.id === id)
  };
  render();
  load();
})();
