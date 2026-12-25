# Member 4: alerts, plans, budgets, wallet, dashboard

Code: `app/src/modules/member4/`

| Feature | What it does |
|---|---|
| F12 | Sends alerts by webhook or e-mail, and tries again when it fails |
| F13 | Subscription plans: seats, requests per minute, how long logs are kept |
| F14 | A token budget for each department, and a ledger of all usage |
| F15 | Prepaid wallet, cost of each prompt, monthly invoices as PDF |
| F20 | Dashboard with numbers and charts |

## Files

| Feature | Service (the rules) | Controller | Pages | Models |
|---|---|---|---|---|
| F12 | `alertService.js` | `alertController.js` | `views/alerts` | `AlertChannel`, `AlertEvent` |
| F13 | `planService.js` | `planController.js` | `views/plans` | `Plan` |
| F14 | `quotaService.js` | `quotaController.js` | `views/quotas` | `LedgerEntry`, budget on `Department` |
| F15 | `billingService.js` | `walletController.js` | `views/wallet` | `WalletTransaction`, `Invoice` |
| F20 | `analyticsService.js` | `dashboardController.js` | `views/dashboard` | none: it reads other tables |

The charts are drawn in the browser by `core/public/js/dashboard.js`.

## Routes

| Address | Role |
|---|---|
| `GET /dashboard`, `GET /dashboard.json` | manager |
| `GET /quotas` | manager |
| `POST /quotas/:deptId` | admin |
| `GET` and `POST /alerts`, `PUT` and `DELETE /alerts/:id`, `POST /alerts/:id/test` | admin |
| `GET /wallet`, `POST /wallet/topup`, `POST /wallet/invoices`, `GET /wallet/invoices/:id.pdf` | admin |
| `GET` and `POST /plans`, `PUT` and `DELETE /plans/:id`, `POST /plans/:id/toggle` | platform admin |

## Demo steps

Log in as `rafi@acme.example` (admin).

1. **F20**: Open **Executive dashboard**. Change the number of days.
2. **F14**: Open **Token quotas & ledger**. Legal is suspended, because it used its small budget of 120 tokens. Set the budget to 5000. Legal is active again.
3. **F15**: Open **Wallet & invoices**. Add $50. The payment is simulated. Click **Generate / refresh** and open the PDF.
4. **F12**: Open **Alerts & webhooks**. Click **Send test**. Without a mail server the log says *logged*: the e-mail was built, but not sent.
5. **F13**: Log out. Log in as `platform@promptshield.example` and open **Subscription plans**. Create a plan. Then try to delete a plan that is in use. The app refuses.

## Tests

```bash
cd app
node --test "src/modules/member4/tests/*.test.js"
```

| File | Checks for example |
|---|---|
| `f12-alerts.test.js` | Signature; retry; a slow receiver does not slow down a prompt |
| `f13-plans.test.js` | Create, change, delete; old logs are deleted, cost records stay |
| `f14-quotas.test.js` | One warning at 80%, stop at 100%; totals with 350 rows; parallel requests |
| `f15-wallet.test.js` | Money is right with parallel requests; one automatic invoice per month; PDF |
| `f20-dashboard.test.js` | Numbers match the log; a department name cannot inject a script |

## Likely faculty questions

**Why does an alert not go out at once?**
`dispatch` only saves it in the database. A background job sends it within 5 seconds. So a prompt never waits for a slow webhook, and no alert is lost when the server restarts.

**What happens when a webhook fails?**
The app tries again after 30 seconds, 2 minutes, 10 minutes and 1 hour. After 5 tries the status is *failed*.

**How does the receiver know that the alert is real?**
Each webhook has a secret. We send an HMAC-SHA256 signature of the message. The receiver calculates it again and compares.

**What is the difference between the budget and the wallet?**
The budget counts **tokens** of one department for one month. The wallet holds **money** of the whole organization. Both must be fine before a prompt is sent.

**Can a department go over its budget?**
A little. The prompt that crosses 100% may finish, because nobody knows the length of an answer before. After that the department is stopped.

**What if two prompts pay at the same moment?**
The change runs in a database transaction that locks the organization row. The token counter uses `increment`, which the database does in one step. The tests send ten at the same time.

**What was wrong with the totals before?**
They were added from the newest 200 rows only. Now the database adds up all rows with `SUM`.

**What is script injection, and how do you stop it?**
A department called `</script><script>...` could run code in the browser. We write `<` as `\u003c` in the chart data. A security header also forbids inline scripts.

**Is the payment real?**
No. It is simulated. A real shop would use a payment company and wait for its confirmation.

**Does an unused month get an invoice?**
Yes, with the plan fee. A job checks this every 6 hours and never makes a second invoice for the same month.

## Before you present: make it your own

1. Read every file in your module. Start with the services.
2. Run your tests: see "Tests" above.
3. Break one rule in a service on purpose. Run the tests and see which one fails. Then undo it.
4. Make at least one real change of your own, and commit it from **your own** GitHub account.
5. Be ready to explain any line without notes.
