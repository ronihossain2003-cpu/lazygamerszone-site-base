// Usage: node scripts/make-admin.mjs you@example.com 'a long password'
// Prints one SQL statement. Run it with: npx wrangler d1 execute lazygamerszone-db --remote --command "<the statement>"
import { hashPassword } from '../src/security.js';
const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < 12) { console.error('Usage: node scripts/make-admin.mjs EMAIL PASSWORD (12+ characters)'); process.exit(1); }
const esc = (s) => s.replace(/'/g, "''");
console.log(`insert into admins(email,password_hash) values('${esc(email.toLowerCase())}','${await hashPassword(password)}');`);
