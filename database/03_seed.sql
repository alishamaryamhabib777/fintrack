-- Part 3: Sample data (DML). Balances start at opening amounts; triggers adjust them.
USE fintrack;

INSERT INTO users (name, email) VALUES
 ('Alisha Maryam Habib','alisha@example.com'), ('Ahmed Raza','ahmed@example.com');

INSERT INTO categories (category_id, parent_id, category_name, category_type) VALUES
 (1,NULL,'Salary','income'), (2,NULL,'Freelance','income'),
 (3,NULL,'Food','expense'), (4,3,'Groceries','expense'), (5,3,'Dining Out','expense'),
 (6,NULL,'Transport','expense'), (7,NULL,'Bills','expense'),
 (8,NULL,'Entertainment','expense'), (9,NULL,'Education','expense');

INSERT INTO accounts (user_id, acct_name, acct_type, balance) VALUES
 (1,'HBL Savings','bank',50000), (1,'Cash Wallet','cash',5000), (1,'JazzCash','wallet',2000),
 (2,'Meezan Bank','bank',80000);

INSERT INTO budgets (user_id, category_id, monthly_limit, month_start) VALUES
 (1,4,15000,'2026-12-01'), (1,5,8000,'2026-12-01'), (1,6,5000,'2026-12-01'), (1,8,3000,'2026-12-01'),
 (2,3,20000,'2026-12-01');

INSERT INTO subscriptions (user_id, acct_id, category_id, sub_name, amount, billing_cycle, next_due_date) VALUES
 (1,1,8,'Netflix',1500,'monthly','2026-12-16'),
 (1,1,8,'Spotify',600,'monthly','2026-12-20'),
 (1,3,9,'ChatGPT Plus',5500,'monthly','2026-12-15'),
 (2,4,8,'YouTube Premium',900,'monthly','2026-12-28');

INSERT INTO transactions (account_id, category_id, txn_type, amount, txn_date, note) VALUES
 (1,1,'income',120000,'2026-12-01','December salary'),
 (1,2,'income',25000,'2026-12-05','Freelance project'),
 (1,4,'expense',6000,'2026-12-03','Weekly groceries'),
 (2,6,'expense',1200,'2026-12-04','Uber rides'),
 (1,5,'expense',3500,'2026-12-06','Dinner'),
 (1,4,'expense',5500,'2026-12-10','Groceries'),
 (1,5,'expense',4800,'2026-12-12','Family dinner'),
 (1,4,'expense',4500,'2026-12-13','Monthly stock-up'),
 (4,1,'income',150000,'2026-12-01','Salary'),
 (4,3,'expense',9000,'2026-12-09','Food');
-- transfer: HBL -> JazzCash
INSERT INTO transactions (account_id, to_acct_id, txn_type, amount, txn_date, note)
VALUES (1,3,'transfer',5000,'2026-12-11','Top up wallet');

CALL pay_subscription(1, '2026-12-16');                  -- pays Netflix, moves due date
UPDATE subscriptions SET amount = 1800 WHERE sub_id = 2; -- Spotify price hike -> history row
