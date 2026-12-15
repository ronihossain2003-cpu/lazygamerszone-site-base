import { HttpError, hashPassword, verifyPassword, dummyVerify, signToken, verifyToken, hashCode, safeEqual, randomHex, randomInt, rateLimit } from './security.js';
import { sendCode } from './notify.js';
import * as v from './validate.js';
import { newSecret, verifyTotp, otpauthUrl } from './totp.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const PAYMENTS = ['cod', 'bkash', 'nagad'];
const STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'];
const CODE_TTL = 600, MAX_ATTEMPTS = 5, MAX_SENDS = 3;
const now = () => Math.floor(Date.now() / 1000);
const pub = (p) => ({
  id: p.id, name: p.name, category: p.category, price: p.price, oldPrice: p.old_price,
  discountPercent: p.old_price && p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0,
  inStock: p.stock > 0, warranty: p.warranty, description: p.description, imageUrl: p.image_url,
});
async function readBody(req) {
  const text = await req.text();
  if (text.length > 20000) throw new HttpError(413, 'Request too large');
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'Invalid JSON'); }
}
const bearer = (req) => (req.headers.get('authorization') || '').replace(/^Bearer /, '');

export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url);
      const res = await route(req, env, url);
      return res;
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      if (/UNIQUE|constraint/i.test(String(e.message))) return json({ error: 'That email or WhatsApp number is already in use' }, 409);
      console.error(e);
      return json({ error: 'Something went wrong' }, 500);
    }
  },
};

async function route(req, env, url) {
  const db = env.DB, m = req.method, p = url.pathname.replace(/\/+$/, '') || '/';
  let x;

  // ---------- shop ----------
  if (m === 'GET' && p === '/api/categories') return json((await db.prepare('select id,name,slug from categories order by name').all()).results);
  if (m === 'GET' && p === '/api/products') {
    let sql = 'select p.*, c.name category from products p join categories c on c.id=p.category_id where p.active=1'; const a = [];
    const q = url.searchParams;
    if (q.get('category')) { sql += ' and c.slug=?'; a.push(q.get('category')); }
    if (q.get('q')) { sql += ' and p.name like ?'; a.push('%' + q.get('q').slice(0, 60) + '%'); }
    sql += { price_asc: ' order by p.price asc', price_desc: ' order by p.price desc' }[q.get('sort')] || ' order by p.id desc';
    return json((await db.prepare(sql).bind(...a).all()).results.map(pub));
  }
  if (m === 'GET' && (x = /^\/api\/products\/(\d+)$/.exec(p))) {
    const r = await db.prepare('select p.*, c.name category from products p join categories c on c.id=p.category_id where p.id=? and p.active=1').bind(x[1]).first();
    if (!r) throw new HttpError(404, 'Product not found');
    return json(pub(r));
  }
  if (m === 'GET' && p === '/api/delivery') {
    const s = await settings(db);
    return json({ inside_dhaka: s.delivery_inside_dhaka || 0, outside_dhaka: s.delivery_outside_dhaka || 0 });
  }
  if (m === 'POST' && p === '/api/orders') return placeOrder(req, env);
  if (m === 'GET' && p === '/api/orders/track') {
    await rateLimit(env, req, 'track', 30, 600);
    const o = await db.prepare('select * from orders where number=? and phone=?').bind(url.searchParams.get('number') || '', url.searchParams.get('phone') || '').first();
    if (!o) throw new HttpError(404, 'No order found with that number and phone');
    const items = (await db.prepare('select name,unit_price,qty from order_items where order_id=?').bind(o.id).all()).results;
    return json({ number: o.number, status: o.status, paymentStatus: o.payment_status, total: o.total, courierTracking: o.courier_tracking, items });
  }
  if (m === 'POST' && p === '/api/payments/confirm') {
    if (!env.PAYMENT_WEBHOOK_SECRET || !safeEqual(req.headers.get('x-webhook-secret') || '', env.PAYMENT_WEBHOOK_SECRET)) throw new HttpError(401, 'Unauthorized');
    const b = await readBody(req);
    const o = await db.prepare('select * from orders where number=?').bind(String(b.number)).first();
    if (!o) throw new HttpError(404, 'Order not found');
    if (o.payment_status !== 'awaiting_payment') throw new HttpError(409, 'Order is not awaiting payment');
    if (b.amount !== o.total) throw new HttpError(400, 'Amount does not match the order total');
    await db.prepare("update orders set payment_status='paid', payment_ref=?, status='confirmed' where id=? and payment_status='awaiting_payment'").bind(String(b.transactionId || '').slice(0, 80), o.id).run();
    return json({ ok: true });
  }

  if (m === 'GET' && (x = /^\/api\/images\/([0-9a-f]{24})$/.exec(p))) {
    const r = await db.prepare('select mime,data from images where id=?').bind(x[1]).first();
    if (!r) throw new HttpError(404, 'Not found');
    return new Response(Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)), { headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" } });
  }

  // ---------- customer accounts ----------
  if (p.startsWith('/api/auth/')) return auth(req, env, p, m);

  // ---------- admin ----------
  if (p.startsWith('/api/admin/')) return admin(req, env, p, m);

  if (p.startsWith('/api/')) throw new HttpError(404, 'Not found');
  return env.ASSETS.fetch(req);
}

async function settings(db) {
  const o = {};
  for (const r of (await db.prepare('select key,value from settings').all()).results) o[r.key] = Number(r.value);
  return o;
}

// The server decides every price. Prices sent by the browser are ignored.
async function placeOrder(req, env) {
  const db = env.DB;
  await rateLimit(env, req, 'order', 30, 3600);
  const b = await readBody(req);
  const name = v.str(b.name, 'Name', 2, 80), phone = v.phone(b.phone), address = v.str(b.address, 'Address', 8, 300);
  if (!['inside_dhaka', 'outside_dhaka'].includes(b.area)) throw new HttpError(400, 'Choose inside Dhaka or outside Dhaka');
  if (!PAYMENTS.includes(b.paymentMethod)) throw new HttpError(400, 'Choose cash on delivery, bKash or Nagad');
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 20) throw new HttpError(400, 'Cart must have 1-20 items');
  const want = new Map();
  for (const it of b.items) {
    const id = v.int(it?.productId, 'productId', 1, 1e9), qty = v.int(it?.qty, 'qty', 1, 10);
    want.set(id, (want.get(id) || 0) + qty);
  }
  const tu = await verifyToken(bearer(req), env.USER_TOKEN_SECRET);
  const userId = tu?.role === 'user' ? tu.sub : null;
  let subtotal = 0; const lines = [];
  for (const [id, qty] of want) {
    const pr = await db.prepare('select * from products where id=? and active=1').bind(id).first();
    if (!pr) throw new HttpError(400, 'A product in your cart is no longer available');
    if (pr.stock < qty) throw new HttpError(409, `Not enough stock for ${pr.name}`);
    subtotal += pr.price * qty; lines.push({ pr, qty });
  }
  const delivery = (await settings(db))['delivery_' + b.area] || 0, total = subtotal + delivery;
  const paymentStatus = b.paymentMethod === 'cod' ? 'cash_on_delivery' : 'awaiting_payment';
  for (let attempt = 0; attempt < 5; attempt++) {
    const number = 'LGZ-' + randomInt(100000, 1000000);
    // One batch is one transaction: if stock runs out (CHECK fails) or the number clashes, nothing is saved.
    const stmts = [
      ...lines.map(({ pr, qty }) => db.prepare('update products set stock=stock-?1 where id=?2').bind(qty, pr.id)),
      db.prepare(`insert into orders(number,user_id,name,phone,address,area,subtotal,delivery_charge,total,payment_method,payment_status) values(?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(number, userId, name, phone, address, b.area, subtotal, delivery, total, b.paymentMethod, paymentStatus),
      ...lines.map(({ pr, qty }) => db.prepare('insert into order_items(order_id,product_id,name,unit_price,qty) values((select id from orders where number=?1),?2,?3,?4,?5)').bind(number, pr.id, pr.name, pr.price, qty)),
    ];
    try { await db.batch(stmts); } catch (e) {
      const msg = String(e.message);
      if (/CHECK/i.test(msg)) throw new HttpError(409, 'Not enough stock. Please reduce the quantity and try again.');
      if (/UNIQUE/i.test(msg)) continue;
      throw e;
    }
    return json({ number, subtotal, deliveryCharge: delivery, total, paymentMethod: b.paymentMethod, paymentStatus }, 201);
  }
  throw new HttpError(503, 'Could not create the order. Try again.');
}

async function auth(req, env, p, m) {
  const db = env.DB, secret = env.USER_TOKEN_SECRET;
  const whatsappRequired = env.REQUIRE_WHATSAPP !== 'false';
  const active = (u) => u.email_verified && (u.whatsapp_verified || !whatsappRequired);
  const token = (u) => signToken({ sub: u.id, role: 'user' }, secret, 7 * 86400);
  const channelOf = (c) => { if (!['email', 'whatsapp'].includes(c)) throw new HttpError(400, 'Choose email or whatsapp'); return c; };
  const byEmail = (e) => db.prepare('select * from users where email=?').bind(String(e || '').toLowerCase()).first();
  const byId = (id, ch) => ch === 'email' ? byEmail(id) : db.prepare('select * from users where whatsapp=?').bind(String(id || '').trim().replace(/^\+?88/, '')).first();
  const dev = (code) => (env.NOTIFY_MODE === 'dev' && code ? { devCode: code } : {});

  async function issueCode(u, channel, purpose) {
    const sent = (await db.prepare('select count(*) n from codes where user_id=? and channel=? and created_at>?').bind(u.id, channel, now() - 3600).first()).n;
    if (sent >= MAX_SENDS) throw new HttpError(429, 'Too many codes requested. Try again in an hour.');
    const code = String(randomInt(0, 1e6)).padStart(6, '0'), salt = randomHex(8);
    await db.batch([
      db.prepare('update codes set used=1 where user_id=? and channel=? and purpose=? and used=0').bind(u.id, channel, purpose),
      db.prepare('insert into codes(user_id,channel,purpose,code_hash,expires_at,created_at) values(?,?,?,?,?,?)').bind(u.id, channel, purpose, salt + ':' + (await hashCode(code, secret, salt)), now() + CODE_TTL, now()),
    ]);
    return sendCode(env, channel, channel === 'email' ? u.email : u.whatsapp, code);
  }
  async function checkCode(u, channel, purpose, code) {
    const c = await db.prepare('select * from codes where user_id=? and channel=? and purpose=? and used=0 order by id desc limit 1').bind(u.id, channel, purpose).first();
    if (!c || c.expires_at < now() || c.attempts >= MAX_ATTEMPTS) throw new HttpError(400, 'Code expired. Request a new one.');
    const [salt, h] = c.code_hash.split(':');
    if (!safeEqual(await hashCode(String(code || ''), secret, salt), h)) {
      await db.prepare('update codes set attempts=attempts+1 where id=?').bind(c.id).run();
      throw new HttpError(400, 'Wrong code');
    }
    const r = await db.prepare('update codes set used=1 where id=? and used=0').bind(c.id).run();
    if (!r.meta.changes) throw new HttpError(400, 'Wrong code');
  }
  const limit = () => rateLimit(env, req, 'auth', 20, 900);

  if (m === 'POST' && p === '/api/auth/signup') {
    await limit();
    const b = await readBody(req);
    const name = v.str(b.name, 'Name', 2, 80), email = v.email(b.email), whatsapp = v.phone(b.whatsapp, 'WhatsApp number'), password = v.str(b.password, 'Password', 8, 100);
    const exist = await db.prepare('select * from users where email=? or whatsapp=?').bind(email, whatsapp).first();
    if (exist && active(exist)) throw new HttpError(409, 'An account with this email or WhatsApp number already exists');
    const hash = await hashPassword(password); let u;
    if (exist) { await db.prepare('update users set name=?,email=?,whatsapp=?,password_hash=?,email_verified=0,whatsapp_verified=0 where id=?').bind(name, email, whatsapp, hash, exist.id).run(); u = await byEmail(email); }
    else { await db.prepare('insert into users(name,email,whatsapp,password_hash) values(?,?,?,?)').bind(name, email, whatsapp, hash).run(); u = await byEmail(email); }
    const code = await issueCode(u, 'email', 'signup');
    return json({ next: 'verify_email', ...dev(code) }, 201);
  }
  if (m === 'POST' && p === '/api/auth/verify') {
    await limit();
    const b = await readBody(req), channel = channelOf(b.channel), u = await byEmail(b.email);
    if (!u) throw new HttpError(400, 'Wrong code');
    await checkCode(u, channel, 'signup', b.code);
    await db.prepare(`update users set ${channel}_verified=1 where id=?`).bind(u.id).run();
    const fresh = await byEmail(b.email);
    if (active(fresh)) return json({ next: 'done', token: await token(fresh) });
    const code = await issueCode(fresh, 'whatsapp', 'signup');
    return json({ next: 'verify_whatsapp', ...dev(code) });
  }
  if (m === 'POST' && p === '/api/auth/resend') {
    await limit();
    const b = await readBody(req), channel = channelOf(b.channel), u = await byEmail(b.email);
    let code = null;
    if (u && !active(u) && (channel === 'email' || u.email_verified)) code = await issueCode(u, channel, 'signup');
    return json({ ok: true, ...dev(code) });
  }
  if (m === 'POST' && p === '/api/auth/login') {
    await limit();
    const b = await readBody(req), u = await byEmail(b.email);
    let ok;
    if (u) ok = await verifyPassword(String(b.password || ''), u.password_hash); else { await dummyVerify(String(b.password || '')); ok = false; }
    if (!u || !ok) throw new HttpError(401, 'Wrong email or password');
    if (!active(u)) throw new HttpError(403, 'Finish verifying your account first');
    return json({ token: await token(u) });
  }
  if (m === 'POST' && p === '/api/auth/login-code/request') {
    await limit();
    const b = await readBody(req), channel = channelOf(b.channel), u = await byId(b.identifier, channel);
    let code = null;
    if (u && active(u) && (channel === 'email' || u.whatsapp_verified)) code = await issueCode(u, channel, 'login');
    return json({ ok: true, ...dev(code) });
  }
  if (m === 'POST' && p === '/api/auth/login-code/verify') {
    await limit();
    const b = await readBody(req), channel = channelOf(b.channel), u = await byId(b.identifier, channel);
    if (!u || !active(u) || (channel === 'whatsapp' && !u.whatsapp_verified)) throw new HttpError(400, 'Wrong code');
    await checkCode(u, channel, 'login', b.code);
    return json({ token: await token(u) });
  }
  const t = await verifyToken(bearer(req), secret);
  if (!t || t.role !== 'user') throw new HttpError(401, 'Please log in');
  if (m === 'GET' && p === '/api/auth/me') return json(await db.prepare('select id,name,email,whatsapp from users where id=?').bind(t.sub).first());
  if (m === 'GET' && p === '/api/auth/me/orders') return json((await db.prepare('select number,status,payment_status,total,created_at from orders where user_id=? order by id desc').bind(t.sub).all()).results);
  throw new HttpError(404, 'Not found');
}

async function admin(req, env, p, m) {
  const db = env.DB;
  const log = (id, action, detail) => db.prepare('insert into activity_log(admin_id,action,detail) values(?,?,?)').bind(id, action, detail ? String(detail).slice(0, 300) : null).run();
  const secret = env.ADMIN_TOKEN_SECRET;
  if (m === 'POST' && p === '/api/admin/login') {
    await rateLimit(env, req, 'adminlogin', 10, 900);
    const b = await readBody(req);
    const a = await db.prepare('select * from admins where email=?').bind(String(b.email || '').toLowerCase()).first();
    let ok;
    if (a) ok = await verifyPassword(String(b.password || ''), a.password_hash); else { await dummyVerify(String(b.password || '')); ok = false; }
    if (!a || !ok) throw new HttpError(401, 'Wrong email, password or code');
    if (!a.totp_enabled) // first login: the admin must set up two-step verification before getting in
      return json({ setup: true, token: await signToken({ sub: a.id, role: a.role, setup: true }, secret, 900) });
    const step = await verifyTotp(a.totp_secret, b.code, a.totp_last);
    if (step == null) throw new HttpError(401, b.code ? 'Wrong email, password or code' : 'Enter the code from your authenticator app');
    const used = await db.prepare('update admins set totp_last=? where id=? and totp_last<?').bind(step, a.id, step).run();
    if (!used.meta.changes) throw new HttpError(401, 'Wrong email, password or code');
    await log(a.id, 'login');
    return json({ token: await signToken({ sub: a.id, role: a.role, mfa: true }, secret, 8 * 3600) });
  }
  const t = await verifyToken(bearer(req), secret);
  if (!t) throw new HttpError(401, 'Admin login required');
  if (t.setup && m === 'POST' && p === '/api/admin/2fa/setup') {
    const a = await db.prepare('select * from admins where id=?').bind(t.sub).first();
    if (!a || a.totp_enabled) throw new HttpError(409, 'Two-step verification is already on');
    const sec = newSecret();
    await db.prepare('update admins set totp_secret=? where id=?').bind(sec, a.id).run();
    return json({ secret: sec, otpauth: otpauthUrl(a.email, sec), account: a.email });
  }
  if (t.setup && m === 'POST' && p === '/api/admin/2fa/enable') {
    await rateLimit(env, req, 'adminlogin', 10, 900);
    const a = await db.prepare('select * from admins where id=?').bind(t.sub).first();
    const step = a?.totp_secret && !a.totp_enabled ? await verifyTotp(a.totp_secret, (await readBody(req)).code, 0) : null;
    if (step == null) throw new HttpError(400, 'Wrong code. Check the code in your app and try again.');
    await db.prepare('update admins set totp_enabled=1, totp_last=? where id=?').bind(step, a.id).run();
    await log(a.id, '2fa_enabled');
    return json({ token: await signToken({ sub: a.id, role: a.role, mfa: true }, secret, 8 * 3600) });
  }
  if (!t.mfa) throw new HttpError(401, 'Admin login required');
  let x;

  if (m === 'GET' && p === '/api/admin/dashboard') {
    const o = await db.prepare(`select count(*) orders, coalesce(sum(case when status not in ('cancelled','returned') then total end),0) sales from orders where date(created_at)=date('now')`).first();
    const low = (await db.prepare('select count(*) n from products where active=1 and stock<=5').first()).n;
    return json({ ordersToday: o.orders, salesToday: o.sales, lowStockItems: low });
  }
  if (m === 'GET' && p === '/api/admin/orders') {
    const status = new URL(req.url).searchParams.get('status');
    const rows = (status ? await db.prepare('select * from orders where status=? order by id desc limit 200').bind(status).all() : await db.prepare('select * from orders order by id desc limit 200').all()).results;
    const ids = rows.map((o) => o.id);
    const items = ids.length ? (await db.prepare(`select order_id,name,unit_price,qty from order_items where order_id in (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
    return json(rows.map((o) => ({ ...o, items: items.filter((i) => i.order_id === o.id).map(({ name, unit_price, qty }) => ({ name, unit_price, qty })) })));
  }
  if (m === 'PATCH' && (x = /^\/api\/admin\/orders\/([\w-]+)\/status$/.exec(p))) {
    const b = await readBody(req), status = String(b.status);
    if (!STATUSES.includes(status)) throw new HttpError(400, 'Unknown status');
    const o = await db.prepare('select * from orders where number=?').bind(x[1]).first();
    if (!o) throw new HttpError(404, 'Order not found');
    if (['cancelled', 'returned'].includes(o.status)) throw new HttpError(409, 'Cancelled or returned orders cannot change status');
    const items = (await db.prepare('select product_id,qty from order_items where order_id=?').bind(o.id).all()).results;
    const courier = b.courierTracking ? String(b.courierTracking).slice(0, 60) : o.courier_tracking;
    const restock = ['cancelled', 'returned'].includes(status)
      ? items.map((i) => db.prepare('update products set stock=stock+?1 where id=?2 and exists(select 1 from orders where id=?3 and status=?4)').bind(i.qty, i.product_id, o.id, o.status)) : [];
    await db.batch([...restock, db.prepare('update orders set status=?, courier_tracking=? where id=? and status=?').bind(status, courier, o.id, o.status)]);
    await log(t.sub, 'order_status', `${o.number} -> ${status}`);
    return json({ ok: true });
  }
  const imageUrl = (u) => {
    if (!u) return null; u = String(u).trim();
    if (!/^(https:\/\/\S{3,480}|\/api\/images\/[0-9a-f]{24})$/.test(u)) throw new HttpError(400, 'Image address must start with https:// or be an uploaded photo');
    return u;
  };
  if (m === 'POST' && p === '/api/admin/images') {
    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.length < 100 || buf.length > 400000) throw new HttpError(413, 'Photo must be under 400 KB. The admin page shrinks photos automatically.');
    const hd = (...b) => b.every((v, i) => buf[i] === v);
    const mime = hd(0xff, 0xd8, 0xff) ? 'image/jpeg' : hd(0x89, 0x50, 0x4e, 0x47) ? 'image/png' : hd(0x52, 0x49, 0x46, 0x46) && buf[8] === 0x57 && buf[9] === 0x45 ? 'image/webp' : null;
    if (!mime) throw new HttpError(400, 'Use a JPEG, PNG or WebP photo');
    let bin = ''; for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192));
    const id = randomHex(12);
    await db.prepare('insert into images(id,mime,data) values(?,?,?)').bind(id, mime, btoa(bin)).run();
    await log(t.sub, 'image_upload', id);
    return json({ url: '/api/images/' + id }, 201);
  }
  const fields = (b) => ({
    name: v.str(b.name, 'Name', 2, 120), cat: v.int(b.categoryId, 'categoryId', 1, 1e9), price: v.int(b.price, 'price', 0, 10e6),
    old: b.oldPrice == null ? null : v.int(b.oldPrice, 'oldPrice', 0, 10e6), stock: v.int(b.stock, 'stock', 0, 1e6),
    warranty: b.warranty ? String(b.warranty).slice(0, 80) : null, desc: b.description ? String(b.description).slice(0, 4000) : null, img: imageUrl(b.imageUrl),
  });
  if (m === 'GET' && p === '/api/admin/products') return json((await db.prepare('select * from products order by id desc').all()).results);
  if (m === 'POST' && p === '/api/admin/products') {
    const f = fields(await readBody(req));
    const r = await db.prepare('insert into products(name,category_id,price,old_price,stock,warranty,description,image_url) values(?,?,?,?,?,?,?,?)').bind(f.name, f.cat, f.price, f.old, f.stock, f.warranty, f.desc, f.img).run();
    await log(t.sub, 'product_create', f.name);
    return json({ id: r.meta.last_row_id }, 201);
  }
  if (m === 'PUT' && (x = /^\/api\/admin\/products\/(\d+)$/.exec(p))) {
    const f = fields(await readBody(req));
    const r = await db.prepare('update products set name=?,category_id=?,price=?,old_price=?,stock=?,warranty=?,description=?,image_url=? where id=?').bind(f.name, f.cat, f.price, f.old, f.stock, f.warranty, f.desc, f.img, x[1]).run();
    if (!r.meta.changes) throw new HttpError(404, 'Product not found');
    await log(t.sub, 'product_update', `${x[1]} ${f.name}`);
    return json({ ok: true });
  }
  if (m === 'PATCH' && (x = /^\/api\/admin\/products\/(\d+)\/active$/.exec(p))) {
    const b = await readBody(req);
    const r = await db.prepare('update products set active=? where id=?').bind(b.active ? 1 : 0, x[1]).run();
    if (!r.meta.changes) throw new HttpError(404, 'Product not found');
    await log(t.sub, 'product_active', `${x[1]} ${!!b.active}`);
    return json({ ok: true });
  }
  if (m === 'PUT' && p === '/api/admin/settings/delivery') {
    const b = await readBody(req);
    const up = 'insert into settings(key,value) values(?,?) on conflict(key) do update set value=excluded.value';
    await db.batch([db.prepare(up).bind('delivery_inside_dhaka', String(v.int(b.insideDhaka, 'insideDhaka', 0, 5000))), db.prepare(up).bind('delivery_outside_dhaka', String(v.int(b.outsideDhaka, 'outsideDhaka', 0, 5000)))]);
    await log(t.sub, 'delivery_settings');
    return json({ ok: true });
  }
  throw new HttpError(404, 'Not found');
}
