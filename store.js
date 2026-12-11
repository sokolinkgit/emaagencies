/* ==========================================================================
   EMA Agencies — catalogue store
   Renders the collection from Supabase (via RPCs) and falls back to the
   bundled seed catalogue whenever the network or the database is unavailable.
   No build step, no external libraries: plain fetch against PostgREST.
   ========================================================================== */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://egwzpwjsvzadfpuybwui.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_WNE4J_MKPa_kf6tlN2S7cw_bzxtKJGe';
  var TOKEN_KEY = 'ema_admin_token';
  var WHATSAPP = 'https://wa.me/254721634476?text=';
  var FITS = ['fit-top', 'fit-center', 'fit-contain', 'fit-crop-screenshot'];
  var FILTERS = [
    { key: 'scrubs', label: 'Medical wear', categoryLabel: 'MEDICAL WEAR & UNIFORMS' },
    { key: 'coats', label: 'Lab coats', categoryLabel: 'LAB COATS & DUSTCOATS' },
    { key: 'ppe', label: 'PPE', categoryLabel: 'PPE & PROTECTIVE WEAR' },
    { key: 'footwear', label: 'Footwear', categoryLabel: 'MEDICAL FOOTWEAR' },
    { key: 'school', label: 'School uniforms', categoryLabel: 'SCHOOL UNIFORMS' },
    { key: 'graduation', label: 'Graduation sashes', categoryLabel: 'GRADUATION SASHES & STOLES' }
  ];
  var WHATSAPP_ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8.5 8.5 0 0 1-12.8 7.4L3 20l1.1-4.2A8.5 8.5 0 1 1 20 11.5Z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 7c-2 2 2 7 5 8 3 1 4-2 2-3l-1-1-1 2c-2-1-3-2-4-4l1-1z" fill="currentColor"/></svg>';

  var seed = Array.isArray(window.EMA_SEED_PRODUCTS) ? window.EMA_SEED_PRODUCTS : [];
  var products = seed.map(normalize);
  var token = readToken();
  var live = false;
  var currentFilter = 'all';
  var listeners = {};
  var grid = document.getElementById('products-grid');
  var countTarget = document.getElementById('product-count');
  var emptyTarget = document.getElementById('collection-empty');

  /* ------------------------------------------------------------------ utils */
  function readToken() {
    try { return window.sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }

  function on(event, handler) {
    (listeners[event] || (listeners[event] = [])).push(handler);
    return function off() {
      listeners[event] = (listeners[event] || []).filter(function (fn) { return fn !== handler; });
    };
  }

  function emit(event, payload) {
    (listeners[event] || []).slice().forEach(function (fn) {
      try { fn(payload); } catch (err) { console.error(err); }
    });
  }

  function normalize(product, index) {
    var category = product.category;
    if (typeof category === 'string') category = category.split(/\s+/);
    if (!Array.isArray(category)) category = [];
    var sortOrder = Number(product.sort_order);
    return {
      id: product.id || null,
      code: String(product.code || '').trim(),
      name: String(product.name || '').trim(),
      description: String(product.description || ''),
      category: category.filter(Boolean).map(String),
      category_label: String(product.category_label || ''),
      tag: String(product.tag || ''),
      image_url: String(product.image_url || ''),
      image_fit: FITS.indexOf(product.image_fit) > -1 ? product.image_fit : 'fit-top',
      note: String(product.note || 'Sizes & availability on request'),
      sort_order: isFinite(sortOrder) ? sortOrder : (index + 1) * 10,
      is_active: product.is_active !== false
    };
  }

  /* ------------------------------------------------------------- rest client */
  function rpc(fn, args, options) {
    var controller = new AbortController();
    var timeout = window.setTimeout(function () { controller.abort(); }, (options && options.timeout) || 15000);
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'apikey': SUPABASE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_KEY
      },
      body: JSON.stringify(args || {}),
      signal: controller.signal
    }).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
        if (!response.ok) {
          var message = (data && (data.message || data.error_description || data.hint)) ||
            ('The catalogue server returned an error (' + response.status + ').');
          throw new Error(message);
        }
        return data;
      });
    }).catch(function (error) {
      if (error && error.name === 'AbortError') {
        throw new Error('The catalogue server did not respond. Check your connection and try again.');
      }
      if (error && (error.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(error.message || ''))) {
        throw new Error('Can’t reach the catalogue server. Check your connection and try again.');
      }
      throw error;
    }).finally(function () {
      window.clearTimeout(timeout);
    });
  }

  /* -------------------------------------------------------------- data load */
  function load() {
    return rpc('list_products', { p_token: token || null }).then(function (data) {
      if (!Array.isArray(data)) throw new Error('Unexpected catalogue response.');
      products = data.map(normalize);
      live = true;
      render();
      emit('loaded', { live: true });
      return products;
    }).catch(function (error) {
      live = false;
      if (!products.length) products = seed.map(normalize);
      render();
      emit('loaded', { live: false, error: error });
      return products;
    });
  }

  /* -------------------------------------------------------------- rendering */
  function quoteUrl(product) {
    var message = 'Hi EMA Agencies! I would like to request a quote for ' + product.name +
      ' (' + product.code + '). Please share available sizes/colours, branding options and delivery details.' +
      ' My size: __. Quantity: __. Delivery location: __.';
    return WHATSAPP + encodeURIComponent(message);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function buildCard(product) {
    var article = el('article', 'product');
    article.dataset.category = product.category.join(' ');
    if (!product.is_active) article.classList.add('is-admin-hidden');

    var imageLink = el('a', 'product-image ' + product.image_fit);
    imageLink.href = quoteUrl(product);
    imageLink.target = '_blank';
    imageLink.rel = 'noopener';
    imageLink.setAttribute('aria-label', 'Request quote for ' + product.name);

    if (product.tag) imageLink.appendChild(el('span', 'product-tag', product.tag));

    var img = document.createElement('img');
    img.src = product.image_url || 'assets/photo-unavailable.svg';
    img.alt = product.name + ' — EMA Agencies';
    img.loading = 'lazy';
    imageLink.appendChild(img);
    imageLink.appendChild(el('span', 'product-arrow', '↗'));

    var info = el('div', 'product-info');
    info.appendChild(el('div', 'product-category', product.category_label || ''));
    info.appendChild(el('h3', '', product.name));
    info.appendChild(el('p', '', product.description));

    var bottom = el('div', 'product-bottom');
    var order = el('a', 'product-order');
    order.href = quoteUrl(product);
    order.target = '_blank';
    order.rel = 'noopener';
    order.setAttribute('aria-label', 'Request quote for ' + product.name);
    order.innerHTML = WHATSAPP_ICON;
    order.appendChild(document.createTextNode('Request Quote'));
    order.appendChild(el('span', '', '↗'));
    bottom.appendChild(order);
    info.appendChild(bottom);

    info.appendChild(el('span', 'product-code', product.code + ' · ' + product.note));

    if (!product.is_active) {
      info.appendChild(el('span', 'product-visibility', 'Hidden from visitors'));
    }

    if (isAdmin() && product.id) {
      var admin = el('div', 'product-admin');
      var edit = el('button', 'admin-btn', 'Edit');
      edit.type = 'button';
      edit.dataset.adminEdit = product.id;
      edit.setAttribute('aria-label', 'Edit ' + product.name);
      var remove = el('button', 'admin-btn danger', 'Delete');
      remove.type = 'button';
      remove.dataset.adminDelete = product.id;
      remove.setAttribute('aria-label', 'Delete ' + product.name);
      admin.append(edit, remove);
      info.appendChild(admin);
    }

    article.append(imageLink, info);
    return article;
  }

  function render() {
    if (!grid) return;
    var isAdminView = isAdmin();
    var visible = products.filter(function (product) {
      if (!product.is_active && !isAdminView) return false;
      return currentFilter === 'all' || product.category.indexOf(currentFilter) > -1;
    });

    var fragment = document.createDocumentFragment();
    visible.forEach(function (product) { fragment.appendChild(buildCard(product)); });
    grid.replaceChildren(fragment);

    if (emptyTarget) {
      emptyTarget.hidden = visible.length > 0;
      if (!visible.length) {
        emptyTarget.textContent = isAdminView
          ? 'No products here yet. Use “Add product” to create one.'
          : 'No products in this category right now. Please check back soon.';
      }
    }

    var counted = isAdminView ? products.length : products.filter(function (p) { return p.is_active; }).length;
    document.querySelectorAll('[data-filter]').forEach(function (button) {
      var key = button.dataset.filter;
      var total = key === 'all' ? counted : products.filter(function (p) {
        return (p.is_active || isAdminView) && p.category.indexOf(key) > -1;
      }).length;
      var badge = button.querySelector('span');
      if (badge) badge.textContent = total;
      var selected = key === currentFilter;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });

    if (countTarget) {
      var shown = visible.length;
      countTarget.textContent = 'SHOWING ' + shown + ' ' + (shown === 1 ? 'PRODUCT' : 'PRODUCTS');
    }

    document.body.classList.toggle('is-admin', isAdminView);
    emit('rendered', { shown: visible.length });
  }

  /* --------------------------------------------------------------- controls */
  document.querySelectorAll('[data-filter]').forEach(function (button) {
    button.addEventListener('click', function () {
      currentFilter = button.dataset.filter || 'all';
      render();
    });
  });

  if (grid) {
    grid.addEventListener('click', function (event) {
      var edit = event.target.closest('[data-admin-edit]');
      if (edit) {
        event.preventDefault();
        emit('edit-product', edit.getAttribute('data-admin-edit'));
        return;
      }
      var remove = event.target.closest('[data-admin-delete]');
      if (remove) {
        event.preventDefault();
        emit('delete-product', remove.getAttribute('data-admin-delete'));
      }
    });
  }

  /* ------------------------------------------------------------------- toast */
  var toastTimer = null;
  function toast(message, tone) {
    var node = document.getElementById('admin-toast');
    if (!node) return;
    node.textContent = message;
    node.dataset.tone = tone || 'info';
    node.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { node.classList.remove('visible'); }, 4200);
  }

  /* ------------------------------------------------------------------ public */
  window.EMA = {
    rpc: rpc,
    load: load,
    render: render,
    normalize: normalize,
    on: on,
    emit: emit,
    toast: toast,
    quoteUrl: quoteUrl,
    FILTERS: FILTERS,
    getProducts: function () { return products.slice(); },
    getFilter: function () { return currentFilter; },
    isAdmin: isAdmin,
    isLive: function () { return live; },
    getToken: function () { return token; },
    setToken: function (value) {
      token = value || '';
      try {
        if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
        else window.sessionStorage.removeItem(TOKEN_KEY);
      } catch (e) { /* private mode */ }
      emit('auth', { signedIn: !!token });
      return token;
    },
    clearToken: function () { return window.EMA.setToken(''); }
  };

  function isAdmin() { return !!token; }

  render();
  // First paint uses the bundled catalogue; then the live database takes over.
  load();
})();
