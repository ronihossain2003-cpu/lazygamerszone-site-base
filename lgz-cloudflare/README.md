# Lazy Gamer Zone on Cloudflare (Workers + D1)

The whole store runs on Cloudflare: storefront pages (`public`), admin page (`public/admin`), API (`src/index.js`) and database (D1).

## Put it live

You need a free Cloudflare account and Node.js 20 or newer (nodejs.org). Open a terminal in this folder and run:

    npm install
    npm run setup

The setup script asks a few questions, then logs in to Cloudflare, creates the database in Asia Pacific, creates the tables, creates your admin login, deploys the store and saves the secret keys. At the end it prints your store address and your admin address.

If the script stops, read the message, fix it, and run `npm run setup` again. It reuses what already exists.

## First admin login

Open `/admin/` on your store. After your password, the page shows a setup key. Add it to an authenticator app (Google Authenticator, Microsoft Authenticator or Authy), type the 6-digit code, and you are in. From then on, login needs your password and a code from the app.

Lost your phone? Run this to reset, then log in again and set up a new key:

    npx wrangler d1 execute lazygamerszone-db --remote --command "update admins set totp_enabled=0, totp_secret=null, totp_last=0 where email='you@example.com'"

## After setup

1. **Sign-up emails.** Customers confirm their email with a code. Create a Resend account (resend.com), verify your domain, then run `npx wrangler secret put RESEND_API_KEY` and set `EMAIL_FROM` in `wrangler.toml` to an address on that domain. Run `npx wrangler deploy` after editing `wrangler.toml`.
2. **Protect the admin.** In the Cloudflare dashboard, Zero Trust, Access, add an application that covers `/admin/*` and `/api/admin/*` of your store so only your email can reach them.
3. **Your domain.** Workers & Pages, lazygamerszone, Settings, Domains and Routes, add lazygamerszone.com.
4. **Real products.** Replace the five samples in the admin (Products). You can upload photos there.
5. **Phone number.** Set `PHONE` in `public/config.js`, then run `npx wrangler deploy`.

## Optional later

- **WhatsApp codes.** Needs a verified Meta WhatsApp Business account and an approved authentication template. Then set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` and `WHATSAPP_TEMPLATE` as secrets, set `REQUIRE_WHATSAPP = "true"` in `wrangler.toml`, set `WHATSAPP_VERIFY: true` in `public/config.js`, and deploy. Check the message layout in `src/notify.js` against your approved template.
- **bKash and Nagad.** The server side that confirms a payment (`POST /api/payments/confirm`, protected by `PAYMENT_WEBHOOK_SECRET`) is ready. Connecting to bKash or Nagad needs your merchant account. Then set `ONLINE_PAYMENTS: true` in `public/config.js`.

## Good to know

- **Free plan limit.** Password checks are CPU heavy. Cloudflare's free Workers plan gives about 10 ms of CPU per request, and login or sign-up may go over it. The Workers Paid plan (about $5 a month, check current pricing) gives much more room. Test login on your real account.
- Prices, stock and totals are always decided by the server. Stock returns when an order is cancelled or returned.
- Customer and admin logins use different secrets. Admin login needs a password and an authenticator code, and a code can only be used once.
- Product photos are stored in the database (shrunk to 800 px). That is fine for a few hundred products. For a very large catalog, move photos to Cloudflare R2.

## Try it on your computer

    cp .dev.vars.example .dev.vars
    npx wrangler d1 execute lazygamerszone-db --local --file=migrations/0001_init.sql
    npx wrangler d1 execute lazygamerszone-db --local --file=migrations/0002_seed.sql
    node scripts/make-admin.mjs owner@example.com 'correct horse battery'   # run the printed statement with: npx wrangler d1 execute lazygamerszone-db --local --command "..."
    npx wrangler dev --local --port 8799      # in a second terminal: npm test

`.dev.vars` sets `NOTIFY_MODE=dev`, which returns codes in the API response instead of sending them. Never use it online.
