import { HttpError } from './security.js';
export const str = (v, name, min = 1, max = 200) => {
  if (typeof v !== 'string') throw new HttpError(400, `${name} is required`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw new HttpError(400, `${name} must be ${min}-${max} characters`);
  return t;
};
export const phone = (v, name = 'Mobile number') => {
  const m = /^(?:\+?88)?(01[3-9]\d{8})$/.exec(String(v || '').replace(/[\s-]/g, ''));
  if (!m) throw new HttpError(400, `${name} must be a valid Bangladesh mobile number`);
  return m[1];
};
export const email = (v) => {
  const t = str(v, 'Email', 5, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) throw new HttpError(400, 'Email is not valid');
  return t;
};
export const int = (v, name, min, max) => {
  if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, `${name} must be a whole number from ${min} to ${max}`);
  return v;
};
