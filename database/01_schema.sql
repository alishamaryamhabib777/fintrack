-- FinTrack: Personal Finance & Subscription Tracker (MySQL 8)
-- Alisha Maryam Habib | CMS 555847 | CS220 Database Systems
-- Part 1: DDL (tables, constraints, indexes)

DROP DATABASE IF EXISTS fintrack;
CREATE DATABASE fintrack CHARACTER SET utf8mb4;
USE fintrack;

CREATE TABLE users (
    user_id        INT AUTO_INCREMENT PRIMARY KEY,
    name           VARCHAR(100) NOT NULL,
    email          VARCHAR(100) NOT NULL UNIQUE,
    created_at     DATE NOT NULL DEFAULT (CURRENT_DATE),
    password_hash  VARCHAR(100)            -- for login (bcrypt hash)
);

CREATE TABLE accounts (
    account_id  INT AUTO_INCREMENT PRIMARY KEY,
    user_id     INT NOT NULL,
    acct_name   VARCHAR(100) NOT NULL,
    acct_type   ENUM('bank','cash','wallet') NOT NULL,
    balance     DECIMAL(14,2) NOT NULL DEFAULT 0,
    UNIQUE (user_id, acct_name),
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE categories (
    category_id    INT AUTO_INCREMENT PRIMARY KEY,
    parent_id      INT NULL,
    category_name  VARCHAR(100) NOT NULL,
    category_type  ENUM('income','expense') NOT NULL,
    UNIQUE (parent_id, category_name),
    FOREIGN KEY (parent_id) REFERENCES categories(category_id) ON DELETE SET NULL
);

CREATE TABLE budgets (
    budget_id      INT AUTO_INCREMENT PRIMARY KEY,
    user_id        INT NOT NULL,
    category_id    INT NOT NULL,
    monthly_limit  DECIMAL(14,2) NOT NULL CHECK (monthly_limit > 0),
    month_start    DATE NOT NULL,
    UNIQUE (user_id, category_id, month_start),
    FOREIGN KEY (user_id)     REFERENCES users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE CASCADE
);

CREATE TABLE subscriptions (
    sub_id         INT AUTO_INCREMENT PRIMARY KEY,
    user_id        INT NOT NULL,
    acct_id        INT NOT NULL,
    category_id    INT NULL,
    sub_name       VARCHAR(100) NOT NULL,
    amount         DECIMAL(14,2) NOT NULL CHECK (amount > 0),
    billing_cycle  ENUM('weekly','monthly','quarterly','yearly') NOT NULL DEFAULT 'monthly',
    next_due_date  DATE NOT NULL,
    status         ENUM('active','paused','cancelled') NOT NULL DEFAULT 'active',
    UNIQUE (user_id, sub_name),
    FOREIGN KEY (user_id)     REFERENCES users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (acct_id)     REFERENCES accounts(account_id),
    FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE SET NULL
);

CREATE TABLE transactions (
    txn_id           INT AUTO_INCREMENT PRIMARY KEY,
    account_id       INT NOT NULL,
    category_id      INT NULL,
    subscription_id  INT NULL,
    to_acct_id       INT NULL,
    txn_type         ENUM('income','expense','transfer') NOT NULL,
    amount           DECIMAL(14,2) NOT NULL CHECK (amount > 0),
    txn_date         DATE NOT NULL DEFAULT (CURRENT_DATE),
    note             VARCHAR(255),
    -- transfers need a different destination account; other types must not have one
    CHECK ( (txn_type = 'transfer' AND to_acct_id IS NOT NULL AND to_acct_id <> account_id)
         OR (txn_type <> 'transfer' AND to_acct_id IS NULL) ),
    FOREIGN KEY (account_id)      REFERENCES accounts(account_id),
    FOREIGN KEY (to_acct_id)      REFERENCES accounts(account_id),
    FOREIGN KEY (category_id)     REFERENCES categories(category_id) ON DELETE SET NULL,
    FOREIGN KEY (subscription_id) REFERENCES subscriptions(sub_id) ON DELETE SET NULL
);

CREATE TABLE subscription_history (
    history_id  INT AUTO_INCREMENT PRIMARY KEY,
    sub_id      INT NOT NULL,
    old_amount  DECIMAL(14,2) NOT NULL,
    new_amount  DECIMAL(14,2) NOT NULL,
    changed_on  DATE NOT NULL DEFAULT (CURRENT_DATE),
    FOREIGN KEY (sub_id) REFERENCES subscriptions(sub_id) ON DELETE CASCADE
);

CREATE TABLE alerts (
    alert_id    INT AUTO_INCREMENT PRIMARY KEY,
    user_id     INT NOT NULL,
    budget_id   INT NULL,
    sub_id      INT NULL,
    alert_type  ENUM('budget_warning','budget_exceeded','renewal') NOT NULL,
    message     VARCHAR(255) NOT NULL,
    is_read     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id)   REFERENCES users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (budget_id) REFERENCES budgets(budget_id) ON DELETE CASCADE,
    FOREIGN KEY (sub_id)    REFERENCES subscriptions(sub_id) ON DELETE CASCADE
);

CREATE INDEX idx_txn_account_date ON transactions (account_id, txn_date);
CREATE INDEX idx_txn_category     ON transactions (category_id);
CREATE INDEX idx_sub_due          ON subscriptions (status, next_due_date);
CREATE INDEX idx_alert_user_read  ON alerts (user_id, is_read);
