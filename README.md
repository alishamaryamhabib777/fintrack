# FinTrack: Personal Finance & Subscription Tracker

A web application for managing personal finances: record income and expenses across multiple accounts, set monthly budgets, and track recurring subscriptions, with automatic alerts and summary reports. Built on a normalized **MySQL 8** database with a Node.js/Express API and a lightweight web interface.

**Author:** Alisha Maryam Habib

---

## Features

- **Accounts:** bank, cash and digital wallets, each with its own balance.
- **Transactions:** income, expenses and transfers between accounts. Balances update automatically.
- **Categories:** default categories with sub-categories (for example Food, then Groceries).
- **Monthly budgets:** a limit per category with live progress (warning at 80%, exceeded at 100%).
- **Subscriptions:** cost, billing cycle, renewal date and status, with a "Mark paid" action and a full price-change history.
- **Alerts:** budget warnings and upcoming-renewal notifications, with read/unread tracking.
- **Dashboard and reports:** income, expenses, savings, spending by category and a monthly trend chart.
- **Authentication:** registration and login with bcrypt-hashed passwords and JWT sessions. Each user sees only their own data.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, vanilla JavaScript (served by Express, no build step) |
| Backend | Node.js, Express.js |
| Database | MySQL 8.0.16 or newer |
| DB tool | MySQL Workbench |
| Version control | Git and GitHub |

## Project Structure

```
fintrack_mysql/
├── database/
│   ├── 01_schema.sql     # DDL: database, tables, constraints, indexes
│   ├── 02_logic.sql      # Triggers and stored procedures
│   ├── 03_seed.sql       # Sample data (DML)
│   └── 04_queries.sql    # Demo queries (DRL) for reports
├── public/
│   ├── index.html        # App shell, login and register
│   ├── style.css         # Styling
│   └── app.js            # Dashboard, transactions, budgets, subscriptions, alerts
├── db.js                 # MySQL connection pool
├── server.js             # REST API
├── test.js               # End-to-end API check
├── smoke.js              # Browser-simulation UI check
├── package.json
├── .env.example          # Environment template (copy to .env)
└── README.md
```

## Database Design

The schema has **8 tables**, normalized to 3NF/BCNF:

| Table | Purpose |
|---|---|
| `users` | Registered users (unique email, hashed password) |
| `accounts` | A user's bank, cash or wallet accounts and balances |
| `categories` | Income/expense categories; `parent_id` is a self-reference for sub-categories |
| `budgets` | Monthly spending limit per user, category and month |
| `subscriptions` | Recurring services: amount, billing cycle, next due date, status |
| `transactions` | The ledger: income, expense and transfer records |
| `subscription_history` | Log of every subscription price change |
| `alerts` | Budget and renewal notifications |

**Relationships (all one-to-many):** a user owns accounts, budgets, subscriptions and alerts; categories group subscriptions, limit budgets and classify transactions; subscriptions generate transactions and log history; budgets trigger alerts.

**Normalization summary**
- **1NF:** atomic values, no repeating groups, a primary key on every table (`AUTO_INCREMENT` ids).
- **2NF:** account details depend only on `account_id`, so accounts are separate from transactions.
- **3NF / BCNF:** category name and type live only in `categories`; price changes live in `subscription_history`; spending is computed from transactions rather than stored.

### Constraints
Primary and foreign keys, `NOT NULL`, `UNIQUE` (email, account name per user, one budget per category per month), `CHECK` (positive amounts, valid transfer rules), and `ENUM` types for fixed value sets. Money uses `DECIMAL(14,2)` to avoid rounding errors.

### Triggers and stored procedures

| Feature | Implementation |
|---|---|
| Balance updates on insert, update and delete (including transfers) | Triggers `txn_after_insert/update/delete` and procedure `apply_txn` |
| Budget warning at 80%, exceeded at 100% (once each) | Trigger `txn_budget_alert` |
| Price-change logging | Trigger `sub_price_history` |
| Data rules (budget month starts on day 1, alert references, category parent) | Triggers `budgets_month_check`, `alerts_ref_check`, `categories_parent_check` |
| Upcoming renewal alerts | `CALL generate_renewal_alerts(3);` |
| Pay a subscription and move its due date | `CALL pay_subscription(1, NULL);` |
| Monthly income, expenses and savings | `CALL monthly_summary(1, 2026, 12);` |
| Spending by category | `CALL category_spending(1, 2026, 12);` |

## Setup

**Requirements:** [Node.js](https://nodejs.org) (LTS), [MySQL 8](https://dev.mysql.com/downloads/) and MySQL Workbench.

### 1. Create the database
In MySQL Workbench, connect to your local server. Use **File > Open SQL Script** and run these files in order with the lightning-bolt button:

1. `database/01_schema.sql`
2. `database/02_logic.sql`
3. `database/03_seed.sql`
4. `database/04_queries.sql` (optional: demo reports)

File 01 creates the `fintrack` database itself.

### 2. Configure the app
```bash
npm install
copy .env.example .env      # on macOS/Linux: cp .env.example .env
```
Open `.env` and set your values:
```
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=fintrack
JWT_SECRET=a-long-random-string
PORT=3000
```

### 3. Run
```bash
npm start
```
Open **http://localhost:3000** and click **Create an account**. The sample users from the seed file have no password, so register a new user.

## Quick Demo

1. Register and log in.
2. **Accounts:** add "Bank" with an opening balance of 50000.
3. **Budgets:** choose a month and set a Groceries limit of 1000.
4. **Transactions:** add a Groceries expense of 850 dated in that month. A **budget warning** alert is created by the trigger. Add 200 more for a **budget exceeded** alert.
5. **Subscriptions:** add a subscription due today. Click **Mark paid** to see the expense recorded and the due date move forward, and **Change price** to see the history entry.
6. **Alerts:** review and mark alerts as read. On the **Dashboard**, view the totals and charts.

To inspect alerts directly in Workbench:
```sql
USE fintrack;
SELECT alert_id, alert_type, message, is_read, created_at FROM alerts ORDER BY created_at DESC;
```

## REST API

All routes except register and login need the header `Authorization: Bearer <token>`.

| Use case | Endpoint |
|---|---|
| UC1 Register / log in | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me` |
| UC2 Accounts | `GET /api/accounts`, `POST /api/accounts` |
| Categories | `GET /api/categories`, `POST /api/categories` |
| UC3 Transactions | `GET /api/transactions` (filters: `from`, `to`, `category_id`, `account_id`), `POST /api/transactions`, `DELETE /api/transactions/:id` |
| UC4 Budgets | `GET /api/budgets?month=YYYY-MM`, `POST /api/budgets` |
| UC5 Subscriptions | `GET /api/subscriptions`, `POST /api/subscriptions`, `PATCH /api/subscriptions/:id`, `GET /api/subscriptions/:id/history`, `POST /api/subscriptions/:id/pay` |
| UC6, UC7 Alerts | `GET /api/alerts?unread=true`, `PATCH /api/alerts/:id/read`, `POST /api/alerts/check-renewals` |
| UC8 Reports | `GET /api/reports/summary`, `/api/reports/categories`, `/api/reports/trend`, `GET /api/dashboard` |

## Testing

With MySQL running and `.env` configured:
```bash
node test.js      # end-to-end API check
node smoke.js     # loads the UI in a simulated browser and clicks through every page
```

## Security

- Passwords are hashed with bcrypt and never stored in plain text.
- Sessions use signed JWTs that expire after 7 days.
- All SQL uses parameterized queries to prevent SQL injection.
- Every query is scoped to the logged-in user, and ownership of accounts is checked before use.
- User-entered text is escaped before it is shown in the page.
- `.env` is excluded from version control. Never commit real passwords.

## Troubleshooting

| Error | Fix |
|---|---|
| `ER_ACCESS_DENIED_ERROR` | The `DB_PASSWORD` in `.env` is wrong |
| `ER_NOT_SUPPORTED_AUTH_MODE` | In Workbench run: `ALTER USER 'root'@'localhost' IDENTIFIED WITH mysql_native_password BY 'your_password';` |
| `ECONNREFUSED` | MySQL is not running; start the `MySQL80` service |
| `ER_BAD_DB_ERROR` | The database is missing; rerun `01_schema.sql` |
| `EADDRINUSE` | Port 3000 is in use; change `PORT` in `.env` |

## Author

**Alisha Maryam Habib**