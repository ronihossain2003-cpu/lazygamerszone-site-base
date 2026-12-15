// One-command setup and deploy for Cloudflare:  npm run setup
// It creates the database, loads the tables, sets secrets, creates your admin login and deploys the store.
// Safe to run again: it reuses what already exists.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/security.js';

const LOCAL = process.env.LGZ_SETUP_LOCAL === '1'; // testing only: use the local database, skip Cloudflare
const DB = 'lazygamerszone-db';
const rl = createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();
const ask = async (q, d = '') => {
  process.stdout.write(q + (d ? ` [${d}]` : '') + ': ');
  const { value } = await lines.next();
  return (value ?? '').trim() || d;
};
const say = (t) => console.log('\n' + t);
function wr(args, { input, quiet } = {}) {
  const r = spawnSync('npx wrangler ' + args, { shell: true, input, encoding: 'utf8', stdio: [input ? 'pipe' : 'inherit', 'pipe', 'pipe'] });
  const out = (r.stdout || '') + (r.stderr || '');
  if (!quiet && r.status !== 0) console.log(out);
  return { ok: r.status === 0, out };
}
const fail = (m) => { console.error('\nStopped: ' + m); process.exit(1); };
const flag = LOCAL ? '--local' : '--remote';

say('Lazy Gamer Zone setup');
if (Number(process.versions.node.split('.')[0]) < 20) fail('Node.js 20 or newer is needed. Install it from nodejs.org.');

if (!LOCAL) {
  say('1. Logging in to Cloudflare (a browser window may open; click Allow).');
  if (!wr('whoami', { quiet: true }).ok || /not authenticated/i.test(wr('whoami', { quiet: true }).out)) {
    spawnSync('npx wrangler login', { shell: true, stdio: 'inherit' });
    if (/not authenticated/i.test(wr('whoami', { quiet: true }).out)) fail('Cloudflare login did not finish. Run: npx wrangler login');
  }
  let toml = readFileSync('wrangler.toml', 'utf8');
  if (toml.includes('REPLACE_WITH_ID')) {
    say('2. Creating the database.');
    const r = wr(`d1 create ${DB} --location apac`);
    const id = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(r.out)?.[1];
    if (!id) fail('Could not read the database id. If the database already exists, run "npx wrangler d1 list", copy its id into wrangler.toml (database_id) and run this again.');
    writeFileSync('wrangler.toml', toml.replace(/REPLACE_WITH_ID\w*/, id));
  } else say('2. Database already set up. Reusing it.');
}

say('3. Creating tables.');
if (!wr(`d1 execute ${DB} ${flag} --file=migrations/0001_init.sql`).ok) fail('Could not create the tables.');
const existing = wr(`d1 execute ${DB} ${flag} --command "select count(*) n from products"`, { quiet: true }).out;
if (/"n":\s*0/.test(existing)) {
  if ((await ask('Load the 5 sample products so you can test? (y/n)', 'y')).toLowerCase().startsWith('y')) wr(`d1 execute ${DB} ${flag} --file=migrations/0002_seed.sql`);
  else wr(`d1 execute ${DB} ${flag} --command "insert or ignore into categories(id,name,slug) values (1,'Gaming','gaming'),(2,'Audio','audio'),(3,'Gadgets','gadgets'),(4,'Mobile accessories','mobile'); insert or ignore into settings(key,value) values ('delivery_inside_dhaka','0'),('delivery_outside_dhaka','130');"`);
}

say('4. Your admin login.');
const email = (await ask('Admin email')).toLowerCase();
if (!/^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+$/.test(email)) fail('That email does not look right.');
let password = await ask('Admin password, 12 or more characters (leave empty to create a strong one)');
const generated = !password;
if (generated) password = randomBytes(15).toString('base64url');
if (password.length < 12) fail('The password must be at least 12 characters.');
const dir = mkdtempSync(join(tmpdir(), 'lgz-'));
const sqlFile = join(dir, 'admin.sql');
writeFileSync(sqlFile, `insert into admins(email,password_hash) values('${email}','${await hashPassword(password)}') on conflict(email) do update set password_hash=excluded.password_hash, totp_enabled=0, totp_secret=null, totp_last=0;`);
if (!wr(`d1 execute ${DB} ${flag} --file="${sqlFile}"`).ok) fail('Could not create the admin login.');

say('5. Store details.');
const phone = await ask('Shop phone number shown on the site (leave empty to skip)');
if (phone) { const f = 'public/config.js'; writeFileSync(f, readFileSync(f, 'utf8').replace(/PHONE: '[^']*'/, `PHONE: '${phone.replace(/[^\d+ -]/g, '')}'`)); }
const resend = await ask('Resend API key for sign-up emails (leave empty to add it later)');
const from = resend ? await ask('Send emails from (an address on a domain you verified in Resend)', 'Lazy Gamer Zone <orders@lazygamerszone.com>') : '';
if (from) { let t = readFileSync('wrangler.toml', 'utf8'); writeFileSync('wrangler.toml', t.replace(/EMAIL_FROM = ".*"/, `EMAIL_FROM = "${from.replace(/"/g, '')}"`)); }

let url = '(local test, not deployed)';
if (!LOCAL) {
  say('6. Putting the store online.');
  const d = wr('deploy');
  if (!d.ok) fail('Deploy failed. The message above says why. Fix it and run npm run setup again.');
  url = /https:\/\/[^\s]+\.workers\.dev/.exec(d.out)?.[0] || '(see the line above)';
  say('7. Saving secret keys.');
  const secrets = { USER_TOKEN_SECRET: randomBytes(32).toString('hex'), ADMIN_TOKEN_SECRET: randomBytes(32).toString('hex'), PAYMENT_WEBHOOK_SECRET: randomBytes(32).toString('hex') };
  if (resend) secrets.RESEND_API_KEY = resend;
  for (const [k, val] of Object.entries(secrets)) if (!wr(`secret put ${k}`, { input: val, quiet: true }).ok) fail(`Could not save ${k}. Run: npx wrangler secret put ${k}`);
}
rl.close();

console.log(`
All done.

Store:  ${url}
Admin:  ${url}/admin/
Admin email:    ${email}
${generated ? `Admin password: ${password}\n        Save this password now. It is not shown again.\n` : ''}
First admin login: after your password, the page shows a setup key. Add it to an authenticator app (Google Authenticator, Microsoft Authenticator or Authy) and type the 6-digit code.
${resend ? '' : '\nSign-up emails are not set up yet. Until you add a Resend key, customers cannot create accounts. Add it with: npx wrangler secret put RESEND_API_KEY (and set EMAIL_FROM in wrangler.toml).\n'}
Still to do by hand: protect /admin/* and /api/admin/* with Cloudflare Access, add your real products in the admin, and attach lazygamerszone.com under Workers & Pages > lazygamerszone > Settings > Domains.
`);
