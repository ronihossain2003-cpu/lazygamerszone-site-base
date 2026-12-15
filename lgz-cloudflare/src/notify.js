import { HttpError } from './security.js';
// dev mode returns the code to the caller (local testing only). Anything else sends for real and fails closed.
export async function sendCode(env, channel, to, code) {
  if (env.NOTIFY_MODE === 'dev') return code;
  if (channel === 'email') {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new HttpError(503, 'Email sending is not set up yet');
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to, subject: 'Your Lazy Gamer Zone code', text: `Your verification code is ${code}. It expires in 10 minutes.` }),
    });
    if (!r.ok) throw new HttpError(502, 'Could not send the email. Try again.');
  } else {
    if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID || !env.WHATSAPP_TEMPLATE) throw new HttpError(503, 'WhatsApp sending is not set up yet');
    // Check this component layout against your approved authentication template in Meta's docs.
    const r = await fetch(`https://graph.facebook.com/v20.0/${env.WHATSAPP_PHONE_ID}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: '88' + to, type: 'template', template: { name: env.WHATSAPP_TEMPLATE, language: { code: env.WHATSAPP_LANG || 'en' }, components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] }, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }] } }),
    });
    if (!r.ok) throw new HttpError(502, 'Could not send the WhatsApp message. Try again.');
  }
  return null;
}
