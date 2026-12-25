# Member 1: organizations, providers, templates, audit, reports

Code: `app/src/modules/member1/`

| Feature | What it does |
|---|---|
| F1 | Organizations, departments, employees and seat limits |
| F2 | Safe storage of AI provider keys, and the fallback order of each department |
| F17 | Prompt templates with blanks, versions and a lock |
| F18 | Audit trail: who changed what, and proof that nobody edited it |
| F19 | Compliance report as page, CSV and PDF |

## Files

| Feature | Service (the rules) | Controller | Pages | Models |
|---|---|---|---|---|
| F1 | `organizationService.js` | `orgController.js` | `views/orgs` | `Organization`, `Department`, `Employee` |
| F2 | `providerService.js` | `providerController.js` | `views/providers` | `Provider`, `DepartmentProvider` |
| F17 | `templateService.js` | `templateController.js` | `views/templates` | `PromptTemplate` |
| F18 | `auditService.js` | `auditController.js` | `views/audit` | `AuditLog`, `AuditHead` |
| F19 | `reportService.js` | `reportController.js` | `views/reports` | none: it reads other tables |

## Routes

| Address | Role |
|---|---|
| `GET /orgs`, `GET /orgs/:id` | manager |
| `POST /orgs`, `DELETE /orgs/:id` | platform admin |
| `PUT /orgs/:id`, `POST /orgs/:id/departments`, `PUT` and `DELETE /departments/:deptId` | admin |
| `POST /departments/:deptId/employees`, `PUT` and `DELETE /employees/:empId` | admin |
| `GET` and `POST /providers`, `PUT` and `DELETE /providers/:id`, `POST /providers/chain/:deptId` | admin |
| `GET /templates`, `GET /templates/:id` | employee |
| `POST /templates`, `PUT` and `DELETE /templates/:id`, `POST /templates/:id/lock`, `POST /templates/:id/restore` | manager |
| `GET /audit`, `GET /reports`, `GET /reports/export.csv`, `GET /reports/export.pdf` | manager |

## Demo steps

Log in as `rafi@acme.example` (admin).

1. **F1**: Open **Organization**. Add an employee to Engineering, with a first password of 10 characters or more. The employee must choose a new one at the first login. Edit the employee and change the role.
2. **F1**: In Legal, set the seats to 1 and add an employee. The app refuses, because the seat is taken.
3. **F2**: Open **Provider vault & router**. The keys are masked. Change the fallback order of a department and save.
4. **F17**: Open **Prompt templates** and open *Code review checklist*. Fill in the blanks and send the text to the gateway. Edit the template: version 2 appears. Restore version 1: it becomes version 3.
5. **F18**: Open **Audit trail**. Your changes are at the top, with the old and new values. The page says that the chain is fine.
6. **F19**: Open **Compliance reports**. Choose dates and download the CSV and the PDF.

## Tests

```bash
cd app
node --test "src/modules/member1/tests/*.test.js"
```

| File | Checks for example |
|---|---|
| `f01-organizations.test.js` | Edit an employee; a new role works at once; seat limits |
| `f02-providers.test.js` | Keys are encrypted and masked; a provider of another organization is refused |
| `f17-templates.test.js` | Versions, restore, lock, blanks, send to the gateway |
| `f18-audit.test.js` | The database refuses to change or delete rows; missing newest rows are found |
| `f19-reports.test.js` | PII in blocked prompts is counted; CSV and PDF |

## Likely faculty questions

**How are companies kept apart?**
Every service gets the `organizationId` of the logged-in user and uses it in every query. An id of another company gives 404. `core/tests/isolation.test.js` checks this.

**Why are provider keys encrypted and not hashed?**
We must send the real key to the provider, so we need it back. A hash cannot be turned back. We use AES-256-GCM with `MASTER_KEY`. Passwords are different: we only compare them, so they are hashed.

**What is a seat? Where is the limit checked?**
One employee uses one seat. `addEmployee` checks the department limit and the plan limit in one transaction.

**How does the audit trail find a changed row?**
Each row stores a hash of its own data plus the hash of the row before it. If one row changes, its hash no longer fits. `verifyChain` checks all rows. Database triggers also refuse updates and deletes.

**What if somebody deletes the newest rows?**
The chain alone cannot see that. So `AuditHead` stores the number of rows and the last hash, signed with a secret key.

**Can the audit trail be broken at all?**
Yes. A person with the database **and** the secret key could write a new chain. A real company would also copy the log to another system.

**Why does editing a template make a new version?**
So you can always see and restore the old text. Old versions never change.

**Why is there a `'` before some cells in the CSV?**
A cell that starts with `=` could run as a formula in Excel. The `'` stops that.

## Before you present: make it your own

1. Read every file in your module. Start with the services.
2. Run your tests: see "Tests" above.
3. Break one rule in a service on purpose. Run the tests and see which one fails. Then undo it.
4. Make at least one real change of your own, and commit it from **your own** GitHub account.
5. Be ready to explain any line without notes.
