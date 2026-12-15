// Runs against `wrangler dev` on port 8799 with a freshly migrated local database (see README).
import assert from 'node:assert/strict';
import { currentCode } from '../src/totp.js';
const WA = process.env.WA === '1'; // run with the server started with REQUIRE_WHATSAPP=true
const base = process.env.BASE || 'http://127.0.0.1:8799';
let n = 0;
const call = async (method, path, body, token, headers = {}) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const ok = (t) => console.log('ok  ' + t);
let r = await call('GET', '/products'); assert.equal(r.status, 200); assert.equal(r.body.length, 5); ok('lists products');
const mouse = r.body.find((p) => p.name === 'X8 Gaming Mouse'); assert.equal(mouse.discountPercent, 34);
r = await call('GET', '/products?category=audio'); assert.equal(r.body.length, 1); ok('filters by category');
const page = await fetch(base + '/'); assert.equal(page.status, 200); assert.match(await page.text(), /Lazy Gamer Zone/); ok('serves the storefront page');
assert.ok((await fetch(base + '/')).headers.get('content-security-policy')); ok('sends security headers');

const order = { name: 'Rafi', phone: '01712345678', address: 'House 1, Road 2, Gazipur', area: 'outside_dhaka', paymentMethod: 'cod', items: [{ productId: mouse.id, qty: 2, price: 1 }] };
r = await call('POST', '/orders', order); assert.equal(r.status, 201); assert.equal(r.body.total, 1950 * 2 + 130); ok('server computes total, tampered price ignored');
const num = r.body.number;
r = await call('POST', '/orders', { ...order, items: [{ productId: mouse.id, qty: 10 }, { productId: mouse.id, qty: 10 }, { productId: mouse.id, qty: 10 }] }); assert.equal(r.status, 409); ok('refuses to oversell');
r = await call('POST', '/orders', { ...order, phone: '123' }); assert.equal(r.status, 400); ok('validates phone number');
r = await call('GET', `/orders/track?number=${num}&phone=01712345678`); assert.equal(r.body.status, 'pending');
r = await call('GET', `/orders/track?number=${num}&phone=01999999999`); assert.equal(r.status, 404); ok('tracking needs matching phone');

r = await call('POST', '/orders', { ...order, paymentMethod: 'bkash', items: [{ productId: 1, qty: 1 }] }); const bk = r.body; assert.equal(bk.paymentStatus, 'awaiting_payment');
r = await call('POST', '/payments/confirm', { number: bk.number, transactionId: 'T1', amount: bk.total }); assert.equal(r.status, 401);
r = await call('POST', '/payments/confirm', { number: bk.number, transactionId: 'T1', amount: 1 }, null, { 'x-webhook-secret': 'whsec' }); assert.equal(r.status, 400);
r = await call('POST', '/payments/confirm', { number: bk.number, transactionId: 'T1', amount: bk.total }, null, { 'x-webhook-secret': 'whsec' }); assert.equal(r.status, 200); ok('payment confirmed only with secret and exact amount');

r = await call('GET', '/admin/orders'); assert.equal(r.status, 401);
r = await call('POST', '/admin/login', { email: 'owner@example.com', password: 'wrong' }); assert.equal(r.status, 401);
r = await call('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery' }); assert.equal(r.status, 200); assert.equal(r.body.setup, true);
const setupToken = r.body.token;
r = await call('GET', '/admin/dashboard', null, setupToken); assert.equal(r.status, 401); ok('password alone does not open the admin');
r = await call('POST', '/admin/2fa/setup', null, setupToken); assert.equal(r.status, 200); const totp = r.body.secret; assert.match(totp, /^[A-Z2-7]{32}$/);
r = await call('POST', '/admin/2fa/enable', { code: '000000' }, setupToken); assert.equal(r.status, 400);
r = await call('POST', '/admin/2fa/enable', { code: await currentCode(totp) }, setupToken); assert.equal(r.status, 200); ok('two-step setup');
r = await call('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery' }); assert.equal(r.status, 401); assert.match(r.body.error, /authenticator/);
r = await call('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery', code: '123456' }); assert.equal(r.status, 401);
r = await call('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery', code: await currentCode(totp, Date.now()) }); assert.equal(r.status, 401); ok('a used code cannot be used again');
const nextCode = await currentCode(totp, Date.now() + 30000);
r = await call('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery', code: nextCode }); assert.equal(r.status, 200); const at = r.body.token; ok('admin login with authenticator code');
r = await call('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery', code: nextCode }); assert.equal(r.status, 401); ok('same code rejected the second time');
r = await call('GET', '/admin/dashboard', null, at); assert.ok(r.body.ordersToday >= 2);
r = await call('GET', '/admin/orders', null, at); assert.equal(r.body.find((o) => o.number === num).items[0].qty, 2); ok('admin sees orders with items');
const stock = async () => (await call('GET', '/admin/products', null, at)).body.find((p) => p.id === mouse.id).stock;
const before = await stock();
r = await call('PATCH', `/admin/orders/${num}/status`, { status: 'cancelled' }, at); assert.equal(r.status, 200); assert.equal(await stock(), before + 2); ok('cancel restores stock');
r = await call('PATCH', `/admin/orders/${num}/status`, { status: 'confirmed' }, at); assert.equal(r.status, 409);
r = await call('POST', '/admin/products', { name: 'New cable', categoryId: 4, price: 250, oldPrice: 350, stock: 10 }, at); assert.equal(r.status, 201); ok('admin adds product');
r = await call('POST', '/admin/products', { name: 'Bad image', categoryId: 4, price: 250, stock: 1, imageUrl: 'javascript:alert(1)' }, at); assert.equal(r.status, 400); ok('rejects unsafe image address');
const png = new Uint8Array(400); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const up = await fetch(base + '/api/admin/images', { method: 'POST', headers: { 'content-type': 'image/png', authorization: 'Bearer ' + at }, body: png }); const upj = await up.json(); assert.equal(up.status, 201);
const got = await fetch(base + upj.url); assert.equal(got.status, 200); assert.equal(got.headers.get('content-type'), 'image/png'); assert.equal((await got.arrayBuffer()).byteLength, 400); ok('photo upload and serving');
const bad = await fetch(base + '/api/admin/images', { method: 'POST', headers: { authorization: 'Bearer ' + at }, body: new TextEncoder().encode('<svg onload=alert(1)>'.repeat(10)) }); assert.equal(bad.status, 400); ok('rejects non-photo uploads');
const noauth = await fetch(base + '/api/admin/images', { method: 'POST', body: png }); assert.equal(noauth.status, 401);
r = await call('POST', '/admin/products', { name: 'With photo', categoryId: 4, price: 300, stock: 3, imageUrl: upj.url }, at); assert.equal(r.status, 201);
r = await call('GET', '/products?q=With%20photo'); assert.equal(r.body[0].imageUrl, upj.url); ok('product shows uploaded photo');

const email = `rafi${Date.now()}@example.com`, su = { name: 'Rafi', email, whatsapp: '0171' + String(Date.now()).slice(-7), password: 'longpassword1' };
r = await call('POST', '/auth/signup', su); assert.equal(r.status, 201); let code = r.body.devCode;
r = await call('POST', '/auth/verify', { email, channel: 'email', code: code === '000000' ? '111111' : '000000' }); assert.equal(r.status, 400); ok('wrong code rejected');
r = await call('POST', '/auth/login', { email, password: su.password }); assert.equal(r.status, 403); ok('cannot log in before verifying');
r = await call('POST', '/auth/verify', { email, channel: 'email', code });
if (WA) { assert.equal(r.body.next, 'verify_whatsapp'); r = await call('POST', '/auth/verify', { email, channel: 'whatsapp', code: r.body.devCode }); }
assert.equal(r.body.next, 'done'); const ut = r.body.token; ok(WA ? 'sign up with email then WhatsApp codes' : 'sign up with email code');
r = await call('GET', '/auth/me', null, ut); assert.equal(r.body.email, email);
r = await call('GET', '/admin/orders', null, ut); assert.equal(r.status, 401); ok('customer token cannot reach admin');
r = await call('POST', '/auth/login', { email, password: su.password }); assert.equal(r.status, 200); ok('password login');
if (WA) {
  r = await call('POST', '/auth/login-code/request', { channel: 'whatsapp', identifier: '+88' + su.whatsapp }); code = r.body.devCode;
  r = await call('POST', '/auth/login-code/verify', { channel: 'whatsapp', identifier: su.whatsapp, code }); assert.equal(r.status, 200); ok('login with WhatsApp code');
} else {
  r = await call('POST', '/auth/login-code/request', { channel: 'whatsapp', identifier: su.whatsapp }); assert.equal(r.body.devCode, undefined); ok('WhatsApp codes are not sent to unverified numbers');
  r = await call('POST', '/auth/login-code/request', { channel: 'email', identifier: email }); code = r.body.devCode;
  r = await call('POST', '/auth/login-code/verify', { channel: 'email', identifier: email, code }); assert.equal(r.status, 200); ok('login with email code');
}
r = await call('POST', '/auth/login-code/request', { channel: 'email', identifier: 'nobody@example.com' }); assert.equal(r.status, 200); assert.equal(r.body.devCode, undefined); ok('unknown account gets the same answer');
await call('POST', '/orders', { ...order, items: [{ productId: 1, qty: 1 }] }, ut);
r = await call('GET', '/auth/me/orders', null, ut); assert.equal(r.body.length, 1); ok('orders attach to the logged-in customer');
for (let i = 0; i < 3; i++) r = await call('POST', '/auth/login-code/request', { channel: 'email', identifier: email });
assert.equal(r.status, 429); ok('code requests limited to 3 per hour');
console.log('\nAll checks passed');
