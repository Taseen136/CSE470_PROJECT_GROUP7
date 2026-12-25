// One command that prepares everything: packages, settings, database and demo data.
// It is safe to run again: it keeps your .env file and your data.
// This file may only use modules that are part of Node.js, because it runs before "npm install".
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync, execFileSync } = require('child_process');

const APP = path.join(__dirname, '..');
const ENV_FILE = path.join(APP, '.env');
const step = (text) => console.log(`\n> ${text}`);
const run = (command) => execSync(command, { cwd: APP, stdio: 'inherit' });

function checkNode() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major > 22 || (major === 22 && minor >= 13)) return;
  console.error(`Node.js 22.13 or newer is needed. You have ${process.versions.node}. Download it from https://nodejs.org`);
  process.exit(1);
}

function installPackages() {
  try {
    for (const name of ['express', 'sqlite3', 'eslint']) require.resolve(`${name}/package.json`, { paths: [APP] });
    step('Packages are already installed.');
  } catch {
    step('Installing packages (this can take a few minutes)...');
    run('npm ci --no-fund');
  }
}

function createEnv() {
  if (fs.existsSync(ENV_FILE)) return step('app/.env exists. It is kept as it is.');
  const secret = () => crypto.randomBytes(32).toString('hex');
  const values = { MASTER_KEY: secret(), SESSION_SECRET: secret(), DEMO_PASSWORD: `demo-${crypto.randomBytes(9).toString('base64url')}` };
  let text = fs.readFileSync(path.join(APP, '.env.example'), 'utf8');
  for (const [name, value] of Object.entries(values)) text = text.replace(new RegExp(`^${name}=.*$`, 'm'), `${name}=${value}`);
  fs.writeFileSync(ENV_FILE, text, { mode: 0o600 });
  return step('Created app/.env with new random secrets.');
}

checkNode();
try {
  installPackages();
  createEnv();
  step('Preparing the database...');
  execFileSync(process.execPath, [path.join(__dirname, 'seed.js'), '--if-empty'], { cwd: APP, stdio: 'inherit' });
} catch (e) {
  if (e.status === undefined) console.error(e.message);
  console.error('\nSetup stopped. Read the message above. docs/RUN.md has help for common errors.');
  process.exit(1);
}
console.log('\nSetup is finished. Start the app with:  npm start');
