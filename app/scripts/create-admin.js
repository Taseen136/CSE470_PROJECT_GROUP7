// Creates a platform admin for a real installation (without demo data).
// Usage: npm run create-admin -- you@example.com "Your Name"
const crypto = require('crypto');
const { requireSecrets } = require('../src/core/config/env');
const { sequelize } = require('../src/core/models');
const { prepareDatabase } = require('../src/core/config/prepareDatabase');
const { createUser } = require('../src/core/auth/userService');
const { check } = require('../src/core/services/validate');

async function main() {
  const [email, name = 'Platform admin'] = process.argv.slice(2);
  if (!email) throw new Error('Usage: npm run create-admin -- you@example.com "Your Name"');
  requireSecrets();
  const v = check({ email });
  const address = v.email('email', { label: 'E-mail' });
  v.done();
  await prepareDatabase();
  const password = crypto.randomBytes(12).toString('base64url');
  await createUser({ name, email: address, password, role: 'admin', mustChangePassword: true });
  console.log(`Created ${address}\nOne-time password: ${password}\nIt is shown only now. You must choose your own password when you log in.`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => sequelize.close());
