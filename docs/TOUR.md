# Tour of the code

## Folder map

```
app/                       everything that runs
├── package.json           commands and packages
├── .env.example           all settings, with explanations
├── scripts/               setup, demo data, create-admin
├── data/                  your database (not in Git)
└── src/
    ├── server.js          starts the app
    ├── app.js             builds the Express app: the order of all steps
    ├── core/              shared by everybody
    │   ├── auth/          login, passwords, sessions
    │   ├── config/        settings and database connection
    │   ├── middleware/    who is logged in, roles, CSRF, errors
    │   ├── models/        User, Session, PromptRequest, and all links between tables
    │   ├── services/      encryption, input checks, safe HTTP, background jobs
    │   ├── views/         layout, login page, error page
    │   ├── public/        CSS and browser scripts
    │   └── tests/         login, isolation, safety
    └── modules/
        ├── member1/       F1  F2  F17 F18 F19
        ├── member2/       F3  F4  F5  F7  F16
        ├── member3/       F6  F8  F9  F10 F11
        └── member4/       F12 F13 F14 F15 F20
docs/                      these documents
.github/workflows/ci.yml   automatic checks on GitHub
```

Every module has the same folders:

| Folder | Job (MVC) |
|---|---|
| `routes/` | Which address calls which controller, and which role is needed |
| `controllers/` | Reads and checks the input, calls a service, shows a page |
| `services/` | The rules of the feature. All real work is here |
| `models/` | The tables |
| `views/` | The pages (EJS). No calculations here |
| `tests/` | One test file for each feature |
| `index.js` | Tells the app about the module: routes, menu, background jobs |

## How a page works

Example: a manager opens `/incidents`.

1. `app.js` loads the session and the user from the database (`core/middleware/auth.js`).
2. `core/auth/routes.js` sends people without a login to `/login`.
3. `modules/member3/routes/index.js` finds the address and checks the role with `allow('manager')`.
4. `incidentController.index` checks the filter and calls `incidentService.overview(req.org.id, …)`.
5. The service reads only rows of this organization. This is how companies stay apart.
6. The controller shows `views/incidents/index.ejs`.

A form (POST) also needs the secret CSRF token. `core/middleware/csrf.js` checks it.

## How one prompt travels

A program sends `POST /api/v1/chat` with a key. `gatewayService.handle()` (member 2) runs these steps:

| Step | Feature | File | If it says no |
|---|---|---|---|
| 1. Is the key valid? | F3 | `member2/services/keyService.js` | 401 |
| 2. Is the request correct? | F4 | `member2/services/gatewayService.js` | 400 |
| 3. Too many requests? | F7, F13 | `member2/services/rateLimiter.js` | 429 |
| 4. Budget left? | F14 | `member4/services/quotaService.js` | 402 |
| 5. Money in the wallet? | F15 | `member4/services/billingService.js` | 402 |
| 6. Is it an attack? | F6, F8 | `member3/services/threatService.js` | 403 and an incident (F10) |
| 7. Is it risky? | F9 | `member3/services/approvalService.js` | 202, a manager decides |
| 8. Remove secret words | F8 | `member3/services/policyService.js` | |
| 9. Hide personal data | F5 | `member2/services/piiService.js` | |
| 10. Asked before? | F16 | `member2/services/cacheService.js` | the answer comes from the cache |
| 11. Ask the AI providers in order | F2, F4 | `member2/services/failoverService.js` | 502 when all fail |
| 12. Put personal data back | F5 | `member2/services/piiService.js` | |
| 13. Write down tokens and cost | F14, F15 | `quotaService.js`, `billingService.js` | |

Alerts (F12) are only written to the database here. A background job sends them, so a prompt never waits for a slow webhook.

## Background jobs

They run inside the app. Each module lists its jobs in its `index.js`.

| Job | How often | Feature |
|---|---|---|
| Send alerts, try failed ones again | 5 seconds | F12 |
| Delete expired PII | 5 minutes | F5 |
| Free approvals that got stuck | 5 minutes | F9 |
| Delete old keys, cache entries and sessions | 1 hour | F3, F16 |
| Delete logs older than the plan allows | 6 hours | F13 |
| Make invoices for the last month | 6 hours | F15 |

## Add something new

1. Table: add a file to `models/`, and its links to `core/models/associations.js`.
2. Rules: write a function in `services/`.
3. Page: add a controller, a route with a role, and a view. Put `<%- csrf %>` in every form.
4. Always filter by `organizationId`.
5. Write a test. Run `npm test` and `npm run lint`.
