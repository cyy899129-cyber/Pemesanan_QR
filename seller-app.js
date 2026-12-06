(() => {
  const db = window.CanteenDB;
  const ui = window.CanteenUI;
  const $ = id => document.getElementById(id);
  const state = {
    client: db.client,
    user: null,
    seller: null,
    products: [],
    orders: [],
    historyOrders: [],
    tables: [],
    view: 'dashboard',
    orderFilter: 'open',
    realtime: null,
    toastTimer: null
  };
  const viewTitles = {
    dashboard: ['RINGKASAN TOKO', 'Dashboard'],
    products: ['KATALOG TOKO', 'Kelola Menu'],
    orders: ['PESANAN LANGSUNG', 'Pesanan Masuk'],
    history: ['CATATAN TRANSAKSI', 'Riwayat Penjualan'],
    account: ['PROFIL DAN MEJA', 'Pengaturan & QR']
  };

  function showFatal(message) {
    $('seller-loading').hidden = true;
    $('seller-fatal-message').textContent = message;
    $('seller-fatal').hidden = false;
  }

  function notify(message, error = false) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.toggle('error', error);
    toast.classList.add('visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove('visible'), 3600);
  }

  function ensure(result) {
    if (result.error) throw result.error;
    return result.data;
  }

  function todayStart() {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date.toISOString();
  }

  async function loadProducts() {
    state.products = ensure(await state.client.from('products')
      .select('id,seller_id,category_id,name,description,price,available,active,variants,created_at')
      .eq('seller_id', state.user.id)
      .order('created_at', { ascending: false }));
    renderProducts();
    renderMetrics();
  }

  async function loadOrders() {
    state.orders = ensure(await state.client.from('orders')
      .select('id,seller_id,table_number,buyer_name,status,payment_method,total,created_at,order_items(id,product_name,variant,quantity,unit_price,note)')
      .eq('seller_id', state.user.id)
      .order('created_at', { ascending: false })
      .limit(1000));
    renderMetrics();
    renderOrders();
    renderDashboardOrders();
    updatePendingBadge();
  }

  async function loadTables() {
    state.tables = ensure(await state.client.from('tables')
      .select('id,number,code,active')
      .eq('active', true)
      .order('number', { ascending: true }));
    renderTables();
  }

  async function initialize() {
    if (!db.ready) {
      showFatal(db.error);
      return;
    }
    try {
      const { data, error } = await state.client.auth.getUser();
      if (error) throw error;
      if (!data.user) {
        location.replace('seller.html');
        return;
      }
      state.user = data.user;
      state.seller = ensure(await state.client.from('sellers')
        .select('id,name')
        .eq('id', state.user.id)
        .single());
      const [categoriesResult, productsResult, ordersResult, tablesResult] = await Promise.all([
        state.client.from('categories').select('id,name').order('name'),
        state.client.from('products')
          .select('id,seller_id,category_id,name,description,price,available,active,variants,created_at')
          .eq('seller_id', state.user.id).order('created_at', { ascending: false }),
        state.client.from('orders')
          .select('id,seller_id,table_number,buyer_name,status,payment_method,total,created_at,order_items(id,product_name,variant,quantity,unit_price,note)')
          .eq('seller_id', state.user.id).order('created_at', { ascending: false }).limit(1000),
        state.client.from('tables').select('id,number,code,active').eq('active', true).order('number')
      ]);
      state.categories = ensure(categoriesResult);
      state.products = ensure(productsResult);
      state.orders = ensure(ordersResult);
      state.tables = ensure(tablesResult);
      $('seller-loading').hidden = true;
      $('seller-app').hidden = false;
      $('sidebar-seller-name').textContent = state.seller.name;
      $('welcome-name').textContent = state.seller.name;
      $('profile-name').value = state.seller.name;
      $('profile-email').value = state.user.email || '';
      const initial = state.seller.name.trim().charAt(0).toUpperCase() || 'P';
      $('seller-avatar').textContent = initial;
      $('topbar-avatar').textContent = initial;
      renderAll();
      subscribeRealtime();
    } catch (error) {
      showFatal(error.message || 'Gagal memuat data akun penjual.');
    }
  }

  function renderAll() {
    renderMetrics();
    renderProducts();
    renderOrders();
    renderDashboardOrders();
    renderHistory();
    renderTables();
    updatePendingBadge();
  }

  function setView(view) {
    if (!viewTitles[view]) return;
    state.view = view;
    document.querySelectorAll('.seller-view').forEach(section => {
      section.hidden = section.id !== `view-${view}`;
    });
    document.querySelectorAll('[data-view]').forEach(button => {
      button.classList.toggle('active', button.dataset.view === view);
    });
    $('topbar-eyebrow').textContent = viewTitles[view][0];
    $('page-title').textContent = viewTitles[view][1];
    if (view === 'account') loadTables().catch(error => notify(error.message, true));
    if (view === 'history') loadHistory().catch(error => notify(error.message, true));
  }

  function renderMetrics() {
    const today = state.orders.filter(order => new Date(order.created_at) >= new Date(todayStart()));
    const pending = state.orders.filter(order => order.status === 'pending');
    const processing = state.orders.filter(order => order.status === 'processing');
    const completed = today.filter(order => order.status === 'completed');
    $('metric-products').textContent = String(state.products.filter(product => product.active).length);
    $('metric-orders').textContent = String(today.length);
    $('metric-pending').textContent = String(pending.length);
    $('metric-processing').textContent = String(processing.length);
    $('metric-completed').textContent = String(completed.length);
    $('metric-revenue').textContent = ui.rupiah(completed.reduce((sum, order) => sum + order.total, 0));
  }

  function productStatus(product) {
    if (!product.active) return '<span class="pill pill-neutral">Nonaktif</span>';
    if (!product.available) return '<span class="pill pill-danger">Habis</span>';
    return '<span class="pill pill-success">Tersedia</span>';
  }

  function variantSummary(product) {
    return Array.isArray(product.variants) && product.variants.length
      ? `<small class="product-variants">${product.variants.map(item => ui.escape(item.label)).join(' · ')}</small>`
      : '';
  }

  function productButtons(product) {
    return `<div class="row-actions"><button type="button" class="text-button" data-product-edit="${ui.escape(product.id)}">Ubah</button><button type="button" class="text-button danger-link" data-product-delete="${ui.escape(product.id)}">Hapus</button></div>`;
  }

  function renderProducts() {
    if (!$('products-table-wrap')) return;
    const search = $('product-search').value.trim().toLocaleLowerCase('id');
    const filter = $('product-status-filter').value;
    const products = state.products.filter(product => {
      const matchesSearch = `${product.name} ${product.description}`.toLocaleLowerCase('id').includes(search);
      const matchesFilter = filter === 'all' ||
        (filter === 'active' && product.active) ||
        (filter === 'inactive' && !product.active) ||
        (filter === 'unavailable' && product.active && !product.available);
      return matchesSearch && matchesFilter;
    });
    $('products-empty').hidden = products.length > 0;
    $('products-table-wrap').innerHTML = `<table class="data-table"><thead><tr><th>Nama menu</th><th>Kategori</th><th>Harga</th><th>Ketersediaan</th><th>Status</th><th></th></tr></thead><tbody>${products.map(product => `<tr><td><b>${ui.escape(product.name)}</b>${variantSummary(product)}</td><td>${product.category_id === 'drink' ? 'Minuman' : 'Makanan'}</td><td>${ui.rupiah(product.price)}</td><td>${product.available ? 'Tersedia' : 'Habis'}</td><td>${productStatus(product)}</td><td>${productButtons(product)}</td></tr>`).join('')}</tbody></table>`;
    $('products-mobile').innerHTML = products.map(product => `<article class="product-manage-card"><div class="product-manage-heading"><div><h3>${ui.escape(product.name)}</h3><span class="muted">${product.category_id === 'drink' ? 'Minuman' : 'Makanan'}</span>${variantSummary(product)}</div>${productStatus(product)}</div><p class="product-description">${ui.escape(product.description || 'Tidak ada deskripsi.')}</p><div class="product-manage-footer"><b>${ui.rupiah(product.price)}</b>${productButtons(product)}</div></article>`).join('');
  }

  function openProductForm(product = null) {
    const form = $('product-form');
    form.reset();
    $('product-form-error').textContent = '';
    $('product-modal-title').textContent = product ? 'Ubah menu' : 'Tambah menu';
    form.elements.id.value = product?.id || '';
    form.elements.name.value = product?.name || '';
    form.elements.category_id.value = product?.category_id || 'food';
    form.elements.description.value = product?.description || '';
    form.elements.price.value = product?.price ?? '';
    form.elements.available.value = String(product?.available ?? true);
    form.elements.active.value = String(product?.active ?? true);
    form.elements.variants.value = (product?.variants || []).map(item => `${item.label}|${item.price}`).join('\n');
    $('product-modal').hidden = false;
    form.elements.name.focus();
  }

  function parseVariants(raw, basePrice) {
    const lines = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length > 20) throw new Error('Maksimal 20 varian per menu.');
    const labels = new Set();
    return lines.map(line => {
      const separator = line.lastIndexOf('|');
      if (separator <= 0) throw new Error(`Format varian tidak sesuai: "${line}". Gunakan nama|harga.`);
      const label = line.slice(0, separator).trim();
      const rawPrice = line.slice(separator + 1).trim();
      const price = Number(rawPrice);
      if (!label || label.length > 80 || !rawPrice || !Number.isInteger(price) || price < 0) {
        throw new Error(`Nama atau harga varian tidak valid: "${line}".`);
      }
      if (labels.has(label.toLocaleLowerCase('id'))) throw new Error(`Varian "${label}" ditulis lebih dari sekali.`);
      labels.add(label.toLocaleLowerCase('id'));
      return { label, price };
    });
  }

  async function saveProduct(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('save-product-button');
    const values = new FormData(form);
    const name = String(values.get('name')).trim();
    const price = Number(values.get('price'));
    if (!name || !Number.isInteger(price) || price < 0) {
      $('product-form-error').textContent = 'Isi nama menu dan harga berupa bilangan bulat nol atau lebih.';
      return;
    }
    let variants;
    try {
      variants = parseVariants(String(values.get('variants') || ''), price);
    } catch (error) {
      $('product-form-error').textContent = error.message;
      return;
    }
    const product = {
      seller_id: state.user.id,
      category_id: String(values.get('category_id')),
      name,
      description: String(values.get('description') || '').trim(),
      price,
      available: values.get('available') === 'true',
      active: values.get('active') === 'true',
      variants
    };
    button.disabled = true;
    $('product-form-error').textContent = '';
    try {
      const id = String(values.get('id') || '');
      const result = id
        ? await state.client.from('products').update(product).eq('id', id).eq('seller_id', state.user.id)
        : await state.client.from('products').insert(product);
      if (result.error) throw result.error;
      $('product-modal').hidden = true;
      await loadProducts();
      notify(id ? 'Menu berhasil diperbarui.' : 'Menu baru berhasil ditambahkan.');
    } catch (error) {
      $('product-form-error').textContent = error.message || 'Menu gagal disimpan.';
    } finally {
      button.disabled = false;
    }
  }

  async function deleteProduct(id) {
    const product = state.products.find(item => item.id === id);
    if (!product || !confirm(`Hapus menu "${product.name}"?`)) return;
    try {
      const { error } = await state.client.from('products').delete()
        .eq('id', id).eq('seller_id', state.user.id);
      if (error) throw error;
      await loadProducts();
      notify('Menu berhasil dihapus.');
    } catch (error) {
      notify(error.message || 'Menu gagal dihapus.', true);
    }
  }

  function orderItemsMarkup(order) {
    return (order.order_items || []).map(item => `<li><span><b>${Number(item.quantity)}× ${ui.escape(item.product_name)}</b>${item.variant ? ` <small>(${ui.escape(item.variant)})</small>` : ''}${item.note ? `<small class="order-note">Catatan: ${ui.escape(item.note)}</small>` : ''}</span><strong>${ui.rupiah(item.unit_price * item.quantity)}</strong></li>`).join('');
  }

  function actionButtons(order) {
    const actions = {
      pending: [['confirmed', 'Konfirmasi'], ['rejected', 'Tolak']],
      confirmed: [['processing', 'Mulai proses'], ['rejected', 'Tolak']],
      processing: [['ready', 'Tandai siap diantar']],
      ready: [['completed', 'Tandai selesai']]
    }[order.status] || [];
    return actions.map(([status, label]) => `<button type="button" class="button ${status === 'rejected' ? 'button-danger-outline' : 'button-primary'} button-small" data-order-id="${ui.escape(order.id)}" data-next-status="${status}">${label}</button>`).join('');
  }

  function orderCard(order, highlight = false) {
    const status = ui.statusLabels[order.status] || order.status;
    return `<article class="order-card ${highlight ? 'order-new' : ''}"><div class="order-card-top"><div><div class="order-id-line"><b>#${ui.escape(order.id.slice(0, 8).toUpperCase())}</b><span class="pill status-${ui.escape(order.status)}">${ui.escape(status)}</span>${highlight ? '<span class="new-indicator">BARU</span>' : ''}</div><small>${ui.dateTime(order.created_at)} · ${ui.escape(ui.paymentLabels[order.payment_method] || order.payment_method)}</small></div><div class="order-table-number"><small>MEJA</small><b>${Number(order.table_number)}</b></div></div><div class="order-customer">${order.buyer_name ? `Pembeli: ${ui.escape(order.buyer_name)}` : 'Pembeli tanpa nama'}</div><ul class="order-items">${orderItemsMarkup(order)}</ul><div class="order-total"><span>Total pembayaran</span><b>${ui.rupiah(order.total)}</b></div>${actionButtons(order) ? `<div class="order-actions">${actionButtons(order)}</div>` : ''}</article>`;
  }

  function renderOrders() {
    if (!$('orders-list')) return;
    const orders = state.orders.filter(order => {
      if (state.orderFilter === 'open') return !['completed', 'rejected'].includes(order.status);
      if (state.orderFilter === 'completed') return order.status === 'completed';
      if (state.orderFilter === 'rejected') return order.status === 'rejected';
      return order.status === state.orderFilter;
    });
    $('orders-list').innerHTML = orders.map(order => orderCard(order, order.status === 'pending')).join('');
    $('orders-empty').hidden = orders.length > 0;
  }

  function renderDashboardOrders() {
    const orders = state.orders.filter(order => ['pending', 'confirmed', 'processing', 'ready'].includes(order.status)).slice(0, 4);
    $('dashboard-orders').innerHTML = orders.length
      ? orders.map(order => orderCard(order, order.status === 'pending')).join('')
      : '<div class="empty-inline">Belum ada pesanan yang perlu diproses.</div>';
  }

  function updatePendingBadge() {
    const count = state.orders.filter(order => order.status === 'pending').length;
    ['pending-badge', 'mobile-pending-badge'].forEach(id => {
      const badge = $(id);
      badge.hidden = count === 0;
      badge.textContent = count > 99 ? '99+' : String(count);
    });
  }

  function renderHistory() {
    if (!$('history-list')) return;
    const orders = state.historyOrders;
    $('history-count').textContent = String(orders.length);
    $('history-revenue').textContent = ui.rupiah(
      orders.filter(order => order.status === 'completed').reduce((sum, order) => sum + order.total, 0)
    );
    $('history-list').innerHTML = orders.map(order => orderCard(order)).join('');
    $('history-empty').hidden = orders.length > 0;
  }

  async function loadHistory() {
    const from = $('history-from').value;
    const to = $('history-to').value;
    let queryFrom = null;
    let queryTo = null;
    if (from) {
      const start = new Date(`${from}T00:00:00`);
      if (Number.isNaN(start.getTime())) throw new Error('Tanggal mulai tidak valid.');
      queryFrom = start.toISOString();
    }
    if (to) {
      const end = new Date(`${to}T00:00:00`);
      if (Number.isNaN(end.getTime())) throw new Error('Tanggal akhir tidak valid.');
      end.setDate(end.getDate() + 1);
      queryTo = end.toISOString();
    }
    if (from && to && from > to) throw new Error('Tanggal mulai tidak boleh melewati tanggal akhir.');
    const pageSize = 500;
    const all = [];
    for (let offset = 0; ; offset += pageSize) {
      let query = state.client.from('orders')
        .select('id,seller_id,table_number,buyer_name,status,payment_method,total,created_at,order_items(id,product_name,variant,quantity,unit_price,note)')
        .eq('seller_id', state.user.id)
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (queryFrom) query = query.gte('created_at', queryFrom);
      if (queryTo) query = query.lt('created_at', queryTo);
      const batch = ensure(await query);
      all.push(...batch);
      if (batch.length < pageSize) break;
    }
    state.historyOrders = all;
    renderHistory();
  }

  function qrMarkup(table) {
    const target = new URL('menu.html', location.href);
    target.searchParams.set('meja', table.code);
    const code = qrcode(0, 'M');
    code.addData(target.href);
    code.make();
    return `<article class="table-qr-card"><div class="table-qr-number">Meja ${Number(table.number)}</div>${code.createSvgTag(4, 0)}<small>Scan untuk memesan</small><button type="button" class="text-button" data-download-qr="${ui.escape(table.code)}" data-table-number="${Number(table.number)}">Unduh QR</button></article>`;
  }

  function renderTables() {
    if (!$('tables-list')) return;
    $('tables-list').innerHTML = state.tables.map(qrMarkup).join('') || '<div class="empty-inline">Belum ada nomor meja. Buat meja agar pembeli dapat memindai QR.</div>';
  }

  async function createTables(event) {
    event.preventDefault();
    const start = Number($('table-start').value);
    const count = Number($('table-count').value);
    const message = $('table-message');
    message.textContent = '';
    if (!Number.isInteger(start) || !Number.isInteger(count) || start < 1 || count < 1 || count > 100 || start + count - 1 > 9999) {
      message.textContent = 'Rentang nomor meja tidak valid. Maksimal 100 meja dalam satu kali proses.';
      return;
    }
    try {
      const numbers = new Set(state.tables.map(table => table.number));
      const missing = Array.from({ length: count }, (_, index) => start + index)
        .filter(number => !numbers.has(number))
        .map(number => ({ number }));
      if (missing.length) {
        const { error } = await state.client.from('tables').insert(missing);
        if (error) throw error;
      }
      await loadTables();
      message.textContent = missing.length ? `${missing.length} QR meja berhasil dibuat.` : 'Semua nomor meja dalam rentang ini sudah tersedia.';
    } catch (error) {
      message.textContent = error.message || 'QR meja gagal dibuat.';
    }
  }

  function downloadQr(code, number) {
    const card = [...document.querySelectorAll('.table-qr-card')].find(item =>
      item.querySelector('[data-download-qr]')?.dataset.downloadQr === code
    );
    const svg = card?.querySelector('svg');
    if (!svg) {
      notify('Gambar QR tidak ditemukan.', true);
      return;
    }
    const file = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = `digital-canteen-meja-${number}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function saveProfile(event) {
    event.preventDefault();
    const message = $('profile-message');
    const name = $('profile-name').value.trim();
    const email = $('profile-email').value.trim();
    message.textContent = '';
    if (name.length < 2) {
      message.textContent = 'Nama toko minimal 2 karakter.';
      return;
    }
    try {
      const { error } = await state.client.from('sellers').update({ name })
        .eq('id', state.user.id);
      if (error) throw error;
      state.seller.name = name;
      $('sidebar-seller-name').textContent = name;
      $('welcome-name').textContent = name;
      $('seller-avatar').textContent = name.charAt(0).toUpperCase();
      $('topbar-avatar').textContent = name.charAt(0).toUpperCase();
      if (email && email !== state.user.email) {
        const result = await state.client.auth.updateUser({ email });
        if (result.error) throw result.error;
        message.textContent = 'Nama toko disimpan. Periksa email untuk mengonfirmasi alamat email baru.';
      } else {
        message.textContent = 'Profil toko berhasil disimpan.';
      }
    } catch (error) {
      message.textContent = error.message || 'Profil gagal disimpan.';
    }
  }

  async function updatePassword(event) {
    event.preventDefault();
    const message = $('password-message');
    const password = new FormData(event.currentTarget).get('password');
    try {
      const { error } = await state.client.auth.updateUser({ password: String(password) });
      if (error) throw error;
      event.currentTarget.reset();
      message.textContent = 'Password berhasil diperbarui.';
    } catch (error) {
      message.textContent = error.message || 'Password gagal diperbarui.';
    }
  }

  async function updateOrderStatus(id, status, button) {
    button.disabled = true;
    try {
      const { error } = await state.client.rpc('seller_set_order_status', {
        p_order_id: id,
        p_status: status
      });
      if (error) throw error;
      await loadOrders();
      notify(`Status pesanan diperbarui: ${ui.statusLabels[status]}.`);
    } catch (error) {
      notify(error.message || 'Status pesanan gagal diperbarui.', true);
      button.disabled = false;
    }
  }

  function subscribeRealtime() {
    const connection = document.querySelector('.connection-state');
    state.realtime = state.client.channel(`seller-orders-${state.user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `seller_id=eq.${state.user.id}`
      }, payload => {
        if (payload.eventType === 'INSERT') notify('Pesanan baru diterima.');
        loadOrders()
          .then(() => state.view === 'history' ? loadHistory() : undefined)
          .catch(error => notify(error.message, true));
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          connection.innerHTML = '<span class="status-dot"></span>Database aktif';
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          connection.innerHTML = '<span class="status-dot status-dot-warn"></span>Realtime terputus';
        }
      });
  }

  document.querySelectorAll('[data-view]').forEach(button => {
    button.addEventListener('click', () => setView(button.dataset.view));
  });
  document.querySelectorAll('[data-view-link]').forEach(button => {
    button.addEventListener('click', () => setView(button.dataset.viewLink));
  });
  $('dashboard-add-product').addEventListener('click', () => {
    setView('products');
    openProductForm();
  });
  async function signOut() {
    try {
      const { error } = await state.client.auth.signOut();
      if (error) throw error;
      location.replace('seller.html');
    } catch (error) {
      notify(error.message || 'Tidak dapat keluar dari akun.', true);
    }
  }
  $('logout-button').addEventListener('click', signOut);
  $('account-logout').addEventListener('click', signOut);
  $('add-product-button').addEventListener('click', () => openProductForm());
  $('close-product-modal').addEventListener('click', () => { $('product-modal').hidden = true; });
  $('cancel-product').addEventListener('click', () => { $('product-modal').hidden = true; });
  $('product-form').addEventListener('submit', saveProduct);
  $('product-search').addEventListener('input', renderProducts);
  $('product-status-filter').addEventListener('change', renderProducts);
  ['products-table-wrap', 'products-mobile'].forEach(id => $(id).addEventListener('click', event => {
    const edit = event.target.closest('[data-product-edit]');
    const remove = event.target.closest('[data-product-delete]');
    if (edit) openProductForm(state.products.find(product => product.id === edit.dataset.productEdit));
    if (remove) deleteProduct(remove.dataset.productDelete);
  }));
  $('order-status-filters').addEventListener('click', event => {
    const button = event.target.closest('[data-order-filter]');
    if (!button) return;
    state.orderFilter = button.dataset.orderFilter;
    document.querySelectorAll('[data-order-filter]').forEach(item => item.classList.toggle('active', item === button));
    renderOrders();
  });
  document.querySelectorAll('#orders-list, #dashboard-orders, #history-list').forEach(list => {
    list.addEventListener('click', event => {
      const button = event.target.closest('[data-order-id][data-next-status]');
      if (button) updateOrderStatus(button.dataset.orderId, button.dataset.nextStatus, button);
    });
  });
  $('refresh-orders').addEventListener('click', () => loadOrders().catch(error => notify(error.message, true)));
  $('filter-history').addEventListener('click', () => loadHistory().catch(error => notify(error.message, true)));
  $('history-from').addEventListener('change', () => loadHistory().catch(error => notify(error.message, true)));
  $('history-to').addEventListener('change', () => loadHistory().catch(error => notify(error.message, true)));
  $('profile-form').addEventListener('submit', saveProfile);
  $('password-form').addEventListener('submit', updatePassword);
  $('table-form').addEventListener('submit', createTables);
  $('tables-list').addEventListener('click', event => {
    const button = event.target.closest('[data-download-qr]');
    if (button) downloadQr(button.dataset.downloadQr, button.dataset.tableNumber);
  });
  $('print-tables').addEventListener('click', () => window.print());
  $('product-modal').addEventListener('click', event => {
    if (event.target === $('product-modal')) $('product-modal').hidden = true;
  });

  initialize();
})();
