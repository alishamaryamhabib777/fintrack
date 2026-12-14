# FinTrack (MySQL 8 + Node.js/Express)

## Setup (MySQL Workbench)
1. Open Workbench, connect to your local MySQL server.
2. File > Open SQL Script, run these in order with the lightning-bolt button:
   `database/01_schema.sql`, `02_logic.sql`, `03_seed.sql`, then `04_queries.sql` (demo reports).
3. In a terminal inside this folder: `npm install`
4. Copy `.env.example` to `.env`, set `DB_PASSWORD` (your MySQL root password) and `JWT_SECRET`.
5. `npm start`, then open http://localhost:3000 and register a new user.

Requires MySQL 8.0.16 or newer (CHECK constraints, recursive CTE). `node test.js` runs a quick API check.

## Database features
| Feature | Where |
|---|---|
| Balance auto-update (insert/update/delete, transfers) | triggers `txn_after_insert/update/delete` + procedure `apply_txn` |
| Budget warning at 80% / exceeded at 100% | trigger `txn_budget_alert` |
| Price change log | trigger `sub_price_history` |
| Data rules (month_start day 1, alert references, category parent) | triggers `*_check` |
| Renewal alerts | `CALL generate_renewal_alerts(3);` |
| Pay subscription + move due date | `CALL pay_subscription(1, NULL);` |
| Reports | `CALL monthly_summary(1,2026,12);` `CALL category_spending(1,2026,12);` |

## API (all except register/login need `Authorization: Bearer <token>`)
Auth `/api/auth/register|login`, `/api/me` · `/api/accounts` · `/api/categories` · `/api/transactions` ·
`/api/budgets?month=YYYY-MM` · `/api/subscriptions` (+ `/:id/pay`, `/:id/history`) ·
`/api/alerts` (+ `/:id/read`, `/check-renewals`) · `/api/reports/summary|categories|trend` · `/api/dashboard`
