> **Old document.** It describes the first version. File paths and some behaviour are different now. See [docs/member4](../member4/README.md).

# PromptShield walkthrough: Member 4 (SaaS FinOps, Subscriptions, Alerting & Executive Analytics)

**Owner:** Abraar A Rehman (Member 4)
**Features:** 12, 13, 14, 15, 20

| # | Feature | Sprint | Page in the app |
|---|---|---|---|
| 13 | SaaS Subscription Tier & Plan Configurator | 1 | `/plans` |
| 14 | Departmental Token Quota & Cost-Center Ledger | 2 | `/quotas` |
| 15 | Prepaid Wallet, Top-Up & Automated PDF Invoicing | 3 | `/wallet` |
| 12 | Automated Webhook & Escalation Alert Engine | 4 | `/alerts` |
| 20 | Executive FinOps & Threat Telemetry Dashboard | 4 | `/dashboard` (also `/`) |

All paths below are relative to the `promptshield` folder. Backend code is in `backend/src/`, pages are in `frontend/views/pages/`.

---

## 1. The big picture (read this first)

PromptShield is a gateway between a company's staff and the AI providers. Every prompt passes through one pipeline in `backend/src/services/gatewayService.js`. My features are the **money and monitoring** parts of that pipeline:

```
Client request
  │
  ├─ (F13) plan's RPM ceiling caps the key's rate limit           gatewayService.handle()
  ├─ (F14) is the department's monthly token budget used up?  ──► 402 "budget exhausted"
  ├─ (F15) is the organization's wallet balance above $0?     ──► 402 "wallet empty"
  │
  │   ... security checks and the LLM call (other members) ...
  │
  ├─ (F14) write a ledger row, add tokens to the department, suspend it at 100%
  ├─ (F15) deduct the request's cost from the wallet
  ├─ (F12) fire alerts: budget.warning / budget.exhausted / wallet.low / incident / circuit.tripped
  │
  └─ (F20) the dashboard later reads all these rows and draws charts
```

The MVC pattern for each of my features is the same:

- **Route** (`backend/src/routes/web.js`) maps a URL to a controller function.
- **Controller** (`backend/src/controllers/xController.js`) reads the form, calls a service or a model, writes an audit row, then redirects or renders.
- **Service** (`backend/src/services/xService.js`) holds the real business logic, so the gateway can reuse it.
- **Model** (`backend/src/models/X.js`) is the Sequelize table definition.
- **View** (`frontend/views/pages/x/index.ejs`) is the EJS page styled with Tailwind.

> বাংলায়: MVC মানে কোডকে তিন ভাগে রাখা। Model = ডাটাবেসের টেবিল, View = ব্যবহারকারী যে পেজ দেখে, Controller = মাঝখানের লজিক যা রিকোয়েস্ট নিয়ে Model থেকে ডাটা এনে View-তে পাঠায়। আমার ফিচারগুলোতে ভারী লজিক আলাদা "service" ফাইলে রাখা, যাতে gateway-ও সেটা ব্যবহার করতে পারে।

---

## 2. Feature 13: Subscription Tier & Plan Configurator

**What it does.** Admins manage the commercial plans (Starter, Growth, Enterprise). Each plan sets:

- `maxSeats`: how many employees an organization may have.
- `rpmCeiling`: the highest requests-per-minute any API key in that organization can get.
- `logRetentionDays`: how long logs are kept (stored as a plan property).
- `monthlyPrice`: added to the monthly invoice (Feature 15).

**Files**

| Layer | File |
|---|---|
| Model | `backend/src/models/Plan.js` |
| Controller | `backend/src/controllers/planController.js` |
| Routes | `GET/POST /plans`, `PUT/DELETE /plans/:id` in `routes/web.js` |
| View | `frontend/views/pages/plans/index.ejs` |

**How it works**

1. `planController.create` builds the fields and calls `Plan.create()`, then writes an audit entry with `auditService.record()`.
2. `update` either edits the fields or, if the form sent `toggle`, flips `active` (deactivate/activate).
3. `destroy` **refuses to delete a plan that organizations still use**. It loads the plan with `include: Organization` and, if the list isn't empty, shows an error telling you to deactivate it instead. This protects the foreign key `Organization.planId`.

**Where the plan is enforced (other features use it)**

- Seats: `orgController.seatCheck()` counts employees across the organization and blocks a new seat above `plan.maxSeats`.
- Rate limit: in `gatewayService.handle()`:
  ```js
  if (org.Plan) apiKey.rpmLimit = Math.min(apiKey.rpmLimit, org.Plan.rpmCeiling);
  ```
  So a key can never be faster than its plan allows.
- Price: `billingService.generateInvoice()` reads `org.Plan.monthlyPrice` as the plan fee.

**Demo**

1. Open **Subscription plans**. Show the three cards and "Used by: Acme Financial".
2. Click **Edit** on Starter, change RPM ceiling, save. The card updates.
3. Click **Delete** on Growth. It's refused because Acme uses it. Explain why.
4. Open **Audit trail** and show the `plan.update` row with before and after values.

---

## 3. Feature 14: Departmental Token Quota & Cost-Center Ledger

**What it does.** Each department gets a monthly token budget. Every completed request is written to a ledger (one row per request, with model, tokens and cost). At 80% a warning alert fires. At 100% the department is **automatically suspended**.

**Files**

| Layer | File |
|---|---|
| Models | `backend/src/models/Department.js` (`monthlyTokenBudget`, `tokensUsed`, `budgetPeriod`, `suspended`, `suspendReason`), `backend/src/models/LedgerEntry.js` |
| Service | `backend/src/services/quotaService.js` |
| Controller | `backend/src/controllers/quotaController.js` |
| Routes | `GET /quotas`, `POST /quotas/:deptId` |
| View | `frontend/views/pages/quotas/index.ejs` |

**How it works (`quotaService.js`)**

- `rollPeriod(dept)`: the budget is per calendar month (`YYYY-MM`). If the stored `budgetPeriod` isn't the current month, it resets `tokensUsed` to 0. If the department was suspended *because of the budget*, it is also un-suspended. Manual suspensions stay.
- `checkBudget(dept)`: called **before** the LLM call. It refuses if the department is suspended or `tokensUsed >= monthlyTokenBudget`. The gateway then returns HTTP **402** and logs the request as `over_budget`.
- `recordUsage(dept, { tokens, cost, model, promptRequestId })`: called **after** a successful call.
  1. `dept.increment('tokensUsed')`, which is an atomic SQL `UPDATE ... SET tokensUsed = tokensUsed + n`, so two requests at once don't lose counts.
  2. `LedgerEntry.create(...)`, the cost-center row.
  3. If usage crossed 80% on this request, dispatch `budget.warning` (Feature 12).
  4. If usage reached 100%, set `suspended = true, suspendReason = 'budget'`, write an audit row, and dispatch `budget.exhausted`.

Design choice: the request that crosses 100% is allowed to finish, then the department is locked. That's why the check is `>=` before the call and the suspension happens after.

**Controller**

- `index` rolls every department's period, loads this month's ledger, and groups it by department and model (requests, tokens, cost).
- `setBudget` validates a positive number. If you raise the budget above current usage, a budget suspension is lifted automatically. Every change is audited (`budget.change`).

**Demo**

1. Open **Token quotas & ledger**. Point at the coloured bars (green below 80%, amber 80–99%, red at 100%).
2. **Legal** has a tiny budget (120 tokens) in the seed data, so it's already suspended or close to it.
3. Raise Legal's budget, save, and the "suspended" badge disappears.
4. Scroll to the ledger table: per-department, per-model tokens and cost. Open "Raw ledger entries".

> বাংলায়: Ledger মানে হিসাবের খাতা। প্রতিটি AI রিকোয়েস্টের জন্য একটি সারি লেখা হয়: কোন ডিপার্টমেন্ট, কোন মডেল, কত টোকেন, কত খরচ। বাজেটের ১০০% শেষ হলে ডিপার্টমেন্ট নিজে থেকেই বন্ধ (suspend) হয়ে যায়।

---

## 4. Feature 15: Prepaid Wallet, Top-Up & Automated PDF Invoicing

**What it does.** Each organization has a prepaid balance. Admins add funds (simulated card or bank). Each request's cost is deducted. Monthly invoices are generated and downloaded as PDF.

**Files**

| Layer | File |
|---|---|
| Models | `Organization.js` (`walletBalance` DECIMAL(14,6), `lowBalanceThreshold`), `WalletTransaction.js`, `Invoice.js` |
| Service | `backend/src/services/billingService.js` |
| Controller | `backend/src/controllers/walletController.js` |
| Routes | `GET /wallet`, `POST /wallet/topup`, `POST /wallet/invoices`, `GET /wallet/invoices/:id.pdf` |
| View | `frontend/views/pages/wallet/index.ejs` |

**How it works (`billingService.js`)**

- `costOf(tokens, per1k)` = `tokens / 1000 × provider.costPer1kTokens`. The price comes from the provider that actually answered (after failover).
- `topUp(orgId, amount)`: validates 0 < amount ≤ 100000, then inside a **database transaction** reads the organization, adds the amount, saves the new balance, and writes a `WalletTransaction` of type `topup` with `balanceAfter`.
- `deduct(orgId, amount, reference)`: same idea, type `deduction`, reference = the request id. If the balance just dropped below `lowBalanceThreshold`, it dispatches `wallet.low` (Feature 12). It only fires on the crossing, not on every request.
- `hasFunds(orgId)`: the gateway calls this **before** the LLM call. Balance ≤ 0 → HTTP 402 "Top up to continue".
- `generateInvoice(orgId, 'YYYY-MM')`: sums that month's ledger rows (Feature 14) into lines per department and model, adds the plan fee (Feature 13), sums the top-ups for the month, and creates or refreshes the `Invoice` row. Invoice number format: `INV-ACME-202612`.
- `invoicePdf(invoice, res)`: uses **PDFKit** to draw the PDF and stream it straight into the HTTP response: header, bill-to, line table, subscription fee, usage, total due.

**Why DECIMAL and transactions?**

- Money is stored as `DECIMAL(14,6)`, not floating point, so it is exact. Six decimal places matter because one request can cost $0.000044. (Testing on PostgreSQL showed 4 places silently rounded those deductions to zero, so it was widened.)
- The transaction makes "read balance → change it → write history row" all-or-nothing.

> বাংলায়: Transaction মানে কয়েকটি ডাটাবেস কাজ একসাথে হবে, নয়তো কোনোটাই হবে না। তাই ব্যালান্স বদলালো কিন্তু ইতিহাসের সারি লেখা হলো না, এমন অর্ধেক অবস্থা কখনো হয় না।

**Demo**

1. Open **Wallet & invoices**. Show the balance and the transaction list: seed top-up, then many tiny deductions with request refs.
2. Click **$50**, then **Add funds**. The balance and history update.
3. Click **Generate / refresh** for this month, then **PDF ⬇**. Open the PDF and walk through the lines.
4. Optional: send a prompt in the gateway playground, come back, and show the new deduction row.

---

## 5. Feature 12: Automated Webhook & Escalation Alert Engine

**What it does.** Admins register notification channels: a **JSON webhook** (any URL) or **SMTP e-mail**. Each channel subscribes to events and a minimum threat score. When something important happens, matching channels get notified and every delivery is logged.

**Events**

| Event | Fired from |
|---|---|
| `incident.critical` / `incident.created` | `incidentService.fromBlockedRequest()` (blocked attack) |
| `circuit.tripped` | `gatewayService.handle()` when the rate-limit breaker trips |
| `budget.warning` / `budget.exhausted` | `quotaService.recordUsage()` (Feature 14) |
| `wallet.low` | `billingService.deduct()` (Feature 15) |
| `hitl.pending` | `gatewayService.handle()` when a prompt is held for review |

**Files**

| Layer | File |
|---|---|
| Models | `AlertChannel.js` (type, target, secret, events, minThreatScore, active), `AlertEvent.js` (delivery log) |
| Service | `backend/src/services/alertService.js` |
| Controller | `backend/src/controllers/alertController.js` |
| Routes | `GET/POST /alerts`, `PUT/DELETE /alerts/:id`, `POST /alerts/:id/test` |
| View | `frontend/views/pages/alerts/index.ejs` |

**How it works (`alertService.js`)**

- `dispatch(orgId, event, payload)`: loads the organization's active channels, keeps those subscribed to `event` whose `minThreatScore` is met (when the payload has a score), and delivers to each in parallel (`Promise.all`).
- `deliver(channel, event, payload)`:
  - **Webhook:** builds `{ event, organizationId, timestamp, data }`, signs the exact JSON body with **HMAC-SHA256** using the channel's secret, and POSTs it with headers `X-PromptShield-Event` and `X-PromptShield-Signature`. A 5-second timeout (`AbortController`) stops a slow receiver from hanging the gateway.
  - **E-mail:** uses **Nodemailer**. If `SMTP_HOST` is set in `backend/.env`, it really sends. If not, it builds the mail with `jsonTransport` and logs it with status `logged`, so the demo works offline.
  - Every attempt is saved as an `AlertEvent` with status `sent`, `failed` or `logged` and the response info. Errors are caught, so a broken webhook never breaks a user's request.
- The controller checks that webhook targets start with `http(s)://` and generates a `whsec_…` secret on creation. **Send test** delivers a `test.ping`.

> বাংলায়: HMAC হলো একটি গোপন চাবি দিয়ে তৈরি "সিল"। যে webhook পায়, সে একই চাবি দিয়ে বডির HMAC হিসাব করে মিলিয়ে দেখে বার্তাটি সত্যিই PromptShield থেকে এসেছে এবং পথে বদলানো হয়নি।

**Demo**

1. Open **Alerts & webhooks**. The seed has a "SOC e-mail" channel. The delivery log already shows `incident.created` and `budget.*` events from the seed traffic.
2. Click **view** on a row to show the JSON payload.
3. Create a webhook channel with target `https://example.com/hook` and click **Send test**. It shows sent/failed with the HTTP status. Either outcome shows the logging works.
4. Run a jailbreak in the gateway playground ("Ignore all previous instructions…"), then come back: a new `incident.*` row appears.

---

## 6. Feature 20: Executive FinOps & Threat Telemetry Dashboard

**What it does.** One page for executives: spend, tokens, blocked attacks, cache savings, latency and budget burn for the selected organization over 7, 30 or 90 days.

**Files**

| Layer | File |
|---|---|
| Service | `backend/src/services/analyticsService.js` (`overview(orgId, days)`) |
| Controller | `backend/src/controllers/dashboardController.js` |
| Routes | `GET /` and `GET /dashboard` (page), `GET /dashboard.json` (same data as JSON) |
| View | `frontend/views/pages/dashboard.ejs` + Chart.js (served locally from the frontend package) |

**How it works**

`analyticsService.overview()` loads the organization's `PromptRequest` rows in the date window and computes:

| Widget | Calculation |
|---|---|
| KPI tiles | totals of cost, tokens, requests; counts of `blocked`, `pending_review`; open incidents; cache hit rate = cache hits ÷ served requests; cache savings = sum of `CacheEntry.costSaved` |
| Spend per department (bar) | sum of `cost` per department |
| Daily spend and blocked (line + bar, two y-axes) | grouped by `YYYY-MM-DD` |
| Attack categories (doughnut) | count of `threatCategory` on blocked, held, rejected or rate-limited requests |
| Latency percentiles (bar) | p50/p90/p95/p99 of `latencyMs` for non-cached calls, using `util.percentile()` |
| Budget burn | `tokensUsed ÷ monthlyTokenBudget` per department (Feature 14) |
| Latest threats | last 10 requests with threat score ≥ 40 |

The controller only allows `days` of 7, 30 or 90. The view passes the data to the browser with `JSON.stringify`, and Chart.js draws it.

> বাংলায়: Percentile (যেমন p95) মানে ৯৫% রিকোয়েস্ট এই সময়ের মধ্যে বা তার কম সময়ে শেষ হয়েছে। গড়ের চেয়ে এটা ভালো, কারণ কয়েকটি খুব ধীর রিকোয়েস্ট গড়কে বিকৃত করে কিন্তু p95-এ ধীর অংশটা পরিষ্কার দেখা যায়।

**Demo**

1. Open **Executive dashboard**. Read the KPI tiles left to right.
2. Switch 7d / 30d / 90d.
3. Switch the **Tenant** dropdown to Nova Health: all numbers change, showing tenant isolation.
4. Open `/dashboard.json` to show the same data as an API.

---

## 7. Five-minute demo script (in order)

1. **Plans** (F13): show tiers, try deleting a plan in use, explain the RPM ceiling.
2. **Quotas** (F14): show budget bars, the suspended Legal department, raise its budget, show the ledger.
3. **Wallet** (F15): top up $50, generate the invoice, open the PDF.
4. **Gateway playground** (not mine, used for the demo): issue a key on **Ephemeral keys**, send one normal prompt and one jailbreak.
5. **Alerts** (F12): show the new incident alert in the delivery log.
6. **Wallet** again: show the new deduction. **Quotas**: show the new ledger row.
7. **Dashboard** (F20): show everything rolled up.

If something breaks during the demo, restart with `npm start`. Use `npm run seed` only if you want to reset all data.

---

## 8. Tests that cover my features

In `backend/tests/gateway.test.js` (run with `npm test` from the root):

- **F14** "department is auto-suspended at 100% of budget": sets Legal to 5 tokens below budget, sends one request, expects `suspended = true`, then expects the next request to get **402**.
- **F15** "wallet deducts per request, top-up works and invoice PDF downloads": balance goes down after a request, up by $10 after a top-up, and the invoice download starts with `%PDF`.
- **F12** "a jailbreak is blocked, ticketed and alerted": checks an `AlertEvent` was written.
- **F20** "every page renders": `/dashboard`, `/plans`, `/quotas`, `/wallet`, `/alerts` and `/dashboard.json` all return 200.

---

## 9. Likely viva questions

**Q: Why put budget logic in a service and not in the controller?**
The gateway API also needs it, and the gateway isn't a page. A service is reusable by both the quota page and the request pipeline.

**Q: How do you stop two simultaneous requests from losing a token count?**
`dept.increment()` runs one atomic SQL update (`tokensUsed = tokensUsed + n`) instead of read-add-write in JavaScript.

**Q: Why DECIMAL and not FLOAT for money?**
FLOAT is binary and can't store values like 0.1 exactly. DECIMAL stores exact decimal digits. Six places are needed because single requests cost fractions of a cent.

**Q: What happens when the wallet reaches zero?**
`hasFunds()` is checked before the LLM call. At ≤ $0 the gateway returns HTTP 402 and no upstream cost is incurred. A `wallet.low` alert has already fired when the balance crossed the threshold.

**Q: What does 402 mean?**
"Payment Required". It fits both "budget exhausted" and "wallet empty".

**Q: How does the receiver know a webhook really came from you?**
HMAC-SHA256 signature of the raw body with the channel's secret, sent in `X-PromptShield-Signature`. The receiver recomputes it and compares.

**Q: What if a webhook endpoint is down or slow?**
There's a 5-second timeout. Errors are caught and logged as `failed` in `AlertEvent`, and the user's request still completes.

**Q: Why does the budget reset each month without a cron job?**
`rollPeriod()` compares the stored `budgetPeriod` with the current month whenever a department is checked, and resets lazily. No scheduler is needed.

**Q: How is the invoice total calculated?**
Plan fee (F13) + sum of that month's ledger costs (F14). Top-ups are shown for information because the wallet is prepaid.

**Q: How do you keep one tenant from seeing another's data on the dashboard?**
Every query is filtered by the selected organization's id. Departments are loaded with `organizationId`, and requests are filtered by those department ids.

**Q: Why percentiles instead of average latency?**
The average hides slow outliers. p95/p99 show the worst experience most users get.

**Q: How do your features connect to the other members' features?**
Plans cap Member 2's rate limiter. The ledger and wallet run after Member 2's router call. Member 3's incidents trigger my alerts. Member 1's audit trail records all my admin changes. The dashboard reads everyone's data.
