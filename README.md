# PromptShield

PromptShield stands between a company and its AI providers. Every prompt passes through it.
It hides personal data, stops attacks, asks a manager when a prompt is risky, and keeps the costs under control.

CSE470 project, Group 7. Built with Node.js, Express (MVC), Sequelize and EJS.

## Start

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
cd app
npm run setup
npm start
```

Then open http://localhost:3000. The setup prints the demo logins. Their password is `DEMO_PASSWORD` in `app/.env`.
More help: **[docs/RUN.md](docs/RUN.md)**.

## Documents

| Document | What it is for |
|---|---|
| [docs/RUN.md](docs/RUN.md) | Install, start, test, fix common errors |
| [docs/TOUR.md](docs/TOUR.md) | Where things are, and how one prompt travels through the code |
| [docs/member1](docs/member1/README.md) | F1, F2, F17, F18, F19 |
| [docs/member2](docs/member2/README.md) | F3, F4, F5, F7, F16 |
| [docs/member3](docs/member3/README.md) | F6, F8, F9, F10, F11 |
| [docs/member4](docs/member4/README.md) | F12, F13, F14, F15, F20 |

## Features

| | Feature | | Feature |
|---|---|---|---|
| F1 | Organizations, departments, seats | F11 | Sandbox for testing prompts |
| F2 | Provider vault and fallback order | F12 | Webhook and e-mail alerts |
| F3 | Short-lived API keys | F13 | Subscription plans |
| F4 | Gateway with failover | F14 | Token budgets and ledger |
| F5 | Personal data (PII) vault | F15 | Wallet and invoices |
| F6 | Jailbreak firewall | F16 | Response cache |
| F7 | Rate limits and circuit breaker | F17 | Prompt templates |
| F8 | Custom rules | F18 | Audit trail |
| F9 | Approval queue | F19 | Compliance reports |
| F10 | Security incidents | F20 | Dashboard |

## Roles

| Role | Can do |
|---|---|
| Employee | Use the gateway, keys, templates and sandbox of their own department |
| Manager | Also: dashboard, rules, approvals, incidents, audit trail, reports |
| Admin | Also: employees, departments, providers, budgets, wallet, alerts |
| Platform admin | Runs the whole service: all organizations, and the plans |

## Known limits

- Payments are simulated. No real money moves.
- The rate limiter keeps its counters in memory, so run only **one** server process.
- The app creates missing tables, but it does not change old ones. There is no upgrade path from a version 1 database.
- The firewall uses patterns. It stops common attacks, not every possible attack.
- PII detection covers e-mail addresses, phone numbers and card numbers. It does not find names or street addresses.
- Real AI providers were tested against a local fake server, not with paid accounts.

## Use of AI

Version 2 (the `industry-ready` branch) was written with a lot of help from an AI tool, Claude Code. The commits say so.
Each member must read, understand and change their own module. Follow the course rules about telling the faculty.
