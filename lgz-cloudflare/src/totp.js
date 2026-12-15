// Time-based one-time codes (RFC 6238) for admin two-step login. Works with Google Authenticator, Microsoft Authenticator, Authy, 1Password.
import { safeEqual } from './security.js';
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newSecret() {
  const b = crypto.getRandomValues(new Uint8Array(20)); let bits = '', out = '';
  for (const x of b) bits += x.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
function decode(s) {
  let bits = ''; for (const c of s) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Uint8Array.from(out);
}
async function hotp(secret, counter) {
  const key = await crypto.subtle.importKey('raw', decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8); new DataView(msg.buffer).setUint32(4, counter);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg)), o = h[19] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
// Returns the matching 30-second step (allowing one step either side) if it is newer than `last`, otherwise null.
export async function verifyTotp(secret, code, last = 0, at = Date.now()) {
  code = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code) || !secret) return null;
  const t = Math.floor(at / 30000);
  for (const step of [t - 1, t, t + 1]) if (step > last && safeEqual(await hotp(secret, step), code)) return step;
  return null;
}
export const currentCode = (secret, at = Date.now()) => hotp(secret, Math.floor(at / 30000));
export const otpauthUrl = (email, secret) => `otpauth://totp/Lazy%20Gamer%20Zone:${encodeURIComponent(email)}?secret=${secret}&issuer=Lazy%20Gamer%20Zone`;
