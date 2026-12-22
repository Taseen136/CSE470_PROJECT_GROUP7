# PromptShield

A multi-tenant B2B AI governance, security and FinOps gateway (CSE470 project).
Organizations onboard departments, issue short-lived API keys, route prompts across several LLM providers with automatic failover, scrub PII, block jailbreaks, hold risky prompts for manager approval, track incidents and govern departmental AI budgets.

**Stack:** Express.js (MVC) · PostgreSQL via Sequelize ORM · EJS + Tailwind CSS (server-rendered).

## Folder structure

The repository is an **npm workspace** with two packages. One `npm install` at the root installs both.

```
promptshield/
├── package.json            root: workspace definition + shortcut scripts
├── README.md
├── .gitignore
├── backend/                @promptshield/backend  (server, database, business logic)
│   ├── package.json
│   ├── .env.example        copy to backend/.env
│   ├── src/
│   │   ├── server.js       entry point (syncs tables, starts HTTP server)
│   │   ├── app.js          Express app: middleware, routes, error handling
│   │   ├── config/         database connection (PostgreSQL, SQLite fallback)
│   │   ├── models/         20 Sequelize models + associations (models/index.js)
│   │   ├── controllers/    one controller per feature area (the "C" in MVC)
│   │   ├── services/       business logic: gateway pipeline, engines, billing, alerts
│   │   │   └── providers/  OpenAI / Anthropic / Groq / mock adapters
│   │   ├── routes/         web.js (pages) and api.js (gateway JSON API)
│   │   └── middleware/     tenant context, async error wrapper, org guard
│   ├── scripts/seed.js     demo data + sample traffic
│   ├── tests/              node:test unit + integration tests
│   └── data/               local SQLite file (created automatically, git-ignored)
└── frontend/               @promptshield/frontend  (everything the browser sees)
    ├── package.json
    ├── index.js            exports viewsDir / publicDir / chartJsDir for the backend
    ├── views/              EJS templates (the "V" in MVC)
    │   ├── layout.ejs
    │   ├── partials/
    │   └── pages/<feature>/
    ├── styles/input.css    Tailwind source
    ├── tailwind.config.js
    └── public/css/app.css  built stylesheet (committed, so no build is needed to run)
```

How they connect: the backend depends on `@promptshield/frontend` and reads its folder paths from `frontend/index.js`. Express then renders the EJS views and serves the CSS and Chart.js from there. The pages stay server-rendered, as the project spec asks, but backend and frontend code live in separate packages.

## Quick start

All commands run from the **root** `promptshield/` folder.

```bash
npm install                                   # installs both packages
copy backend\.env.example backend\.env        # Windows (macOS/Linux: cp backend/.env.example backend/.env)
npm run seed                                  # creates tables + demo data (wipes the database!)
npm start                                     # http://localhost:3000
```

| Root script | What it does |
|---|---|
| `npm start` | Starts the backend server |
| `npm run dev` | Starts the backend and restarts it when a file changes |
| `npm run seed` | Recreates all tables and loads demo data |
| `npm test` | Runs the 19 backend tests |
| `npm run build` | Rebuilds `frontend/public/css/app.css` from Tailwind |
| `npm run watch:css` | Rebuilds the CSS on every change to a view |

- **PostgreSQL:** create a database (`createdb promptshield`) and set `DATABASE_URL` in `backend/.env`.
- **No PostgreSQL yet?** Delete the `DATABASE_URL` line. The app then uses `backend/data/promptshield.sqlite`.
- **Tests never use your real database.** They use an in-memory SQLite database, or `TEST_DATABASE_URL` if you set it (that database is wiped).
- **Real LLMs:** the seed uses offline `mock` providers. On *Provider vault & router*, add an `openai`, `anthropic` or `groq` provider with your key, then put it first in a department's fallback order.
- **Styles:** after changing Tailwind class names in `frontend/views/`, run `npm run build`.

Login and sign-up are out of scope (as the spec says). Use the **Tenant** dropdown to switch organizations and **Acting as** to set the name written to the audit trail.

## Try the gateway

1. Open **Ephemeral keys & limits** and issue a key (TTL 5–60 s).
2. Send a prompt (or use the playground on **Proxy, failover & PII**):

```bash
curl -X POST http://localhost:3000/api/v1/chat \
  -H "Authorization: Bearer psk_..." -H "content-type: application/json" \
  -d '{"messages":[{"role":"user","content":"Email jane@corp.com about Project Falcon"}]}'
```

| Endpoint | Purpose |
|---|---|
| `POST /api/v1/chat` | Proxied completion. Body: `messages` (array) or `prompt` (string), optional `model`. Returns 200, 202 (held for review), 401, 402 (budget/wallet), 403 (blocked), 429 (rate limit / breaker). |
| `POST /api/v1/keys/refresh` | Heartbeat. Returns a new key in the same session; the old key keeps working for a 10 s grace window. |
| `GET /api/v1/requests/:ref` | Poll a request held for human review. |

## Request pipeline

```
client key ─► F3 validate key ─► F7 sliding-window limiter / circuit breaker (capped by F13 plan RPM)
          ─► F14 department budget ─► F15 wallet balance
          ─► F6 jailbreak firewall + F8 policy rules = composite threat score
               ├─ block  ─► F10 incident ticket ─► F12 alert          (403)
               ├─ review ─► F9 HITL queue ─► manager approves/rejects  (202)
               └─ allow  ─► F8 redactions ─► F5 PII → vault tokens ─► F16 cache?
                            ─► F2 priority router ─► F4 failover across providers
                            ─► F5 restore PII ─► F14 ledger ─► F15 wallet deduction (200)
F18 audit trail records every admin change · F19 exports reports · F20 dashboard visualizes it all
```

## Feature ownership

| # | Feature | Member | Sprint | Main files (backend/src/…, frontend/views/pages/…) |
|---|---|---|---|---|
| 1 | Multi-tenant org & department hierarchy | 1 | 1 | `controllers/orgController.js`, `frontend/views/pages/orgs/` |
| 2 | Provider vault & priority router | 1 | 1 | `providerController.js`, `services/routerService.js`, `services/crypto.js` |
| 3 | Ephemeral API keys & rolling refresher | 2 | 1 | `services/keyService.js`, `keyController.js` |
| 8 | Compliance policy & regex rule builder | 3 | 1 | `services/policyService.js`, `policyController.js` |
| 13 | Subscription tier & plan configurator | 4 | 1 | `planController.js`, `models/Plan.js` |
| 17 | Prompt template library | 1 | 2 | `templateController.js`, `services/templateService.js` |
| 4 | HA proxy & failover engine | 2 | 2 | `services/gatewayService.js`, `services/providers/adapters.js` |
| 5 | PII sanitization & de-tokenization vault | 2 | 2 | `services/piiService.js` |
| 6 | Jailbreak & system-override firewall | 3 | 2 | `services/firewallService.js`, `firewallController.js` |
| 14 | Department token quota & ledger | 4 | 2 | `services/quotaService.js`, `quotaController.js` |
| 18 | Immutable audit trail | 1 | 3 | `services/auditService.js`, `models/AuditLog.js` |
| 7 | Rate limiter & circuit breaker | 2 | 3 | `services/rateLimiter.js` |
| 9 | HITL prompt approval queue | 3 | 3 | `approvalController.js`, `gatewayService.release()` |
| 10 | Incident ticketing & triage | 3 | 3 | `services/incidentService.js`, `incidentController.js` |
| 15 | Wallet, top-up & PDF invoicing | 4 | 3 | `services/billingService.js`, `walletController.js` |
| 19 | Compliance report exporter (CSV/PDF) | 1 | 4 | `services/reportService.js`, `reportController.js` |
| 16 | Prompt response caching | 2 | 4 | `services/cacheService.js` |
| 11 | Policy dry-run & red-team sandbox | 3 | 4 | `sandboxController.js` |
| 12 | Webhook & escalation alerts | 4 | 4 | `services/alertService.js`, `alertController.js` |
| 20 | Executive FinOps & threat dashboard | 4 | 4 | `services/analyticsService.js`, `frontend/views/pages/dashboard.ejs` |

## Design notes

- **Secrets:** provider master keys and PII vault values are encrypted with AES-256-GCM (key derived from `MASTER_KEY`). Client API keys are stored only as SHA-256 hashes.
- **Audit immutability:** model hooks refuse updates/deletes, and each row stores the hash of the previous row, so tampering is detected on the Audit page.
- **Tenant isolation:** every page query is scoped to the selected organization; the response cache key includes the organization id.
- **Budgets:** an alert fires at 80 %; at 100 % the department is suspended until the budget is raised or the month rolls over.
- **Rate limiting:** limits are per key session (survive refreshes). Traffic over 150 % of a limit trips the breaker for 2 minutes.
