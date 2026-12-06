(() => {
  const db = window.CanteenDB;
  const ui = window.CanteenUI;
  const $ = id => document.getElementById(id);
  const TRACKING_KEY = 'digital_canteen_orders_v1';
  const state = {
    client: db.client,
    table: null,
    products: [],
    sellers: [],
    cart: new Map(),
    variants: {},
    category: 'all',
    tracking: [],
    trackingTimer: null,
    toastTimer: null,
    realtime: null,
    sending: false
  };

  function showError(message) {
    const notice = $('buyer-error');
    notice.textContent = message;
    notice.hidden = false;
  }

  function hideError() {
    $('buyer-error').hidden = true;
    $('buyer-error').textContent = '';
  }

  function toast(message, error = false) {
    const element = $('buyer-toast');
    element.textContent = message;
    element.classList.toggle('error', error);
    element.classList.add('visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => element.classList.remove('visible'), 3600);
  }

  function ensure(result) {
    if (result.error) throw result.error;
    return result.data;
  }

  function readTracking() {
    try {
      const saved = JSON.parse(localStorage.getItem(TRACKING_KEY) || '[]');
      return Array.isArray(saved) ? saved.filter(order =>
        order && typeof order.order_id === 'string' && typeof order.token === 'string'
      ) : [];
    } catch (error) {
      toast(`Riwayat status lokal tidak dapat dibaca: ${error.message}`, true);
      return [];
    }
  }

  function saveTracking() {
    try {
      localStorage.setItem(TRACKING_KEY, JSON.stringify(state.tracking.slice(-20)));
    } catch (error) {
      toast(`Tautan status tidak dapat disimpan di perangkat: ${error.message}`, true);
    }
  }

  async function loadTable() {
    const code = new URLSearchParams(location.search).get('meja');
    if (!code) {
      $('buyer-table-number').textContent = 'Pindai QR';
      showError('Nomor meja belum terbaca. Pindai QR Code yang tersedia di meja untuk memesan.');
      return;
    }
    let query = state.client.from('tables').select('id,number,code').eq('active', true);
    if (/^\d{1,4}$/.test(code)) query = query.eq('number', Number(code));
    else query = query.eq('code', code);
    const table = ensure(await query.maybeSingle());
    if (!table) {
      $('buyer-table-number').textContent = 'Tidak terdaftar';
      showError('QR meja tidak terdaftar atau sudah dinonaktifkan. Hubungi pengelola kantin.');
      return;
    }
    state.table = table;
    $('buyer-table-number').textContent = String(table.number).padStart(2, '0');
    $('checkout-table-number').textContent = String(table.number);
    hideError();
  }

  async function loadCatalog() {
    const [sellerResult, productResult] = await Promise.all([
      state.client.from('sellers').select('id,name').order('name'),
      state.client.from('products')
        .select('id,seller_id,category_id,name,description,price,available,variants')
        .eq('active', true)
        .order('name')
    ]);
    state.sellers = ensure(sellerResult);
    state.products = ensure(productResult);
    $('buyer-vendor-count').textContent = String(state.sellers.length);
    $('seller-filter').innerHTML = '<option value="all">Semua penjual</option>' +
      state.sellers.map(seller => `<option value="${ui.escape(seller.id)}">${ui.escape(seller.name)}</option>`).join('');
    renderCatalog();
  }

  function selectedVariant(product) {
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const index = Number(state.variants[product.id] || 0);
    return variants[index] || null;
  }

  function renderCatalog() {
    const search = $('menu-search').value.trim().toLocaleLowerCase('id');
    const sellerId = $('seller-filter').value;
    const sort = $('price-sort').value;
    let products = state.products.filter(product => {
      const seller = state.sellers.find(item => item.id === product.seller_id);
      const haystack = `${product.name} ${product.description} ${seller?.name || ''}`.toLocaleLowerCase('id');
      return (!search || haystack.includes(search)) &&
        (sellerId === 'all' || product.seller_id === sellerId) &&
        (state.category === 'all' || product.category_id === state.category);
    });
    if (sort === 'asc' || sort === 'desc') {
      products = products.slice().sort((a, b) => {
        const priceA = selectedVariant(a)?.price ?? a.price;
        const priceB = selectedVariant(b)?.price ?? b.price;
        return sort === 'asc' ? priceA - priceB : priceB - priceA;
      });
    }
    $('menu-result-count').textContent = `${products.length} menu ditemukan`;
    $('catalog-empty').hidden = products.length > 0;
    $('product-grid').innerHTML = products.map(product => {
      const variants = Array.isArray(product.variants) ? product.variants : [];
      const variant = selectedVariant(product);
      const price = variant?.price ?? product.price;
      const seller = state.sellers.find(item => item.id === product.seller_id);
      const soldOut = !product.available;
      const choiceSelect = variants.length
        ? `<label class="product-variant">Pilihan<select aria-label="Pilihan ${ui.escape(product.name)}" data-variant-product="${ui.escape(product.id)}">${variants.map((item, index) => `<option value="${index}" ${variant === item ? 'selected' : ''}>${ui.escape(item.label)} — ${ui.rupiah(item.price)}</option>`).join('')}</select></label>`
        : '';
      return `<article class="buyer-product-card ${soldOut ? 'product-sold-out' : ''}"><div class="buyer-product-top"><span class="product-category">${product.category_id === 'drink' ? 'MINUMAN' : 'MAKANAN'}</span><span class="availability ${soldOut ? 'availability-out' : ''}">${soldOut ? 'HABIS' : 'TERSEDIA'}</span></div><h2>${ui.escape(product.name)}</h2><p class="product-seller">${ui.escape(seller?.name || 'Penjual')}</p><p class="buyer-product-description">${ui.escape(product.description || 'Menu pilihan Kantin Rusunawa.')}</p>${choiceSelect}<div class="buyer-product-bottom"><strong>${ui.rupiah(price)}</strong><button class="button ${soldOut ? 'button-disabled' : 'button-primary'} button-small" type="button" data-add-product="${ui.escape(product.id)}" ${soldOut ? 'disabled' : ''}>Tambah</button></div></article>`;
    }).join('');
  }

  function cartLines() {
    return [...state.cart.values()];
  }

  function cartTotals() {
    return cartLines().reduce((result, line) => {
      result.count += line.quantity;
      result.total += line.quantity * line.price;
      return result;
    }, { count: 0, total: 0 });
  }

  function renderCart() {
    const lines = cartLines();
    const totals = cartTotals();
    $('buyer-cart-bar').hidden = totals.count === 0;
    $('cart-count').textContent = String(totals.count);
    $('cart-total').textContent = ui.rupiah(totals.total);
    $('checkout-total').textContent = ui.rupiah(totals.total);
    $('send-order').disabled = totals.count === 0 || state.sending || !state.table;
    $('cart-lines').innerHTML = lines.map(line => `<article class="cart-product-line"><div class="cart-product-info"><div><b>${ui.escape(line.name)}</b>${line.variant ? `<small>Varian: ${ui.escape(line.variant)}</small>` : ''}<small>${ui.escape(line.sellerName)} · ${ui.rupiah(line.price)} / item</small></div><button type="button" class="remove-line" aria-label="Hapus ${ui.escape(line.name)}" data-remove-line="${ui.escape(line.key)}">Hapus</button></div><label class="cart-note">Catatan untuk menu ini <span class="muted">(opsional)</span><textarea rows="2" maxlength="200" data-cart-note="${ui.escape(line.key)}" placeholder="Contoh: tidak pedas, gula sedikit">${ui.escape(line.note)}</textarea></label><div class="cart-line-actions"><div class="quantity-control"><button type="button" aria-label="Kurangi jumlah" data-cart-change="${ui.escape(line.key)}" data-delta="-1">−</button><b>${line.quantity}</b><button type="button" aria-label="Tambah jumlah" data-cart-change="${ui.escape(line.key)}" data-delta="1">+</button></div><b>${ui.rupiah(line.quantity * line.price)}</b></div></article>`).join('') || '<p class="empty-inline">Keranjang masih kosong.</p>';
    $('cart-vendor-summary').innerHTML = groupCartBySeller().map(group => `<div><span>${ui.escape(group.name)} · ${group.count} item</span><b>${ui.rupiah(group.total)}</b></div>`).join('');
  }

  function setCartOpen(open) {
    $('buyer-cart-sheet').hidden = !open;
    document.body.classList.toggle('dialog-open', open);
    if (open) renderCart();
  }

  function addProduct(productId) {
    const product = state.products.find(item => item.id === productId);
    if (!product || !product.available) {
      toast('Menu ini sudah habis.', true);
      return;
    }
    const variant = selectedVariant(product);
    if (Array.isArray(product.variants) && product.variants.length && !variant) {
      toast('Pilih varian menu terlebih dahulu.', true);
      return;
    }
    const key = `${product.id}::${variant?.label || ''}`;
    const existing = state.cart.get(key);
    state.cart.set(key, existing ? { ...existing, quantity: Math.min(99, existing.quantity + 1) } : {
      key,
      productId: product.id,
      sellerId: product.seller_id,
      sellerName: state.sellers.find(seller => seller.id === product.seller_id)?.name || 'Penjual',
      name: product.name,
      variant: variant?.label || '',
      price: variant?.price ?? product.price,
      quantity: 1,
      note: ''
    });
    renderCart();
    toast(`${product.name} ditambahkan ke keranjang.`);
  }

  function changeQuantity(key, delta) {
    const line = state.cart.get(key);
    if (!line) return;
    const quantity = line.quantity + delta;
    if (quantity <= 0) state.cart.delete(key);
    else state.cart.set(key, { ...line, quantity: Math.min(99, quantity) });
    renderCart();
  }

  function groupCartBySeller() {
    const groups = new Map();
    cartLines().forEach(line => {
      const group = groups.get(line.sellerId) || { name: line.sellerName, total: 0, count: 0 };
      group.total += line.price * line.quantity;
      group.count += line.quantity;
      groups.set(line.sellerId, group);
    });
    return [...groups.values()];
  }

  function trackingUrl(order) {
    const url = new URL(location.href);
    url.searchParams.set('pesanan', order.order_id);
    url.searchParams.set('kode', order.token);
    return url.href;
  }

  function statusCard(order, result) {
    if (result === null) return `<article class="tracking-card"><b>Pesanan ${ui.escape(order.order_id.slice(0, 8))}</b><p class="error-text">Pesanan tidak ditemukan. Periksa kembali tautan status atau minta tautan baru.</p></article>`;
    if (!result) return `<article class="tracking-card"><b>Pesanan ${ui.escape(order.order_id.slice(0, 8))}</b><p class="muted">Memeriksa status…</p></article>`;
    const flow = ui.statusFlow;
    const statusIndex = flow.indexOf(result.status);
    const isRejected = result.status === 'rejected';
    const timeline = isRejected
      ? `<span class="timeline-rejected">${ui.escape(ui.statusLabels.rejected)}</span>`
      : flow.map((status, index) => `<span class="${index <= statusIndex ? 'reached' : ''}">${ui.escape(ui.statusLabels[status])}</span>`).join('');
    const items = (result.items || []).map(item => `<li>${Number(item.quantity)}× ${ui.escape(item.name)}${item.variant ? ` (${ui.escape(item.variant)})` : ''}${item.note ? `<small>Catatan: ${ui.escape(item.note)}</small>` : ''}</li>`).join('');
    return `<article class="tracking-card"><div class="tracking-card-header"><div><p class="eyebrow">${ui.escape(result.seller_name)}</p><h3>Pesanan #${ui.escape(result.id.slice(0, 8).toUpperCase())}</h3><span class="pill status-${ui.escape(result.status)}">${ui.escape(ui.statusLabels[result.status] || result.status)}</span></div><div class="order-table-number"><small>MEJA</small><b>${Number(result.table_number)}</b></div></div><ul class="tracking-items">${items}</ul><div class="tracking-total"><span>${ui.escape(ui.paymentLabels[result.payment_method] || result.payment_method)}</span><b>${ui.rupiah(result.total)}</b></div><div class="status-timeline">${timeline}</div><label class="share-order-link">Tautan status pesanan<input readonly value="${ui.escape(trackingUrl(order))}" onclick="this.select()"></label></article>`;
  }

  function renderTracking(results) {
    const panel = $('buyer-status-panel');
    const known = new Map(results.map(item => [item.orderId, item.data]));
    panel.innerHTML = `<div class="tracking-heading"><div><p class="eyebrow">STATUS PESANAN</p><h2>Pesanan Anda</h2><p>Nomor meja tetap ditampilkan agar pengantar dapat menemukan Anda.</p></div><button type="button" class="text-button" id="hide-tracking">Tutup</button></div>${state.tracking.map(order => statusCard(order, known.get(order.order_id))).join('')}`;
    panel.hidden = state.tracking.length === 0;
    const close = document.getElementById('hide-tracking');
    if (close) close.addEventListener('click', () => { panel.hidden = true; });
  }

  async function refreshTracking() {
    if (!state.tracking.length || !state.client) return;
    const results = await Promise.all(state.tracking.map(async order => {
      const { data, error } = await state.client.rpc('get_order_status', {
        p_order_id: order.order_id,
        p_token: order.token
      });
      if (error) throw error;
      return { orderId: order.order_id, data };
    }));
    renderTracking(results);
  }

  function loadUrlTracking() {
    const params = new URLSearchParams(location.search);
    const id = params.get('pesanan');
    const token = params.get('kode');
    if (id && token && !state.tracking.some(order => order.order_id === id)) {
      state.tracking.push({ order_id: id, token });
      saveTracking();
    }
  }

  async function sendOrder() {
    if (state.sending) return;
    if (!state.table) {
      $('checkout-error').textContent = 'Nomor meja belum terdaftar. Pindai QR meja yang benar.';
      return;
    }
    const lines = cartLines();
    if (!lines.length) return;
    state.sending = true;
    $('send-order').textContent = 'Mengirim pesanan…';
    $('send-order').disabled = true;
    $('checkout-error').textContent = '';
    try {
      const { data, error } = await state.client.rpc('place_orders', {
        p_table_code: state.table.code,
        p_items: lines.map(line => ({
          product_id: line.productId,
          quantity: line.quantity,
          expected_price: line.price,
          variant: line.variant,
          note: line.note.trim()
        })),
        p_payment_method: $('buyer-payment').value,
        p_buyer_name: $('buyer-name').value.trim()
      });
      if (error) throw error;
      if (!Array.isArray(data) || data.length === 0) throw new Error('Pesanan tidak mendapat nomor transaksi.');
      state.tracking = [...state.tracking, ...data.map(order => ({
        order_id: order.order_id,
        token: order.token
      }))].slice(-20);
      saveTracking();
      state.cart.clear();
      $('buyer-name').value = '';
      setCartOpen(false);
      renderTracking([]);
      $('buyer-status-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast(data.length > 1 ? `${data.length} pesanan berhasil dikirim ke penjual masing-masing.` : 'Pesanan berhasil dikirim.');
      refreshTracking().catch(error => toast(`Pesanan terkirim, tetapi status belum dapat dimuat: ${error.message}`, true));
    } catch (error) {
      $('checkout-error').textContent = error.message || 'Pesanan gagal dikirim. Periksa koneksi, lalu coba lagi.';
    } finally {
      state.sending = false;
      $('send-order').textContent = 'Kirim pesanan';
      renderCart();
    }
  }

  function subscribeCatalog() {
    state.realtime = state.client.channel('public-catalog')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        loadCatalog().catch(error => toast(`Katalog gagal diperbarui: ${error.message}`, true));
      })
      .subscribe();
  }

  async function initialize() {
    $('canteen-brand').innerHTML = `${ui.escape(window.CANTEEN_CONFIG.canteenName)}<small>Kantin Rusunawa</small>`;
    if (!db.ready) {
      showError(db.error);
      $('buyer-table-number').textContent = '—';
      return;
    }
    state.tracking = readTracking();
    loadUrlTracking();
    try {
      const results = await Promise.allSettled([loadTable(), loadCatalog()]);
      const catalogError = results.find(result => result.status === 'rejected');
      if (catalogError) showError(`Menu gagal dimuat: ${catalogError.reason.message}`);
      if (state.tracking.length) {
        await refreshTracking();
        state.trackingTimer = setInterval(() => {
          refreshTracking().catch(error => toast(`Status pesanan belum dapat diperbarui: ${error.message}`, true));
        }, 7000);
      }
      subscribeCatalog();
    } catch (error) {
      showError(error.message || 'Katalog gagal dimuat.');
    }
  }

  $('menu-search').addEventListener('input', renderCatalog);
  $('seller-filter').addEventListener('change', renderCatalog);
  $('price-sort').addEventListener('change', renderCatalog);
  document.querySelectorAll('[data-category-filter]').forEach(button => {
    button.addEventListener('click', () => {
      state.category = button.dataset.categoryFilter;
      document.querySelectorAll('[data-category-filter]').forEach(item => item.classList.toggle('active', item === button));
      renderCatalog();
    });
  });
  $('product-grid').addEventListener('change', event => {
    const select = event.target.closest('[data-variant-product]');
    if (!select) return;
    state.variants[select.dataset.variantProduct] = Number(select.value);
    renderCatalog();
  });
  $('product-grid').addEventListener('click', event => {
    const button = event.target.closest('[data-add-product]');
    if (button) addProduct(button.dataset.addProduct);
  });
  $('open-cart').addEventListener('click', () => setCartOpen(true));
  $('close-cart').addEventListener('click', () => setCartOpen(false));
  $('buyer-cart-sheet').addEventListener('click', event => {
    if (event.target === $('buyer-cart-sheet')) setCartOpen(false);
    const change = event.target.closest('[data-cart-change]');
    const remove = event.target.closest('[data-remove-line]');
    if (change) changeQuantity(change.dataset.cartChange, Number(change.dataset.delta));
    if (remove) {
      state.cart.delete(remove.dataset.removeLine);
      renderCart();
    }
  });
  $('buyer-cart-sheet').addEventListener('input', event => {
    const textarea = event.target.closest('[data-cart-note]');
    if (!textarea) return;
    const line = state.cart.get(textarea.dataset.cartNote);
    if (line) line.note = textarea.value;
  });
  $('send-order').addEventListener('click', sendOrder);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('buyer-cart-sheet').hidden) setCartOpen(false);
  });

  initialize();
})();
