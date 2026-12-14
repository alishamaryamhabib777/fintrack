-- Part 4: Demo queries (DRL) for the viva
USE fintrack;

-- Q1: Net worth per user (all accounts combined)
SELECT u.name, SUM(a.balance) AS total_balance
FROM users u JOIN accounts a USING (user_id) GROUP BY u.name;

-- Q2: Budget vs actual (correlated subquery) with % used
SELECT u.name, c.category_name, b.monthly_limit,
       COALESCE((SELECT SUM(t.amount) FROM transactions t JOIN accounts a ON a.account_id=t.account_id
                  WHERE a.user_id=b.user_id AND t.category_id=b.category_id AND t.txn_type='expense'
                    AND t.txn_date >= b.month_start AND t.txn_date < DATE_ADD(b.month_start, INTERVAL 1 MONTH)),0) AS spent,
       ROUND(100*COALESCE((SELECT SUM(t.amount) FROM transactions t JOIN accounts a ON a.account_id=t.account_id
                  WHERE a.user_id=b.user_id AND t.category_id=b.category_id AND t.txn_type='expense'
                    AND t.txn_date >= b.month_start AND t.txn_date < DATE_ADD(b.month_start, INTERVAL 1 MONTH)),0)/b.monthly_limit) AS pct_used
FROM budgets b JOIN users u USING (user_id) JOIN categories c USING (category_id)
ORDER BY u.name, pct_used DESC;

-- Q3: Monthly summary & category spending (stored procedures)
CALL monthly_summary(1, 2026, 12);
CALL category_spending(1, 2026, 12);

-- Q4: Unread alerts
SELECT u.name, a.alert_type, a.message FROM alerts a JOIN users u USING (user_id)
WHERE a.is_read = FALSE ORDER BY a.created_at;

-- Q5: Subscriptions due within 7 days of 14 Dec 2026, with yearly cost
SELECT sub_name, amount, next_due_date,
       amount * CASE billing_cycle WHEN 'weekly' THEN 52 WHEN 'monthly' THEN 12
                                   WHEN 'quarterly' THEN 4 ELSE 1 END AS yearly_cost
FROM subscriptions WHERE status='active' AND next_due_date <= DATE_ADD('2026-12-14', INTERVAL 7 DAY)
ORDER BY next_due_date;

-- Q6: Price history
SELECT s.sub_name, h.old_amount, h.new_amount, h.changed_on
FROM subscription_history h JOIN subscriptions s ON s.sub_id = h.sub_id;

-- Q7: Category tree (recursive CTE, MySQL 8+)
WITH RECURSIVE tree AS (
  SELECT category_id, category_name, 0 AS depth, CAST(category_name AS CHAR(300)) AS path FROM categories WHERE parent_id IS NULL
  UNION ALL
  SELECT c.category_id, c.category_name, t.depth+1, CONCAT(t.path, ' > ', c.category_name)
  FROM categories c JOIN tree t ON c.parent_id = t.category_id)
SELECT path FROM tree ORDER BY path;
