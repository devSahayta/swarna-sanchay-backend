// npm run staff:create -- --username ravi --name "Ravi Kumar" --role admin
// Run it again for the same username to give that person a new password.
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { hashPassword } from '../src/lib/auth.js';
import { db } from '../src/lib/db.js';
import { unwrap } from '../src/lib/errors.js';

const { values } = parseArgs({
  options: { username: { type: 'string' }, name: { type: 'string' }, role: { type: 'string', default: 'staff' } },
});
if (!values.username || !values.name || !['staff', 'admin'].includes(values.role)) {
  console.error('Usage: npm run staff:create -- --username ravi --name "Ravi Kumar" --role staff|admin');
  process.exit(1);
}
const password = crypto.randomBytes(9).toString('base64url');
unwrap(await db.from('staff').upsert(
  { username: values.username.toLowerCase(), name: values.name, role: values.role, active: true, password_hash: await hashPassword(password) },
  { onConflict: 'username' },
));
console.log(`Username: ${values.username.toLowerCase()}\nPassword: ${password}\nThis password is not shown again.`);
