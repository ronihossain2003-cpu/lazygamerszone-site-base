// Uses only the Web Crypto API, so it runs on Cloudflare Workers and in Node 20+.
const enc = new TextEncoder();
const ITER = 100000; // Cloudflare's maximum for PBKDF2
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (h) => parseInt(h, 16));
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function pbkdf2(pw, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
}
export async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${hex(salt)}$${hex(await pbkdf2(pw, salt, ITER))}`;
}
export async function verifyPassword(pw, stored) {
  const [t, it, s, h] = String(stored).split('$');
  if (t !== 'pbkdf2' || !s || !h) return false;
  return safeEqual(hex(await pbkdf2(String(pw), unhex(s), Number(it))), h);
}
let dummy;
export async function dummyVerify(pw) { dummy ||= await hashPassword('dummy-password-for-timing'); await verifyPassword(pw, dummy); }

async function hmac(secret, data, out = 'hex') {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return out === 'hex' ? hex(sig) : b64u(sig);
}
export async function signToken(payload, secret, ttlSec) {
  const body = b64u(enc.encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec })));
  return body + '.' + (await hmac(secret, body, 'b64'));
}
export async function verifyToken(token, secret) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || !secret) return null;
  if (!safeEqual(sig, await hmac(secret, body, 'b64'))) return null;
  try { const p = JSON.parse(new TextDecoder().decode(unb64u(body))); return p.exp > Date.now() / 1000 ? p : null; } catch { return null; }
}
export const hashCode = (code, secret, salt) => hmac(secret, `${salt}:${code}`);
export const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
export function randomInt(min, max) { // uniform in [min, max)
  const range = max - min, limit = Math.floor(0x100000000 / range) * range;
  let x; do { x = crypto.getRandomValues(new Uint32Array(1))[0]; } while (x >= limit);
  return min + (x % range);
}
export async function rateLimit(env, req, name, max, windowSec) {
  const ip = req.headers.get('cf-connecting-ip') || 'local', now = Math.floor(Date.now() / 1000);
  const r = await env.DB.prepare(`insert into rate_limits(key,reset_at,n) values(?1,?2+?3,1)
    on conflict(key) do update set n=case when reset_at<=?2 then 1 else n+1 end, reset_at=case when reset_at<=?2 then ?2+?3 else reset_at end returning n`)
    .bind(`${name}:${ip}`, now, windowSec).first();
  if (r.n > max) throw new HttpError(429, 'Too many requests. Try again later.');
}
