# How to run PromptShield

It works the same way on Windows, macOS and Linux. Run all commands in a terminal.

## 1. Install Node.js

1. Download the **LTS** version from https://nodejs.org and install it.
2. Close the terminal and open a new one. Check the version:

```bash
node --version
```

It must be 22.13 or newer.

## 2. Get the code

```bash
git clone https://github.com/Taseen136/CSE470_PROJECT_GROUP7.git
cd CSE470_PROJECT_GROUP7
```

If there is no `app` folder, the new version is still on its own branch. Then run `git switch industry-ready`.

```bash
cd app
```

**All commands below run inside the `app` folder.**

## 3. Set up (only once)

```bash
npm run setup
```

This one command:

1. installs the packages,
2. creates `app/.env` with random secrets,
3. creates the database file `app/data/promptshield.sqlite`,
4. adds demo data and prints the demo logins.

You can run it again. It keeps your settings and your data.

## 4. Start

```bash
npm start
```

Open http://localhost:3000. To stop the app, press **Ctrl + C** in the terminal.

## 5. Log in

All demo users have the same password. It is random, and it is in the file `app/.env` after `DEMO_PASSWORD=`.
Open the file in an editor, or print the line.

Windows (PowerShell):

```powershell
Select-String DEMO_PASSWORD .env
```

macOS and Linux:

```bash
grep DEMO_PASSWORD .env
```

| E-mail | Role | Organization |
|---|---|---|
| `platform@promptshield.example` | Platform admin | all |
| `rafi@acme.example` | Admin | Acme Financial |
| `tanvir@acme.example` | Manager | Acme Financial |
| `nadia@acme.example` | Employee | Acme Financial |
| `sara@nova.example` | Admin | Nova Health |

`farah@acme.example` (employee), `karim@acme.example` and `imran@nova.example` (managers) also exist.

## 6. Try it

1. Log in as `tanvir@acme.example`.
2. Open **Short-lived keys & limits** and click **Issue key**. Copy the key. It works for 60 seconds.
3. Open **Proxy, failover & PII**, paste the key, and send: `Write to ana@example.com about the meeting`.
4. The answer shows `"failovers": 1`. The first demo provider is always "down", so the second one answered.
5. Click the newest line in the request log. The AI only saw `[[PII_EMAIL_...]]`, not the address.

## 7. Test

```bash
npm test
npm run lint
```

The tests use their own temporary database. They never touch your data.

## 8. Other useful commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app and restarts it when you change a file |
| `npm run seed -- --reset` | **Deletes all data** and makes new demo data. You must type DELETE |
| `npm run build:css` | Builds the CSS again. Needed when you use a new Tailwind class |
| `npm run create-admin -- you@example.com "Your Name"` | Creates a platform admin and prints a one-time password |

Health check: http://localhost:3000/health answers `{"status":"ok"}` when the app and the database work.

## 9. Use PostgreSQL (optional)

1. Create an empty database, for example `promptshield`.
2. In `app/.env`, remove the `#` before `DATABASE_URL` and write your own user, password and database.
3. Run `npm run setup` and then `npm start`.

To run the tests on PostgreSQL, use a **second, empty** database. The tests delete everything in it.

```bash
TEST_DATABASE_URL=postgres://user:password@localhost:5432/promptshield_test npm run test:postgres
```

In PowerShell, write `$env:TEST_DATABASE_URL = "postgres://..."` first, and then `npm run test:postgres`.

## 10. Use a real AI provider (optional)

Log in as an admin and open **Provider vault & router**. Add a provider with your own API key and put it first in the fallback order.

For a local model with Ollama, choose the type `openai` and the base URL `http://localhost:11434/v1`.
Also write `OUTBOUND_ALLOWED_HOSTS=localhost:11434` in `app/.env` and restart. Local addresses are refused without this line.

## 11. On a real server

- Set `NODE_ENV=production` and `BASE_URL` in `app/.env`, and use HTTPS. The login cookie needs it.
- If nginx or a similar proxy stands in front, set `TRUST_PROXY=1`.
- Do not use demo data. Run `npm run create-admin` instead of the seed.
- Make backups of the database **and** of `MASTER_KEY`. Without this key, provider keys and stored PII cannot be read.

## Common errors

| Message or problem | What to do |
|---|---|
| `Port 3000 is already in use` | Stop the other program, or write another number after `PORT=` in `app/.env` |
| `MASTER_KEY is missing` | Run `npm run setup`. It creates `app/.env` |
| `Missing script: "setup"` or `package.json` not found | You are in the wrong folder. Run `cd app` |
| `Node.js 22.13 or newer is needed` | Install the LTS version from https://nodejs.org and open a new terminal |
| PowerShell: `running scripts is disabled on this system` | Write `npm.cmd` instead of `npm`, or use the Command Prompt |
| `EPERM` or `EBUSY` during the setup (Windows) | Stop the app and close editors that use the folder. Then run the setup again |
| `Cannot find module ...` | Run `npm ci` in the `app` folder |
| `Wrong e-mail or password` | Copy the password from `app/.env` again. Demo users exist only after the setup |
| The login still fails after you changed `DEMO_PASSWORD` | Demo users keep their old password. Run `npm run seed -- --reset` |
| `Too many wrong tries` | Wait 15 minutes, or restart the app |
| `This form has expired` | Go back, reload the page and send the form again |
| `API key expired` | Keys live at most 60 seconds. Issue a new one |
| `unreadable: MASTER_KEY has changed` on the provider page | Put the old key back in `app/.env`, or enter the API key again |
| `This address is inside a private network` | This protects your server. For a local service, see step 10 |
