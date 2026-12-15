(() => {
  const $ = (s) => document.querySelector(s), app = $('#app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const taka = (n) => '৳' + Number(n || 0).toLocaleString('en-US');
  const STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'];
  const tok = { get: () => { try { return sessionStorage.getItem('lgz_admin'); } catch { return null; } }, set: (v) => { try { v ? sessionStorage.setItem('lgz_admin', v) : sessionStorage.removeItem('lgz_admin'); } catch {} } };
  const msg = (kind, t) => `<div class="msg ${kind}" role="${kind === 'err' ? 'alert' : 'status'}">${esc(t)}</div>`;
  const isSetup = () => { try { const t = tok.get(); return !!JSON.parse(atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).setup; } catch { return false; } };
  let editing = null, orderFilter = '', pending2fa = null;

  async function api(path, method = 'GET', body) {
    const headers = { 'content-type': 'application/json' };
    if (tok.get()) headers.authorization = 'Bearer ' + tok.get();
    const r = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && tok.get()) { tok.set(null); location.hash = ''; render(); }
    if (!r.ok) throw new Error(j.error || 'Something went wrong');
    return j;
  }
  const flash = (id, kind, t) => { const e = document.getElementById(id); if (e) e.innerHTML = msg(kind, t); };

  const views = {
    login() {
      app.innerHTML = `<form class="box center" data-form="login"><h1 style="margin:0">Admin login</h1><div id="m"></div>
        <label class="f">Email<input class="t" name="email" type="email" autocomplete="username" required></label>
        <label class="f">Password<input class="t" name="password" type="password" autocomplete="current-password" required></label>
        <label class="f">Authenticator code<input class="t" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="6 digits (leave empty on your first login)"></label><button class="btn">Log in</button></form>`;
    },
    async setup() {
      if (!pending2fa) pending2fa = await api('/admin/2fa/setup', 'POST');
      const k = pending2fa.secret.match(/.{1,4}/g).join(' ');
      app.innerHTML = `<form class="box center" data-form="enable2fa"><h1 style="margin:0">Set up two-step login</h1><div id="m"></div>
        <p>1. Install an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy).<br>2. Add a new account and choose <strong>enter a setup key</strong>.<br>3. Account: <strong>${esc(pending2fa.account)}</strong><br>Key: <strong style="word-break:break-all">${esc(k)}</strong><br>Type: time based.</p>
        <p>On the same phone, you can also <a href="${esc(pending2fa.otpauth)}">open the setup link</a>.</p>
        <label class="f">6-digit code from the app<input class="t" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label><button class="btn">Turn on and log in</button></form>`;
    },
    async dashboard() {
      const d = await api('/admin/dashboard');
      app.innerHTML = `<h2 class="sec">Today</h2><div class="stats"><div class="box stat">Orders today<strong>${d.ordersToday}</strong></div>
        <div class="box stat">Sales today<strong>${taka(d.salesToday)}</strong></div><div class="box stat">Low stock items<strong>${d.lowStockItems}</strong><a href="#products">Review products</a></div></div>`;
    },
    async orders() {
      const rows = await api('/admin/orders' + (orderFilter ? '?status=' + orderFilter : ''));
      app.innerHTML = `<div class="row"><h2 class="sec" style="flex:1;margin:12px 0">Orders</h2><label class="f">Show<select class="t" data-change="filter"><option value="">All</option>${STATUSES.map((s) => `<option${s === orderFilter ? ' selected' : ''}>${s}</option>`).join('')}</select></label></div>
        <div id="m"></div><div class="box scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Courier tracking</th><th></th></tr></thead><tbody>
        ${rows.map((o) => `<tr data-order="${esc(o.number)}"><td><strong>${esc(o.number)}</strong><br>${esc(o.created_at)}</td>
          <td>${esc(o.name)}<br>${esc(o.phone)}<br>${esc(o.address)}<br><span class="tag">${o.area === 'inside_dhaka' ? 'Inside Dhaka' : 'Outside Dhaka'}</span></td>
          <td>${o.items.map((i) => `${esc(i.name)} × ${i.qty}`).join('<br>')}</td><td>${taka(o.total)}<br><small>incl. ${taka(o.delivery_charge)} delivery</small></td>
          <td>${esc(o.payment_method)}<br><span class="tag">${esc(o.payment_status)}</span></td>
          <td><select class="t" name="status" aria-label="Status for ${esc(o.number)}">${STATUSES.map((s) => `<option${s === o.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
          <td><input class="t" name="courier" value="${esc(o.courier_tracking || '')}" aria-label="Courier tracking for ${esc(o.number)}"></td>
          <td><button class="btn sm" data-action="saveOrder">Save</button></td></tr>`).join('') || '<tr><td colspan="8">No orders yet.</td></tr>'}</tbody></table></div>`;
    },
    async products() {
      const [rows, cats] = await Promise.all([api('/admin/products'), api('/categories')]);
      const e = editing && (editing === 'new' ? {} : rows.find((p) => p.id === editing)) || null;
      const catName = (id) => cats.find((c) => c.id === id)?.name || '';
      app.innerHTML = `<div class="row"><h2 class="sec" style="flex:1;margin:12px 0">Products</h2><button class="btn green" data-action="newProduct">Add product</button></div><div id="m"></div>
        ${e ? `<form class="box" data-form="product" data-id="${e.id || ''}"><strong>${e.id ? 'Edit product' : 'Add product'}</strong><div class="form">
          <label class="f wide">Name<input class="t" name="name" value="${esc(e.name)}" required></label>
          <label class="f">Category<select class="t" name="categoryId">${cats.map((c) => `<option value="${c.id}"${c.id === e.category_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
          <label class="f">Price (৳)<input class="t" name="price" inputmode="numeric" value="${e.price ?? ''}" required></label>
          <label class="f">Old price (৳, optional)<input class="t" name="oldPrice" inputmode="numeric" value="${e.old_price ?? ''}"></label>
          <label class="f">Stock<input class="t" name="stock" inputmode="numeric" value="${e.stock ?? ''}" required></label>
          <label class="f">Warranty<input class="t" name="warranty" value="${esc(e.warranty)}"></label>
          <label class="f">Upload photo<input class="t" type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>
          <label class="f">Image address (filled in after upload)<input class="t" name="imageUrl" value="${esc(e.image_url)}"></label>
          <div class="wide" id="photoMsg">${e.image_url ? `<img src="${esc(e.image_url)}" alt="" height="80">` : ''}</div>
          <label class="f wide">Description<textarea class="t" name="description" rows="3">${esc(e.description)}</textarea></label></div>
          <div class="row"><button class="btn">Save product</button><button type="button" class="btn alt" data-action="cancelEdit">Cancel</button></div></form>` : ''}
        <div class="box scroll"><table><thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Shown</th><th></th></tr></thead><tbody>
        ${rows.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(catName(p.category_id))}</td><td>${taka(p.price)}${p.old_price ? ` <s>${taka(p.old_price)}</s>` : ''}</td>
          <td>${p.stock}${p.stock <= 5 ? ' <span class="tag off">low</span>' : ''}</td><td><span class="tag${p.active ? '' : ' off'}">${p.active ? 'Yes' : 'Hidden'}</span></td>
          <td class="row"><button class="btn alt sm" data-action="edit" data-id="${p.id}">Edit</button><button class="btn alt sm" data-action="toggle" data-id="${p.id}" data-active="${p.active ? 0 : 1}">${p.active ? 'Hide' : 'Show'}</button></td></tr>`).join('')}</tbody></table></div>`;
    },
    async settings() {
      const d = await api('/delivery');
      app.innerHTML = `<h2 class="sec">Delivery charges</h2><form class="box center" data-form="delivery"><div id="m"></div>
        <label class="f">Inside Dhaka (৳, 0 means free)<input class="t" name="insideDhaka" inputmode="numeric" value="${d.inside_dhaka}" required></label>
        <label class="f">Outside Dhaka (৳)<input class="t" name="outsideDhaka" inputmode="numeric" value="${d.outside_dhaka}" required></label><button class="btn">Save charges</button></form>`;
    },
  };

  async function render() {
    const logged = !!tok.get();
    $('#tabs').hidden = !logged; $('#logout').hidden = !logged;
    if (!logged) { pending2fa = null; return views.login(); }
    if (isSetup()) { $('#tabs').hidden = true; try { return await views.setup(); } catch (e) { app.innerHTML = msg('err', e.message); return; } }
    const name = (location.hash || '#dashboard').slice(1);
    document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + name));
    try { await (views[name] || views.dashboard)(); } catch (e) { app.innerHTML = msg('err', e.message); }
  }

  const num = (s) => (s === '' || s == null ? null : Number(s));
  const submits = {
    async login(f) { const d = Object.fromEntries(new FormData(f)); const r = await api('/admin/login', 'POST', d); tok.set(r.token); location.hash = '#dashboard'; render(); },
    async enable2fa(f) { const d = Object.fromEntries(new FormData(f)); const r = await api('/admin/2fa/enable', 'POST', { code: d.code }); pending2fa = null; tok.set(r.token); location.hash = '#dashboard'; render(); },
    async product(f) {
      const d = Object.fromEntries(new FormData(f));
      const body = { name: d.name, categoryId: num(d.categoryId), price: num(d.price), oldPrice: num(d.oldPrice), stock: num(d.stock), warranty: d.warranty || null, description: d.description || null, imageUrl: d.imageUrl || null };
      if (f.dataset.id) await api('/admin/products/' + f.dataset.id, 'PUT', body); else await api('/admin/products', 'POST', body);
      editing = null; await render(); flash('m', 'ok', 'Product saved.');
    },
    async delivery(f) { const d = Object.fromEntries(new FormData(f)); await api('/admin/settings/delivery', 'PUT', { insideDhaka: num(d.insideDhaka), outsideDhaka: num(d.outsideDhaka) }); flash('m', 'ok', 'Delivery charges saved.'); },
  };
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault();
    f.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try { await submits[f.dataset.form](f); } catch (err) { flash('m', 'err', err.message); }
    f.querySelectorAll('button').forEach((b) => { b.disabled = false; });
  });
  async function shrink(file) { // resize to at most 800 px and save as JPEG, so uploads stay small and fast
    const bmp = await createImageBitmap(file), k = Math.min(1, 800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
  }
  document.addEventListener('change', async (e) => {
    if (e.target.dataset.change === 'filter') { orderFilter = e.target.value; render(); }
    if (e.target.name === 'photo' && e.target.files[0]) {
      const box = document.getElementById('photoMsg'); box.textContent = 'Uploading...';
      try {
        const blob = await shrink(e.target.files[0]);
        const r = await fetch('/api/admin/images', { method: 'POST', headers: { 'content-type': 'image/jpeg', authorization: 'Bearer ' + tok.get() }, body: blob });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Upload failed');
        e.target.form.elements.imageUrl.value = j.url; box.innerHTML = `<img src="${esc(j.url)}" alt="" height="80"> Photo uploaded. Press Save product.`;
      } catch (err) { box.innerHTML = msg('err', err.message || 'Could not upload that photo'); }
    }
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-action]'); if (!b) return;
    const a = b.dataset.action;
    try {
      if (a === 'saveOrder') {
        const tr = b.closest('tr'); b.disabled = true;
        await api(`/admin/orders/${encodeURIComponent(tr.dataset.order)}/status`, 'PATCH', { status: tr.querySelector('[name=status]').value, courierTracking: tr.querySelector('[name=courier]').value });
        await render(); flash('m', 'ok', `Order ${tr.dataset.order} updated.`);
      } else if (a === 'newProduct') { editing = 'new'; render(); }
      else if (a === 'edit') { editing = Number(b.dataset.id); render(); }
      else if (a === 'cancelEdit') { editing = null; render(); }
      else if (a === 'toggle') { await api(`/admin/products/${b.dataset.id}/active`, 'PATCH', { active: b.dataset.active === '1' }); render(); }
    } catch (err) { b.disabled = false; flash('m', 'err', err.message); }
  });
  $('#logout').addEventListener('click', () => { tok.set(null); location.hash = ''; render(); });
  window.addEventListener('hashchange', render);
  render();
})();
