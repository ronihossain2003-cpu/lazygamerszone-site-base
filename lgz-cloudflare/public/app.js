(() => {
  const $ = (s) => document.querySelector(s);
  const app = $('#app');
  const cfg = window.LGZ || {};
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const taka = (n) => '৳' + Number(n).toLocaleString('en-US');
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del: (k) => { try { localStorage.removeItem(k); } catch {} },
  };
  const token = () => store.get('lgz_token', null);

  async function api(path, opt = {}) {
    const headers = { 'content-type': 'application/json' };
    if (token()) headers.authorization = 'Bearer ' + token();
    const r = await fetch('/api' + path, { method: opt.method || 'GET', headers, body: opt.body ? JSON.stringify(opt.body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
    return j;
  }

  // ---- cart (ids and quantities only; the server decides prices) ----
  const cart = {
    items: () => store.get('lgz_cart', []),
    save: (i) => { store.set('lgz_cart', i); badge(); },
    add(id, qty = 1) { const i = cart.items(); const l = i.find((x) => x.id === id); if (l) l.qty = Math.min(10, l.qty + qty); else i.push({ id, qty }); cart.save(i); },
    set(id, qty) { cart.save(cart.items().map((x) => (x.id === id ? { id, qty } : x)).filter((x) => x.qty > 0)); },
    clear: () => cart.save([]),
    count: () => cart.items().reduce((n, x) => n + x.qty, 0),
  };
  const badge = () => { $('#cartCount').textContent = cart.count(); };
  const account = () => { $('#accountLink').textContent = token() ? 'My account' : 'Login / Register'; $('#accountLink').setAttribute('href', token() ? '#/account' : '#/login'); };

  const productCard = (p) => `<article class="pc">${p.discountPercent ? `<span class="off">-${p.discountPercent}%</span>` : ''}
    <a class="ph" href="#/product/${p.id}" aria-label="${esc(p.name)}">${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="" loading="lazy">` : 'Product photo'}</a>
    <a class="nm" href="#/product/${p.id}">${esc(p.name)}</a>
    <div class="price">${taka(p.price)}${p.oldPrice > p.price ? `<s>${taka(p.oldPrice)}</s>` : ''}</div>
    ${p.inStock ? `<button class="btn" data-action="add" data-id="${p.id}">Add to cart</button>` : '<button class="btn alt" disabled>Out of stock</button>'}</article>`;

  const state = { cats: [], pending: null };
  const notice = (kind, text) => `<div class="msg ${kind}" role="${kind === 'err' ? 'alert' : 'status'}">${esc(text)}</div>`;
  const loading = () => { app.innerHTML = '<p>Loading...</p>'; };

  // ---- pages ----
  const pages = {
    async home() {
      const [products] = await Promise.all([api('/products')]);
      app.innerHTML = `<section class="hero"><span class="pill">Premium gaming store</span><h1>PLAY <span>BIGGER</span></h1>
        <div>Top gaming gear and gadgets at the best price in Bangladesh</div><a class="btn green" href="#/shop">Shop now</a></section>
        <div class="cats">${state.cats.map((c) => `<a class="cat" href="#/category/${esc(c.slug)}">${esc(c.name)}</a>`).join('')}<a class="cat" href="#/shop">View all</a></div>
        <h2 class="sec">Trending products</h2><div class="grid">${products.slice(0, 10).map(productCard).join('') || '<p>Products are coming soon.</p>'}</div>
        <div class="trust"><div class="box"><strong>100% genuine products</strong>Shop with confidence</div><div class="box"><strong>Fast and reliable delivery</strong>Across Bangladesh</div>
        <div class="box"><strong>Dedicated support</strong>Always here for you</div><div class="box"><strong>7 days easy return</strong>No hassle</div>
        <div class="box offer"><strong>Deals on gaming gear</strong>Earbuds, mice, gadgets and more<a class="btn green" href="#/shop">See all products</a></div></div>`;
    },
    async list(arg, kind) {
      const q = kind === 'search' ? '?q=' + encodeURIComponent(arg) : kind === 'category' ? '?category=' + encodeURIComponent(arg) : '';
      const sort = store.get('lgz_sort', '');
      const products = await api('/products' + (q ? q + (sort ? '&sort=' + sort : '') : sort ? '?sort=' + sort : ''));
      const title = kind === 'search' ? `Results for "${arg}"` : kind === 'category' ? (state.cats.find((c) => c.slug === arg)?.name || 'Category') : 'All products';
      app.innerHTML = `<div class="row"><h2 class="sec" style="flex:1;margin:12px 0">${esc(title)}</h2>
        <label class="f">Sort<select class="t" data-change="sort"><option value="">Newest</option><option value="price_asc"${sort === 'price_asc' ? ' selected' : ''}>Price: low to high</option><option value="price_desc"${sort === 'price_desc' ? ' selected' : ''}>Price: high to low</option></select></label></div>
        <div class="grid">${products.map(productCard).join('') || '<p>No products found.</p>'}</div>`;
    },
    async product(id) {
      const p = await api('/products/' + encodeURIComponent(id));
      document.title = p.name + ' | Lazy Gamer Zone';
      app.innerHTML = `<div class="two"><div class="ph" style="min-height:320px">${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="${esc(p.name)}">` : 'Product photo'}</div>
        <div class="box"><h1 style="margin:0">${esc(p.name)}</h1><div class="big">${taka(p.price)}${p.oldPrice > p.price ? ` <s style="font-size:18px;font-weight:400;color:var(--muted)">${taka(p.oldPrice)}</s>` : ''}</div>
        ${p.discountPercent ? `<div>You save ${p.discountPercent}%</div>` : ''}<div>${p.inStock ? 'In stock' : 'Out of stock'}${p.warranty && !p.warranty.startsWith('[') ? ` · Warranty: ${esc(p.warranty)}` : ''}</div>
        ${p.description ? `<p>${esc(p.description)}</p>` : ''}
        ${p.inStock ? `<button class="btn" data-action="add" data-id="${p.id}">Add to cart</button><button class="btn green" data-action="buy" data-id="${p.id}">Buy now</button>` : ''}</div></div>`;
    },
    async cart() {
      const lines = cart.items();
      if (!lines.length) { app.innerHTML = '<h2 class="sec">Your cart</h2><p>Your cart is empty.</p><a class="btn" href="#/shop">Browse products</a>'; return; }
      const all = await api('/products');
      const rows = lines.map((l) => ({ ...l, p: all.find((p) => p.id === l.id) })).filter((r) => r.p);
      cart.save(rows.map((r) => ({ id: r.id, qty: r.qty })));
      const sub = rows.reduce((n, r) => n + r.p.price * r.qty, 0);
      app.innerHTML = `<h2 class="sec">Your cart</h2><div class="box scroll"><table><thead><tr><th>Product</th><th>Price</th><th>Quantity</th><th>Total</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td><a href="#/product/${r.id}">${esc(r.p.name)}</a></td><td>${taka(r.p.price)}</td>
        <td><span class="qty"><button class="btn alt" data-action="dec" data-id="${r.id}" aria-label="Fewer">-</button><span>${r.qty}</span><button class="btn alt" data-action="inc" data-id="${r.id}" aria-label="More">+</button></span></td>
        <td>${taka(r.p.price * r.qty)}</td><td><button class="btn alt" data-action="remove" data-id="${r.id}">Remove</button></td></tr>`).join('')}</tbody></table>
        <div class="row"><strong style="flex:1">Subtotal: ${taka(sub)}</strong><span>Delivery is added at checkout.</span><a class="btn green" href="#/checkout">Checkout</a></div></div>`;
    },
    async checkout() {
      const lines = cart.items();
      if (!lines.length) { location.hash = '#/cart'; return; }
      const [all, del] = await Promise.all([api('/products'), api('/delivery')]);
      const rows = lines.map((l) => ({ ...l, p: all.find((p) => p.id === l.id) })).filter((r) => r.p);
      const sub = rows.reduce((n, r) => n + r.p.price * r.qty, 0);
      state.del = del; state.sub = sub;
      app.innerHTML = `<h2 class="sec">Checkout</h2><div class="two"><form class="box" data-form="order" novalidate><div id="orderMsg"></div>
        <label class="f">Full name<input class="t" name="name" autocomplete="name" required></label>
        <label class="f">Mobile number<input class="t" name="phone" inputmode="tel" autocomplete="tel" placeholder="01XXXXXXXXX" required></label>
        <label class="f">Delivery address<textarea class="t" name="address" rows="3" autocomplete="street-address" required></textarea></label>
        <fieldset class="row" style="border:0;padding:0"><legend><strong>Delivery area</strong></legend>
          <label class="opt"><input type="radio" name="area" value="inside_dhaka" checked> Inside Dhaka (${del.inside_dhaka ? taka(del.inside_dhaka) : 'Free'})</label>
          <label class="opt"><input type="radio" name="area" value="outside_dhaka"> Outside Dhaka (${taka(del.outside_dhaka)})</label></fieldset>
        <fieldset class="row" style="border:0;padding:0"><legend><strong>Payment</strong></legend>
          <label class="opt"><input type="radio" name="paymentMethod" value="cod" checked> Cash on delivery</label>
          ${cfg.ONLINE_PAYMENTS ? '<label class="opt"><input type="radio" name="paymentMethod" value="bkash"> bKash</label><label class="opt"><input type="radio" name="paymentMethod" value="nagad"> Nagad</label>' : ''}</fieldset>
        <button class="btn green block">Place order</button></form>
        <div class="box"><strong>Order summary</strong>${rows.map((r) => `<div class="row"><span style="flex:1">${esc(r.p.name)} × ${r.qty}</span><span>${taka(r.p.price * r.qty)}</span></div>`).join('')}
        <div class="row"><span style="flex:1">Subtotal</span><span>${taka(sub)}</span></div><div class="row"><span style="flex:1">Delivery</span><span id="delLine">${del.inside_dhaka ? taka(del.inside_dhaka) : 'Free'}</span></div>
        <div class="row"><strong style="flex:1">Total</strong><strong id="totLine">${taka(sub + del.inside_dhaka)}</strong></div></div></div>`;
    },
    async done(number) {
      app.innerHTML = `<div class="box center"><h2 style="margin:0">Order placed</h2>${notice('ok', 'Thank you! Your order number is ' + number + '.')}
        <p>Keep this number. You can track your order with it and your mobile number.</p><a class="btn" href="#/track">Track order</a><a class="btn alt" href="#/">Keep shopping</a></div>`;
    },
    async track() {
      app.innerHTML = `<form class="box center" data-form="track"><h2 style="margin:0">Track your order</h2><div id="trackMsg"></div>
        <label class="f">Order number<input class="t" name="number" placeholder="LGZ-123456" required></label>
        <label class="f">Mobile number used for the order<input class="t" name="phone" inputmode="tel" required></label><button class="btn">Track order</button></form>`;
    },
    async login() {
      app.innerHTML = `<div class="box center"><h2 style="margin:0">Log in</h2><div id="loginMsg"></div>
        <form class="box" data-form="login" style="box-shadow:none;padding:0"><label class="f">Email<input class="t" name="email" type="email" autocomplete="email" required></label>
        <label class="f">Password<input class="t" name="password" type="password" autocomplete="current-password" required></label><button class="btn">Log in</button></form>
        <hr style="width:100%;border:0;border-top:1px solid var(--line)"><strong>Or log in with a code</strong>
        <form class="box" data-form="codeRequest" style="box-shadow:none;padding:0"><label class="f">Send the code to<select class="t" name="channel"><option value="email">Email</option>${cfg.WHATSAPP_VERIFY ? '<option value="whatsapp">WhatsApp</option>' : ''}</select></label>
        <label class="f">Email or WhatsApp number<input class="t" name="identifier" required></label><button class="btn alt">Send code</button></form>
        <a href="#/signup">New here? Create an account</a></div>`;
    },
    async codeLogin() {
      const p = state.pending;
      if (!p) { location.hash = '#/login'; return; }
      app.innerHTML = `<form class="box center" data-form="codeVerify"><h2 style="margin:0">Enter your code</h2><div id="codeMsg">${notice('', 'If an account exists, we sent a 6-digit code to ' + p.identifier + '.')}</div>
        <label class="f">6-digit code<input class="t" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label><button class="btn">Log in</button></form>`;
    },
    async signup() {
      app.innerHTML = `<form class="box center" data-form="signup" novalidate><h2 style="margin:0">Create your account</h2><div id="signupMsg"></div>
        <label class="f">Full name<input class="t" name="name" autocomplete="name" required></label><label class="f">Email<input class="t" name="email" type="email" autocomplete="email" required></label>
        <label class="f">WhatsApp number<input class="t" name="whatsapp" inputmode="tel" placeholder="01XXXXXXXXX" required></label>
        <label class="f">Password (at least 8 characters)<input class="t" name="password" type="password" autocomplete="new-password" minlength="8" required></label>
        <div>${cfg.WHATSAPP_VERIFY ? 'We will confirm your email first, then your WhatsApp number.' : 'We will email you a code to confirm your address. We use your WhatsApp number for delivery updates.'}</div><button class="btn">Send email code</button><a href="#/login">Already have an account? Log in</a></form>`;
    },
    async verify() {
      const p = state.pending;
      if (!p || !p.step) { location.hash = '#/signup'; return; }
      const word = p.step === 'email' ? 'email' : 'WhatsApp number';
      app.innerHTML = `<form class="box center" data-form="verify"><h2 style="margin:0">Confirm your ${word}</h2><div id="verifyMsg">${notice('', 'We sent a 6-digit code to your ' + word + '.')}</div>
        <label class="f">6-digit code<input class="t" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label>
        <button class="btn">Confirm ${word}</button><button type="button" class="btn alt" data-action="resend">Send a new code</button></form>`;
    },
    async account() {
      if (!token()) { location.hash = '#/login'; return; }
      const [me, orders] = await Promise.all([api('/auth/me'), api('/auth/me/orders')]);
      app.innerHTML = `<h2 class="sec">My account</h2><div class="two"><div class="box"><strong>${esc(me.name)}</strong><span>${esc(me.email)}</span><span>${esc(me.whatsapp)}</span><button class="btn alt" data-action="logout">Log out</button></div>
        <div class="box scroll"><strong>My orders</strong>${orders.length ? `<table><thead><tr><th>Order</th><th>Status</th><th>Total</th></tr></thead><tbody>${orders.map((o) => `<tr><td>${esc(o.number)}</td><td>${esc(o.status)}</td><td>${taka(o.total)}</td></tr>`).join('')}</tbody></table>` : '<p>No orders yet.</p>'}</div></div>`;
    },
  };

  async function route() {
    const [, name, arg] = (location.hash || '#/').split('/').map(decodeURIComponent);
    window.scrollTo(0, 0);
    document.title = 'Lazy Gamer Zone | Gaming and mobile accessories in Bangladesh';
    document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === location.hash));
    loading();
    try {
      if (!name) await pages.home();
      else if (name === 'shop') await pages.list('', 'all');
      else if (name === 'category') await pages.list(arg, 'category');
      else if (name === 'search') await pages.list(arg, 'search');
      else if (name === 'product') await pages.product(arg);
      else if (name === 'done') await pages.done(arg);
      else if (name === 'code') await pages.codeLogin();
      else if (pages[name]) await pages[name]();
      else app.innerHTML = '<p>Page not found.</p><a class="btn" href="#/">Go home</a>';
    } catch (e) {
      app.innerHTML = notice('err', e.message) + '<p><a class="btn" href="#/">Go home</a></p>';
    }
  }

  // ---- events ----
  const fd = (form) => Object.fromEntries(new FormData(form));
  const show = (id, kind, text) => { const el = document.getElementById(id); if (el) el.innerHTML = notice(kind, text); };
  const busy = (form, on) => form.querySelectorAll('button').forEach((b) => { b.disabled = on; });

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    const id = Number(b.dataset.id), a = b.dataset.action;
    if (a === 'add') { cart.add(id); b.textContent = 'Added'; setTimeout(() => { b.textContent = 'Add to cart'; }, 1200); }
    else if (a === 'buy') { cart.add(id); location.hash = '#/checkout'; }
    else if (a === 'inc' || a === 'dec') { const l = cart.items().find((x) => x.id === id); cart.set(id, Math.min(10, (l?.qty || 1) + (a === 'inc' ? 1 : -1))); route(); }
    else if (a === 'remove') { cart.set(id, 0); route(); }
    else if (a === 'logout') { store.del('lgz_token'); account(); location.hash = '#/'; }
    else if (a === 'resend') {
      try { await api('/auth/resend', { method: 'POST', body: { email: state.pending.email, channel: state.pending.step } }); show('verifyMsg', 'ok', 'A new code is on its way.'); }
      catch (err) { show('verifyMsg', 'err', err.message); }
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.dataset.change === 'sort') { store.set('lgz_sort', e.target.value); route(); }
    if (e.target.name === 'area' && state.del) {
      const c = state.del[e.target.value];
      $('#delLine').textContent = c ? taka(c) : 'Free'; $('#totLine').textContent = taka(state.sub + c);
    }
  });

  const submit = {
    search(f) { location.hash = '#/search/' + encodeURIComponent(fd(f).q.trim()); },
    async order(f) {
      const d = fd(f);
      const items = cart.items().map((x) => ({ productId: x.id, qty: x.qty }));
      const r = await api('/orders', { method: 'POST', body: { name: d.name, phone: d.phone, address: d.address, area: d.area, paymentMethod: d.paymentMethod, items } });
      cart.clear(); location.hash = '#/done/' + r.number;
    },
    async track(f) {
      const d = fd(f);
      const o = await api(`/orders/track?number=${encodeURIComponent(d.number.trim())}&phone=${encodeURIComponent(d.phone.trim())}`);
      show('trackMsg', 'ok', `Order ${o.number}: ${o.status}. Total ${taka(o.total)}.${o.courierTracking ? ' Courier tracking: ' + o.courierTracking : ''}`);
    },
    async login(f) { const r = await api('/auth/login', { method: 'POST', body: fd(f) }); store.set('lgz_token', r.token); account(); location.hash = '#/account'; },
    async codeRequest(f) {
      const d = fd(f); await api('/auth/login-code/request', { method: 'POST', body: d });
      state.pending = { channel: d.channel, identifier: d.identifier }; location.hash = '#/code';
    },
    async codeVerify(f) {
      const p = state.pending; const r = await api('/auth/login-code/verify', { method: 'POST', body: { ...p, code: fd(f).code } });
      store.set('lgz_token', r.token); state.pending = null; account(); location.hash = '#/account';
    },
    async signup(f) {
      const d = fd(f); await api('/auth/signup', { method: 'POST', body: d });
      state.pending = { email: d.email.trim().toLowerCase(), step: 'email' }; location.hash = '#/verify'; route();
    },
    async verify(f) {
      const p = state.pending; const r = await api('/auth/verify', { method: 'POST', body: { email: p.email, channel: p.step, code: fd(f).code } });
      if (r.next === 'verify_whatsapp') { p.step = 'whatsapp'; route(); }
      else { store.set('lgz_token', r.token); state.pending = null; account(); location.hash = '#/account'; }
    },
  };
  const msgId = { order: 'orderMsg', track: 'trackMsg', login: 'loginMsg', codeRequest: 'loginMsg', codeVerify: 'codeMsg', signup: 'signupMsg', verify: 'verifyMsg' };
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    const name = f.dataset.form;
    busy(f, true);
    try { await submit[name](f); } catch (err) { show(msgId[name], 'err', err.message); }
    busy(f, false);
  });

  window.addEventListener('hashchange', route);
  (async () => {
    $('#footPhone').textContent = cfg.PHONE || '';
    badge(); account();
    try {
      state.cats = await api('/categories');
      $('#nav').innerHTML = '<a href="#/">Home</a><a href="#/shop">All products</a>' + state.cats.map((c) => `<a href="#/category/${esc(c.slug)}">${esc(c.name)}</a>`).join('');
    } catch {}
    route();
  })();
})();
