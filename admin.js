/* ==========================================================================
   EMA Agencies — admin mode
   Password-only sign in. Once signed in the site looks exactly like the
   public storefront, with add / edit / delete controls on the collection
   and a floating "log out" pill.
   ========================================================================== */
(function () {
  'use strict';

  var EMA = window.EMA;
  if (!EMA) return;

  var adminOpen = document.getElementById('admin-open');
  var adminBar = document.getElementById('admin-bar');
  var logoutBtn = document.getElementById('admin-logout');
  var addBtn = document.getElementById('admin-add');
  var offlineNote = document.getElementById('admin-offline');

  var loginDialog = document.getElementById('admin-login');
  var loginForm = document.getElementById('admin-login-form');
  var passwordInput = document.getElementById('admin-password');
  var loginError = document.getElementById('admin-login-error');
  var loginSubmit = document.getElementById('admin-login-submit');
  var passwordToggle = document.getElementById('admin-password-toggle');

  var productDialog = document.getElementById('admin-product');
  var productForm = document.getElementById('admin-product-form');
  var productTitle = document.getElementById('admin-product-title');
  var productKicker = document.getElementById('admin-product-kicker');
  var productError = document.getElementById('admin-product-error');
  var productSubmit = document.getElementById('admin-product-submit');

  var fields = {
    code: document.getElementById('admin-code'),
    name: document.getElementById('admin-name'),
    description: document.getElementById('admin-description'),
    categoryLabel: document.getElementById('admin-category-label'),
    tag: document.getElementById('admin-tag'),
    imageUrl: document.getElementById('admin-image-url'),
    imagePick: document.getElementById('admin-image-pick'),
    imagePreview: document.getElementById('admin-image-preview'),
    imageFit: document.getElementById('admin-image-fit'),
    note: document.getElementById('admin-note'),
    sortOrder: document.getElementById('admin-sort-order'),
    isActive: document.getElementById('admin-is-active'),
    categories: document.querySelectorAll('input[name="admin-category"]'),
    labelOptions: document.getElementById('admin-category-labels')
  };

  var confirmDialog = document.getElementById('admin-confirm');
  var confirmText = document.getElementById('admin-confirm-text');
  var confirmYes = document.getElementById('admin-confirm-yes');
  var confirmNo = document.getElementById('admin-confirm-no');

  var editingId = null;
  var pendingConfirm = null;
  var busy = false;

  /* ------------------------------------------------------------------ dialog */
  function openDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
  }

  [loginDialog, productDialog, confirmDialog].forEach(function (dialog) {
    if (!dialog) return;
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) closeDialog(dialog);
    });
  });

  document.querySelectorAll('[data-admin-close]').forEach(function (button) {
    button.addEventListener('click', function () {
      var dialog = button.closest('dialog');
      if (dialog) closeDialog(dialog);
    });
  });

  /* ------------------------------------------------------------------ helpers */
  function showError(node, message) {
    if (!node) return;
    node.textContent = message;
    node.hidden = false;
  }

  function clearError(node) {
    if (!node) return;
    node.textContent = '';
    node.hidden = true;
  }

  function setBusy(button, isBusy, label) {
    if (!button) return;
    if (isBusy) {
      button.dataset.idleHtml = button.innerHTML;
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = label || 'Saving…';
    } else {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      if (button.dataset.idleHtml) button.innerHTML = button.dataset.idleHtml;
    }
  }

  function friendlyError(error) {
    var message = (error && error.message) || 'Something went wrong. Please try again.';
    if (/could not find the function|schema cache|function .* does not exist/i.test(message)) {
      return 'The admin database is not set up yet. Run supabase/schema.sql in your Supabase SQL editor, then reload this page.';
    }
    return message;
  }

  function isSessionError(error) {
    return /session has expired|not authorised|not authorized|permission denied/i.test(error && error.message ? error.message : '');
  }

  function handleSessionError(error) {
    EMA.clearToken();
    syncChrome();
    showError(loginError, 'Your admin session expired. Please sign in again.');
    openDialog(loginDialog);
    return error;
  }

  /* --------------------------------------------------------------- chrome */
  function syncChrome() {
    var signedIn = EMA.isAdmin();

    if (adminBar) adminBar.hidden = !signedIn;
    if (addBtn) addBtn.hidden = !signedIn;
    if (adminOpen) {
      adminOpen.classList.toggle('is-signed-in', signedIn);
      adminOpen.setAttribute('aria-label', signedIn ? 'Admin — signed in' : 'Admin sign in');
      adminOpen.title = signedIn ? 'Signed in as admin' : 'Admin sign in';
    }
    if (offlineNote) offlineNote.hidden = !signedIn || EMA.isLive();
    document.body.classList.toggle('admin-mode', signedIn);
  }

  /* ------------------------------------------------------------------- login */
  function openLogin() {
    clearError(loginError);
    if (passwordInput) passwordInput.type = 'password';
    if (passwordToggle) passwordToggle.textContent = 'Show';
    openDialog(loginDialog);
    window.setTimeout(function () {
      if (!passwordInput) return;
      passwordInput.focus();
      if (passwordInput.value) passwordInput.select();
    }, 60);
  }

  if (adminOpen) {
    adminOpen.addEventListener('click', function () {
      if (EMA.isAdmin()) {
        var collection = document.getElementById('collection');
        if (collection) collection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        EMA.toast('You are signed in. Use “Add product” to create a listing.', 'info');
      } else {
        openLogin();
      }
    });
  }

  if (passwordToggle) {
    passwordToggle.addEventListener('click', function () {
      if (!passwordInput) return;
      var showing = passwordInput.type === 'text';
      passwordInput.type = showing ? 'password' : 'text';
      passwordToggle.textContent = showing ? 'Show' : 'Hide';
      passwordInput.focus();
    });
  }

  if (loginForm) {
    loginForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (busy) return;

      var password = passwordInput ? passwordInput.value : '';
      clearError(loginError);
      if (!password) {
        showError(loginError, 'Enter the admin password.');
        if (passwordInput) passwordInput.focus();
        return;
      }

      busy = true;
      setBusy(loginSubmit, true, 'Checking…');

      EMA.rpc('admin_login', { p_password: password }).then(function (result) {
        if (!result || result.ok !== true) {
          throw new Error((result && result.error) || 'Incorrect password.');
        }
        EMA.setToken(result.token);
        if (passwordInput) passwordInput.value = '';
        syncChrome();
        closeDialog(loginDialog);
        EMA.toast('Signed in as admin. Edit or add products below.', 'success');
        return EMA.load().then(syncChrome);
      }).catch(function (error) {
        showError(loginError, friendlyError(error));
        if (passwordInput) passwordInput.focus();
        syncChrome();
      }).finally(function () {
        busy = false;
        setBusy(loginSubmit, false);
      });
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      var token = EMA.getToken();
      EMA.clearToken();
      closeDialog(productDialog);
      closeDialog(confirmDialog);
      syncChrome();
      EMA.render();
      EMA.toast('Logged out of admin.', 'info');
      if (token) EMA.rpc('admin_logout', { p_token: token }).catch(function () { /* already signed out locally */ });
      EMA.load();
    });
  }

  /* ------------------------------------------------------------- image picker */
  // Photos that ship with the site and are handy for new listings.
  var STOCK_PHOTOS = [
    'assets/catalog/burgundy-scrubs.jpg',
    'assets/catalog/clinical-tunic.jpg',
    'assets/catalog/clogs.jpg',
    'assets/catalog/coverall.jpg',
    'assets/catalog/doctor-coat.jpg',
    'assets/catalog/gown.jpg',
    'assets/catalog/navy-scrubs.jpg',
    'assets/catalog/short-coat.jpg',
    'assets/catalog/teal-scrubs.jpg',
    'assets/catalog/white-shoes.jpg'
  ];

  function buildImageOptions() {
    if (!fields.imagePick) return;
    var seen = {};
    var urls = [];
    EMA.getProducts().forEach(function (product) {
      if (product.image_url && !seen[product.image_url]) {
        seen[product.image_url] = true;
        urls.push(product.image_url);
      }
    });
    (window.EMA_SEED_PRODUCTS || []).forEach(function (product) {
      if (product.image_url && !seen[product.image_url]) {
        seen[product.image_url] = true;
        urls.push(product.image_url);
      }
    });
    STOCK_PHOTOS.forEach(function (url) {
      if (!seen[url]) {
        seen[url] = true;
        urls.push(url);
      }
    });

    fields.imagePick.replaceChildren();
    var first = document.createElement('option');
    first.value = '';
    first.textContent = urls.length ? '— Choose an existing photo —' : '— No local photos found —';
    fields.imagePick.appendChild(first);

    urls.forEach(function (url) {
      var option = document.createElement('option');
      option.value = url;
      var name = url.split('/').pop() || url;
      try { name = decodeURIComponent(name); } catch (e) { /* keep raw */ }
      option.textContent = name.replace(/\.(jpe?g|png|webp)$/i, '').replace(/WhatsApp Image /, '');
      fields.imagePick.appendChild(option);
    });
  }

  /* --------------------------------------------------------- product form UI */
  function buildCategoryLabelOptions() {
    if (!fields.labelOptions) return;
    var labels = {};
    EMA.FILTERS.forEach(function (filter) { labels[filter.categoryLabel] = true; });
    EMA.getProducts().forEach(function (product) {
      if (product.category_label) labels[product.category_label] = true;
    });
    fields.labelOptions.replaceChildren();
    Object.keys(labels).sort().forEach(function (label) {
      var option = document.createElement('option');
      option.value = label;
      fields.labelOptions.appendChild(option);
    });
  }

  function nextCode() {
    var highest = 0;
    EMA.getProducts().forEach(function (product) {
      var match = /^EMA-(\d+)$/i.exec(product.code || '');
      if (match) highest = Math.max(highest, parseInt(match[1], 10));
    });
    return 'EMA-' + String(highest + 1).padStart(3, '0');
  }

  function nextSortOrder() {
    return EMA.getProducts().reduce(function (max, product) {
      return Math.max(max, Number(product.sort_order) || 0);
    }, 0) + 1;
  }

  function updatePreview() {
    if (!fields.imagePreview) return;
    var url = fields.imageUrl ? fields.imageUrl.value.trim() : '';
    if (!url) {
      fields.imagePreview.hidden = true;
      fields.imagePreview.removeAttribute('src');
      return;
    }
    fields.imagePreview.hidden = false;
    fields.imagePreview.src = url;
  }

  function resetProductForm() {
    productForm.reset();
    fields.categories.forEach(function (box) { box.checked = false; });
    fields.code.value = nextCode();
    fields.sortOrder.value = String(nextSortOrder());
    fields.note.value = 'Sizes & availability on request';
    fields.isActive.checked = true;
    fields.imageFit.value = 'fit-top';
    updatePreview();
  }

  function fillProductForm(product) {
    fields.code.value = product.code;
    fields.name.value = product.name;
    fields.description.value = product.description;
    fields.categoryLabel.value = product.category_label;
    fields.tag.value = product.tag;
    fields.imageUrl.value = product.image_url;
    fields.imageFit.value = product.image_fit;
    fields.note.value = product.note;
    fields.sortOrder.value = String(product.sort_order);
    fields.isActive.checked = product.is_active;
    fields.categories.forEach(function (box) {
      box.checked = product.category.indexOf(box.value) > -1;
    });
    updatePreview();
  }

  function openCreate() {
    if (!EMA.isAdmin()) { openLogin(); return; }
    editingId = null;
    buildImageOptions();
    buildCategoryLabelOptions();
    resetProductForm();
    clearError(productError);
    if (productKicker) productKicker.textContent = 'NEW LISTING';
    if (productTitle) productTitle.textContent = 'Add a product';
    if (productSubmit) productSubmit.dataset.label = 'Publish product';
    openDialog(productDialog);
    window.setTimeout(function () { if (fields.name) fields.name.focus(); }, 60);
  }

  function openEdit(id) {
    if (!EMA.isAdmin()) { openLogin(); return; }
    var product = EMA.getProducts().filter(function (item) { return item.id === id; })[0];
    if (!product) { EMA.toast('That product could not be found. Refresh and try again.', 'error'); return; }
    editingId = id;
    buildImageOptions();
    buildCategoryLabelOptions();
    productForm.reset();
    fillProductForm(product);
    clearError(productError);
    if (productKicker) productKicker.textContent = product.code;
    if (productTitle) productTitle.textContent = 'Edit product';
    if (productSubmit) productSubmit.dataset.label = 'Save changes';
    openDialog(productDialog);
    window.setTimeout(function () { if (fields.name) fields.name.focus(); }, 60);
  }

  if (addBtn) addBtn.addEventListener('click', openCreate);

  if (fields.imageUrl) {
    fields.imageUrl.addEventListener('input', function () {
      if (fields.imagePick) fields.imagePick.value = '';
      updatePreview();
    });
  }
  if (fields.imagePick) {
    fields.imagePick.addEventListener('change', function () {
      if (!fields.imagePick.value) return;
      fields.imageUrl.value = fields.imagePick.value;
      updatePreview();
    });
  }
  if (fields.imagePreview) {
    fields.imagePreview.addEventListener('error', function () {
      fields.imagePreview.hidden = true;
    });
  }

  [productDialog, loginDialog].forEach(function (dialog) {
    if (!dialog) return;
    dialog.addEventListener('close', function () {
      if (dialog === productDialog) editingId = null;
      if (dialog === loginDialog) clearError(loginError);
    });
  });

  /* ------------------------------------------------------------ save product */
  function readForm() {
    var categories = [];
    fields.categories.forEach(function (box) { if (box.checked) categories.push(box.value); });
    var sort = parseInt(fields.sortOrder.value, 10);
    return {
      code: fields.code.value.trim(),
      name: fields.name.value.trim(),
      description: fields.description.value.trim(),
      category: categories,
      category_label: fields.categoryLabel.value.trim(),
      tag: fields.tag.value.trim(),
      image_url: fields.imageUrl.value.trim(),
      image_fit: fields.imageFit.value,
      note: fields.note.value.trim() || 'Sizes & availability on request',
      sort_order: isNaN(sort) ? 100 : sort,
      is_active: !!fields.isActive.checked
    };
  }

  if (productForm) {
    productForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (busy) return;

      var payload = readForm();
      clearError(productError);

      if (!payload.code) { showError(productError, 'Add a product code, for example EMA-045.'); fields.code.focus(); return; }
      if (!payload.name) { showError(productError, 'Add a product name.'); fields.name.focus(); return; }
      if (!payload.category.length) { showError(productError, 'Choose at least one collection category.'); return; }
      if (!payload.category_label) { showError(productError, 'Add a category label, for example MEDICAL WEAR & UNIFORMS.'); fields.categoryLabel.focus(); return; }
      if (!payload.image_url) { showError(productError, 'Add an image URL, or choose an existing photo.'); fields.imageUrl.focus(); return; }

      busy = true;
      setBusy(productSubmit, true, editingId ? 'Saving…' : 'Publishing…');

      var request = editingId
        ? EMA.rpc('admin_update_product', { p_token: EMA.getToken(), p_id: editingId, p_product: payload })
        : EMA.rpc('admin_create_product', { p_token: EMA.getToken(), p_product: payload });

      request.then(function () {
        var wasEditing = !!editingId;
        closeDialog(productDialog);
        editingId = null;
        return EMA.load().then(function () {
          syncChrome();
          EMA.toast(wasEditing ? 'Product updated.' : 'Product published to the collection.', 'success');
        });
      }).catch(function (error) {
        if (isSessionError(error)) handleSessionError(error);
        else showError(productError, friendlyError(error));
      }).finally(function () {
        busy = false;
        setBusy(productSubmit, false);
      });
    });
  }

  /* ---------------------------------------------------------- delete product */
  function askConfirm(message, action) {
    pendingConfirm = action;
    if (confirmText) confirmText.textContent = message;
    openDialog(confirmDialog);
  }

  if (confirmNo) {
    confirmNo.addEventListener('click', function () {
      pendingConfirm = null;
      closeDialog(confirmDialog);
    });
  }

  if (confirmYes) {
    confirmYes.addEventListener('click', function () {
      var action = pendingConfirm;
      pendingConfirm = null;
      closeDialog(confirmDialog);
      if (action) action();
    });
  }

  var deleting = false;

  EMA.on('delete-product', function (id) {
    if (!EMA.isAdmin()) { openLogin(); return; }
    if (deleting) return;
    var product = EMA.getProducts().filter(function (item) { return item.id === id; })[0];
    if (!product) return;

    askConfirm('Delete “' + product.name + '” (' + product.code + ')? This cannot be undone.', function () {
      deleting = true;
      EMA.rpc('admin_delete_product', { p_token: EMA.getToken(), p_id: id }).then(function () {
        return EMA.load().then(function () {
          syncChrome();
          EMA.toast('“' + product.name + '” was deleted.', 'success');
        });
      }).catch(function (error) {
        if (isSessionError(error)) handleSessionError(error);
        else EMA.toast(friendlyError(error), 'error');
      }).finally(function () {
        deleting = false;
      });
    });
  });

  EMA.on('edit-product', openEdit);

  EMA.on('loaded', function () {
    syncChrome();
    if (EMA.isAdmin()) {
      buildImageOptions();
      buildCategoryLabelOptions();
    }
  });

  EMA.on('auth', function () {
    syncChrome();
    EMA.render();
  });

  /* ---------------------------------------------------------- initial state */
  syncChrome();

  if (EMA.isAdmin()) {
    EMA.rpc('admin_session', { p_token: EMA.getToken() }).then(function (result) {
      if (!result || !result.valid) {
        EMA.clearToken();
        syncChrome();
        EMA.render();
        EMA.toast('Your admin session ended. Sign in again to manage products.', 'info');
        return;
      }
      return EMA.load().then(syncChrome);
    }).catch(function () {
      // Offline: keep the local token; CRUD will report a clear error if stale.
      syncChrome();
    });
  }

  // Keep the floating bar accurate if the tab is restored hours later.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !EMA.isAdmin()) return;
    EMA.rpc('admin_session', { p_token: EMA.getToken() }).then(function (result) {
      if (result && result.valid === false) {
        EMA.clearToken();
        syncChrome();
        EMA.render();
        EMA.toast('Your admin session ended. Sign in again to manage products.', 'info');
      }
    }).catch(function () { /* ignore background failures */ });
  });
})();
