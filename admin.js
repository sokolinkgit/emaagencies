/* ==========================================================================
   Profound Clad: admin sign-in, and adding, editing and deleting products.
   The password is checked by the database (supabase/schema.sql), never here.
   ========================================================================== */
(() => {
  'use strict';

  const shop = window.ProfoundClad;
  const $ = id => document.getElementById(id);
  const loginDialog = $('login-dialog');
  const productDialog = $('product-dialog');
  const deleteDialog = $('delete-dialog');
  const LONGEST_SIDE = 1400;              // photos are shrunk to this before upload

  /* ------------------------------------------------------------- messages */
  let toastTimer;
  function toast(message) {
    const box = $('toast');
    clearTimeout(toastTimer);
    if (box.showPopover && box.matches(':popover-open')) box.hidePopover();
    box.textContent = message;
    box.showPopover?.();
    toastTimer = setTimeout(() => { box.hidePopover?.(); box.textContent = ''; }, 5000);
  }

  function showError(box, message) {
    box.textContent = message;
    box.hidden = !message;
  }

  function setBusy(button, label) {
    if (!button.dataset.label) button.dataset.label = button.textContent;
    button.setAttribute('aria-disabled', String(Boolean(label)));
    button.textContent = label || button.dataset.label;
  }

  // Shows a problem. If the session ended, sign-in opens on top of whatever is
  // open, so a half-written product is not lost.
  function report(error, box) {
    if (error.kind === 'session') {
      shop.setToken('');
      openLogin(error.message);
      return;
    }
    if (!error.kind) console.error(error);
    const message = error.kind ? error.message : 'Something went wrong. Try again.';
    if (box) showError(box, message);
    else toast(message);
  }

  /* --------------------------------------------------------- sign in / out */
  function openLogin(message) {
    $('login-form').reset();
    setPasswordVisible(false);
    showError($('login-error'), typeof message === 'string' ? message : '');
    if (!loginDialog.open) loginDialog.showModal();
    $('login-password').focus();
  }

  function setPasswordVisible(visible) {
    $('login-password').type = visible ? 'text' : 'password';
    $('login-show').textContent = visible ? 'Hide' : 'Show';
    $('login-show').setAttribute('aria-pressed', String(visible));
  }
  $('login-show').addEventListener('click', () => setPasswordVisible($('login-password').type === 'password'));

  let signingIn = false;
  $('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (signingIn) return;
    const password = $('login-password').value;
    const button = event.target.querySelector('[type="submit"]');
    if (!password) return showError($('login-error'), 'Enter the password.');

    signingIn = true;
    showError($('login-error'), '');
    setBusy(button, 'Signing in…');
    try {
      const result = await shop.rpc('pc_admin_login', { p_password: password });
      if (!result.ok) {
        showError($('login-error'), result.error);
        $('login-password').select();
        return;
      }
      shop.setToken(result.token);
      loginDialog.close();
      if (productDialog.open) {
        toast('Signed in. You can save your product now.');
      } else {
        $('shop').scrollIntoView();
        toast('Signed in. You’re editing the live shop.');
      }
      await shop.load();
    } catch (error) {
      report(error, $('login-error'));
    } finally {
      signingIn = false;
      setBusy(button, '');
    }
  });

  $('admin-logout').addEventListener('click', () => {
    shop.rpc('pc_admin_logout', { p_token: shop.getToken() }).catch(() => { /* it expires by itself */ });
    shop.setToken('');
    shop.load();
    toast('Logged out.');
  });

  async function checkSession() {
    if (!shop.getToken()) return;
    try {
      const { valid } = await shop.rpc('pc_admin_session', { p_token: shop.getToken() });
      if (valid || !shop.getToken()) return;
      shop.setToken('');
      shop.load();
      toast('Your admin session has ended. Sign in again.');
    } catch { /* offline: saving will report it */ }
  }

  /* --------------------------------------------------------------- photos */
  const photoInput = $('product-photo');
  const photoLink = $('product-photo-link');
  const photoDrop = document.querySelector('.photo-drop');
  let photo = null;                       // { blob, preview, savedUrl }

  // Shrinks a photo so the shop stays fast on mobile data, and fixes rotation.
  async function shrink(file) {
    const source = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = source;
      await img.decode();
      const scale = Math.min(1, LONGEST_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = 'high';
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .84));
      if (!blob) throw new Error('empty photo');
      return blob;
    } finally {
      URL.revokeObjectURL(source);
    }
  }

  function clearPhoto() {
    if (photo) URL.revokeObjectURL(photo.preview);
    photo = null;
    photoInput.value = '';
  }

  function showPreview(url) {
    const preview = $('product-preview');
    preview.hidden = !url;
    if (url) preview.src = url;
    else preview.removeAttribute('src');
    photoDrop.classList.toggle('has-photo', Boolean(url));
    $('photo-prompt-text').textContent = url ? 'Change photo' : 'Add a photo';
  }

  let photoRun = 0;
  async function choosePhoto(file) {
    if (!file) return;
    const run = ++photoRun;
    showError($('product-error'), '');
    $('photo-prompt-text').textContent = 'Opening photo…';
    try {
      const blob = await shrink(file);
      if (run !== photoRun) return;
      clearPhoto();
      photo = { blob, preview: URL.createObjectURL(blob), savedUrl: '' };
      photoLink.value = '';
      showPreview(photo.preview);
    } catch {
      if (run !== photoRun) return;
      photoInput.value = '';
      showPreview(currentPhoto());
      showError($('product-error'), 'That file could not be opened as a photo. Choose a JPG or PNG.');
    }
  }

  const currentPhoto = () => photo?.preview || photoLink.value.trim() || editing?.image_url || '';

  photoInput.addEventListener('change', () => choosePhoto(photoInput.files[0]));
  photoLink.addEventListener('input', () => {
    photoRun += 1;
    clearPhoto();
    showPreview(currentPhoto());
  });
  $('product-preview').addEventListener('error', () => {
    if ($('product-preview').hidden) return;
    showPreview('');
    showError($('product-error'), 'That photo link does not open. Check it, or upload the photo instead.');
  });
  $('product-fit').addEventListener('change', () => { photoDrop.dataset.fit = $('product-fit').value; });

  // Dropping a photo anywhere on the form works, and never navigates away.
  productDialog.addEventListener('dragover', event => { event.preventDefault(); photoDrop.classList.add('is-over'); });
  productDialog.addEventListener('dragleave', () => photoDrop.classList.remove('is-over'));
  productDialog.addEventListener('drop', event => {
    event.preventDefault();
    photoDrop.classList.remove('is-over');
    choosePhoto(event.dataTransfer.files[0]);
  });

  /* --------------------------------------------------------- product form */
  let editing = null;
  let saving = false;

  function openProduct(product) {
    if (!shop.getToken()) return openLogin();
    const form = $('product-form');
    editing = product || null;
    photoRun += 1;
    form.reset();
    clearPhoto();
    showError($('product-error'), '');
    for (const field of form.querySelectorAll('[aria-invalid]')) field.removeAttribute('aria-invalid');
    for (const details of form.querySelectorAll('details')) details.open = false;

    if (editing) {
      $('product-name').value = editing.name;
      form.elements.category.value = editing.category;
      $('product-price').value = editing.price_kes ? editing.price_kes.toLocaleString('en-KE') : '';
      $('product-sizes').value = editing.sizes;
      $('product-description').value = editing.description;
      $('product-tag').value = editing.tag;
      $('product-fit').value = editing.image_fit;
      $('product-pinned').checked = editing.is_pinned;
      $('product-active').checked = editing.is_active;
    }
    photoDrop.dataset.fit = $('product-fit').value;
    showPreview(currentPhoto());

    $('product-title').textContent = editing ? 'Edit product' : 'Add a product';
    $('product-submit').dataset.label = editing ? 'Save changes' : 'Add to shop';
    setBusy($('product-submit'), '');
    productDialog.showModal();
    productDialog.scrollTop = 0;
    if (editing) $('product-name').focus();
    else photoInput.focus();
  }

  // "2,500", "KSh 2500", "2500.00" and "2500/=" all mean 2500.
  const plainPrice = text => text.trim().replace(/\.0+$/, '').replace(/ksh\.?|kes|[\s,]|\/[=-]/gi, '');

  function firstProblem(values) {
    if (!photo && !values.image_url) return ['Add a photo of the product.', photoInput];
    if (!photo && photoLink.value && !/^https:\/\/\S+$/i.test(values.image_url)) {
      return ['The photo link must start with https://', photoLink];
    }
    if (!values.name) return ['Give the product a name.', $('product-name')];
    if (!values.category) return ['Choose a category.', $('product-form').querySelector('[name="category"]')];
    if (values.price_kes && !/^0*[1-9]\d{0,7}$/.test(values.price_kes)) {
      return ['Write the price in whole shillings, for example 2,500.', $('product-price')];
    }
    return null;
  }

  $('product-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    const form = event.target;
    const button = $('product-submit');
    const values = {
      name: $('product-name').value.trim(),
      category: form.elements.category.value,
      price_kes: plainPrice($('product-price').value),
      sizes: $('product-sizes').value.trim(),
      description: $('product-description').value.trim(),
      tag: $('product-tag').value.trim(),
      image_fit: $('product-fit').value,
      image_url: photoLink.value.trim() || editing?.image_url || '',
      is_pinned: $('product-pinned').checked,
      is_active: $('product-active').checked
    };

    for (const field of form.querySelectorAll('[aria-invalid]')) field.removeAttribute('aria-invalid');
    const problem = firstProblem(values);
    showError($('product-error'), problem ? problem[0] : '');
    if (problem) {
      problem[1].closest('details')?.setAttribute('open', '');
      problem[1].setAttribute('aria-invalid', 'true');
      problem[1].focus();
      return;
    }

    saving = true;
    try {
      if (photo) {
        setBusy(button, 'Uploading photo…');
        photo.savedUrl ||= await shop.uploadPhoto(photo.blob);
        values.image_url = photo.savedUrl;
      }
      setBusy(button, 'Saving…');
      const saved = await shop.rpc('pc_admin_save_product', {
        p_token: shop.getToken() || null, p_id: editing?.id ?? null, p_product: values
      });
      const message = editing ? `Saved ${saved.name}.`
        : saved.is_active ? `${saved.name} is in the shop.` : `${saved.name} is saved, but hidden from customers.`;
      if (!editing) shop.setFilter('all');
      productDialog.close();
      toast(message);
      await shop.load();
    } catch (error) {
      report(error, $('product-error'));
    } finally {
      saving = false;
      setBusy(button, '');
    }
  });

  $('product-form').addEventListener('input', () => showError($('product-error'), ''));
  productDialog.addEventListener('close', () => { photoRun += 1; clearPhoto(); });
  // Escape must not throw away a product while it is being saved.
  productDialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });

  /* --------------------------------------------------------------- delete */
  let deleting = null;

  function askDelete(product) {
    deleting = product;
    $('delete-text').textContent = `${product.name} (${product.code}) will be gone for good. To take it off the site for a while, edit it and untick “Visible to customers”.`;
    deleteDialog.returnValue = '';
    deleteDialog.showModal();
  }

  deleteDialog.addEventListener('close', async () => {
    const product = deleting;
    deleting = null;
    if (deleteDialog.returnValue !== 'delete' || !product) return;
    try {
      await shop.rpc('pc_admin_delete_product', { p_token: shop.getToken() || null, p_id: product.id });
      toast(`Deleted ${product.name}.`);
    } catch (error) {
      report(error);
    }
    await shop.load();
  });

  /* --------------------------------------------------------------- clicks */
  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const edit = target.closest('[data-edit]');
    const remove = target.closest('[data-delete]');
    if (target.closest('[data-admin-open]')) {
      if (shop.getToken()) $('shop').scrollIntoView();
      else openLogin();
    } else if (target.closest('[data-add-product]')) {
      openProduct();
    } else if (edit && shop.getProduct(edit.dataset.edit)) {
      openProduct(shop.getProduct(edit.dataset.edit));
    } else if (remove && shop.getProduct(remove.dataset.delete)) {
      askDelete(shop.getProduct(remove.dataset.delete));
    } else if (target.closest('[data-close]')) {
      const dialog = target.closest('dialog');
      if (dialog !== productDialog || !saving) dialog.close();
    }
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSession(); });
  checkSession();
})();
