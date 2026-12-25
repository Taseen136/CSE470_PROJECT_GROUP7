# PromptShield

**A safe gateway between a company and its AI providers.**

Many companies want to use AI tools such as ChatGPT or Claude at work. This brings four problems: people paste private data into prompts, attackers try to trick the AI, nobody knows who used what, and the costs grow without control.

PromptShield solves this in one place. Every prompt goes through the gateway before it reaches an AI provider. The gateway checks it, hides private data, and writes down the cost.

This is the CSE470 (Software Engineering) project of Group 7.

## How it works

```
 Employee or program
        |
        v
 +----------------------- PromptShield -----------------------+
 |  1. Check the API key and the request limits               |
 |  2. Check the department budget and the company wallet     |
 |  3. Score the danger:  safe | ask a manager | block        |
 |  4. Replace private data with tokens                       |
 |  5. Look in the cache for the same question                |
 +------------------------------------------------------------+
        |
        v
 AI provider 1  -- if it fails -->  provider 2  -->  provider 3
        |
        v
 Private data is put back, the cost is saved, the answer is returned
```

## Features

**Organizations and control**

- F1: Organizations, departments, employees and seat limits
- F2: Safe storage of AI provider keys, and a fallback order for each department
- F17: Prompt templates with versions and a lock
- F18: An audit trail that shows if somebody changed it
- F19: Compliance reports as CSV and PDF

**Gateway**

- F3: API keys that live 60 seconds at most
- F4: One gateway for OpenAI, Anthropic and Groq, with automatic failover
- F5: Private data is hidden from the AI and put back in the answer
- F7: Request limits and a circuit breaker
- F16: A cache for repeated questions

**Security**

- F6: A firewall that scores prompts and finds common attacks
- F8: Custom rules with word lists or patterns
- F9: Risky prompts wait for a manager
- F10: Security incidents with status and notes
- F11: A sandbox to test prompts without sending them

**Money and monitoring**

- F12: Alerts by webhook and e-mail
- F13: Subscription plans
- F14: Token budgets for each department, and a ledger
- F15: Prepaid wallet and monthly PDF invoices
- F20: A dashboard with costs, speed and threats

## Who uses it

| Role | Can do |
|---|---|
| Employee | Use the gateway, keys, templates and sandbox of their own department |
| Manager | Also: dashboard, rules, approvals, incidents, audit trail, reports |
| Admin | Also: employees, departments, providers, budgets, wallet, alerts |
| Platform admin | Runs the whole service: all organizations, and the plans |

Each organization sees only its own data.

## Technology

| Part | Used here |
|---|---|
| Server | Node.js and Express, with the MVC pattern |
| Database | Sequelize, with SQLite (default) or PostgreSQL |
| Pages | EJS and Tailwind CSS, with Chart.js for the charts |
| Security | scrypt password hashes, AES-256-GCM encryption, CSRF protection, strict security headers |
| Tests | Node.js test runner and Supertest, with GitHub Actions |

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
cd app
npm run setup
npm start
```

Open http://localhost:3000. The setup prints the demo logins. Their password is `DEMO_PASSWORD` in the file `app/.env`.

The app needs all four member folders in `app/src/modules`. It does not start if one is missing.

- [docs/RUN.md](docs/RUN.md): full setup, tests, PostgreSQL and common errors
- [docs/TOUR.md](docs/TOUR.md): folder map, and how one prompt travels through the code

## Project structure

```
app/                  everything that runs
  src/core/           shared code: login, database, layout, security
  src/modules/        the features, one folder per member
  scripts/            setup and demo data
docs/                 how to run it, and a tour of the code
```

| Folder in `app/src/modules` | Member | Features |
|---|---|---|
| `member1` | Taseen | F1, F2, F17, F18, F19 |
| `member2` | Kazi | F3, F4, F5, F7, F16 |
| `member3` | Nahid | F6, F8, F9, F10, F11 |
| `member4` | Abraar | F12, F13, F14, F15, F20 |

## Known limits

- Payments are simulated. No real money moves.
- Run only one server process, because the request counters are kept in memory.
- The firewall uses patterns. It stops common attacks, not every attack.
- Private data means e-mail addresses, phone numbers and card numbers. Names and street addresses are not found.
- AI providers were tested with a local fake server, not with paid accounts.
- Data from the first version of the project cannot be moved over.

## Use of AI

Most of this code was first written by an AI tool, Claude Code.
Each member is responsible for reading, understanding and improving their own module.
