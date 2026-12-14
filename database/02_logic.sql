-- Part 2: Triggers and stored procedures (MySQL 8)
-- In MySQL Workbench run the whole file with the lightning-bolt button.
USE fintrack;
DELIMITER $$

-- Data rules that a CHECK cannot express (CHECK cannot be combined with ON DELETE actions) ----
CREATE TRIGGER budgets_month_check BEFORE INSERT ON budgets FOR EACH ROW
BEGIN
    IF DAY(NEW.month_start) <> 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'month_start must be the first day of a month';
    END IF;
END$$

CREATE TRIGGER alerts_ref_check BEFORE INSERT ON alerts FOR EACH ROW
BEGIN
    IF (NEW.alert_type = 'renewal' AND NEW.sub_id IS NULL)
       OR (NEW.alert_type <> 'renewal' AND NEW.budget_id IS NULL) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'alert must reference a budget (budget alerts) or a subscription (renewal)';
    END IF;
END$$

CREATE TRIGGER categories_parent_check BEFORE UPDATE ON categories FOR EACH ROW
BEGIN
    IF NEW.parent_id = NEW.category_id THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a category cannot be its own parent';
    END IF;
END$$

-- 1) Keep account balances correct after any transaction change ---------------
CREATE PROCEDURE apply_txn(IN p_type VARCHAR(10), IN p_acct INT, IN p_to INT, IN p_amt DECIMAL(14,2), IN p_sign INT)
BEGIN
    IF p_type = 'income' THEN
        UPDATE accounts SET balance = balance + p_sign * p_amt WHERE account_id = p_acct;
    ELSEIF p_type = 'expense' THEN
        UPDATE accounts SET balance = balance - p_sign * p_amt WHERE account_id = p_acct;
    ELSE   -- transfer
        UPDATE accounts SET balance = balance - p_sign * p_amt WHERE account_id = p_acct;
        UPDATE accounts SET balance = balance + p_sign * p_amt WHERE account_id = p_to;
    END IF;
END$$

CREATE TRIGGER txn_after_insert AFTER INSERT ON transactions FOR EACH ROW
BEGIN
    CALL apply_txn(NEW.txn_type, NEW.account_id, NEW.to_acct_id, NEW.amount, 1);
END$$

CREATE TRIGGER txn_after_update AFTER UPDATE ON transactions FOR EACH ROW
BEGIN
    CALL apply_txn(OLD.txn_type, OLD.account_id, OLD.to_acct_id, OLD.amount, -1);
    CALL apply_txn(NEW.txn_type, NEW.account_id, NEW.to_acct_id, NEW.amount, 1);
END$$

CREATE TRIGGER txn_after_delete AFTER DELETE ON transactions FOR EACH ROW
BEGIN
    CALL apply_txn(OLD.txn_type, OLD.account_id, OLD.to_acct_id, OLD.amount, -1);
END$$

-- 2) Budget alerts: warning at 80%, exceeded at 100% (once per budget/type) ---
CREATE TRIGGER txn_budget_alert AFTER INSERT ON transactions FOR EACH ROW
BEGIN
    DECLARE v_uid INT;  DECLARE v_bid INT;  DECLARE v_limit DECIMAL(14,2);  DECLARE v_start DATE;
    DECLARE v_spent DECIMAL(14,2);  DECLARE v_pct DECIMAL(10,2);  DECLARE v_kind VARCHAR(20) DEFAULT NULL;

    IF NEW.txn_type = 'expense' AND NEW.category_id IS NOT NULL THEN
        SELECT user_id INTO v_uid FROM accounts WHERE account_id = NEW.account_id;

        SELECT budget_id, monthly_limit, month_start INTO v_bid, v_limit, v_start
          FROM budgets
         WHERE user_id = v_uid AND category_id = NEW.category_id
           AND month_start = DATE_FORMAT(NEW.txn_date, '%Y-%m-01')
         LIMIT 1;

        IF v_bid IS NOT NULL THEN
            SELECT COALESCE(SUM(t.amount), 0) INTO v_spent
              FROM transactions t JOIN accounts a ON a.account_id = t.account_id
             WHERE a.user_id = v_uid AND t.category_id = NEW.category_id AND t.txn_type = 'expense'
               AND t.txn_date >= v_start AND t.txn_date < DATE_ADD(v_start, INTERVAL 1 MONTH);

            SET v_pct = v_spent / v_limit * 100;
            IF v_pct >= 100 THEN SET v_kind = 'budget_exceeded';
            ELSEIF v_pct >= 80 THEN SET v_kind = 'budget_warning';
            END IF;

            IF v_kind IS NOT NULL AND NOT EXISTS
               (SELECT 1 FROM alerts WHERE budget_id = v_bid AND alert_type = v_kind) THEN
                INSERT INTO alerts (user_id, budget_id, alert_type, message)
                VALUES (v_uid, v_bid, v_kind,
                        CONCAT('Spent ', v_spent, ' of ', v_limit, ' (', ROUND(v_pct), '%) in this category for ',
                               DATE_FORMAT(v_start, '%b %Y')));
            END IF;
        END IF;
    END IF;
END$$

-- 3) Log subscription price changes ------------------------------------------
CREATE TRIGGER sub_price_history AFTER UPDATE ON subscriptions FOR EACH ROW
BEGIN
    IF NEW.amount <> OLD.amount THEN
        INSERT INTO subscription_history (sub_id, old_amount, new_amount)
        VALUES (OLD.sub_id, OLD.amount, NEW.amount);
    END IF;
END$$

-- 4) Renewal alerts (call daily from the backend or a MySQL EVENT) -------------
CREATE PROCEDURE generate_renewal_alerts(IN p_days INT)
BEGIN
    INSERT INTO alerts (user_id, sub_id, alert_type, message)
    SELECT s.user_id, s.sub_id, 'renewal',
           CONCAT(s.sub_name, ' renews on ', s.next_due_date, ' (', s.amount, ')')
      FROM subscriptions s
     WHERE s.status = 'active'
       AND s.next_due_date BETWEEN CURRENT_DATE AND DATE_ADD(CURRENT_DATE, INTERVAL p_days DAY)
       AND NOT EXISTS (SELECT 1 FROM alerts a
                        WHERE a.sub_id = s.sub_id AND a.alert_type = 'renewal'
                          AND a.message LIKE CONCAT('% renews on ', s.next_due_date, '%'));
    SELECT ROW_COUNT() AS created;
END$$

-- 5) Pay a subscription: creates the expense and moves the due date ------------
CREATE PROCEDURE pay_subscription(IN p_sub_id INT, IN p_date DATE)
BEGIN
    DECLARE v_acct INT; DECLARE v_cat INT; DECLARE v_name VARCHAR(100);
    DECLARE v_amt DECIMAL(14,2); DECLARE v_cycle VARCHAR(10); DECLARE v_due DATE;

    SELECT acct_id, category_id, sub_name, amount, billing_cycle, next_due_date
      INTO v_acct, v_cat, v_name, v_amt, v_cycle, v_due
      FROM subscriptions WHERE sub_id = p_sub_id AND status = 'active';

    IF v_acct IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Subscription not found or not active';
    END IF;

    INSERT INTO transactions (account_id, category_id, subscription_id, txn_type, amount, txn_date, note)
    VALUES (v_acct, v_cat, p_sub_id, 'expense', v_amt, COALESCE(p_date, CURRENT_DATE), CONCAT(v_name, ' payment'));

    UPDATE subscriptions SET next_due_date = CASE v_cycle
            WHEN 'weekly'    THEN DATE_ADD(v_due, INTERVAL 1 WEEK)
            WHEN 'monthly'   THEN DATE_ADD(v_due, INTERVAL 1 MONTH)
            WHEN 'quarterly' THEN DATE_ADD(v_due, INTERVAL 3 MONTH)
            ELSE DATE_ADD(v_due, INTERVAL 1 YEAR) END
     WHERE sub_id = p_sub_id;
END$$

-- 6) Monthly summary report (income, expenses, savings) ------------------------
CREATE PROCEDURE monthly_summary(IN p_user INT, IN p_year INT, IN p_month INT)
BEGIN
    SELECT COALESCE(SUM(CASE WHEN t.txn_type='income'  THEN t.amount END),0) AS total_income,
           COALESCE(SUM(CASE WHEN t.txn_type='expense' THEN t.amount END),0) AS total_expense,
           COALESCE(SUM(CASE WHEN t.txn_type='income'  THEN t.amount END),0)
         - COALESCE(SUM(CASE WHEN t.txn_type='expense' THEN t.amount END),0) AS savings
      FROM transactions t JOIN accounts a ON a.account_id = t.account_id
     WHERE a.user_id = p_user AND YEAR(t.txn_date) = p_year AND MONTH(t.txn_date) = p_month;
END$$

-- 7) Category-wise spending for a month ---------------------------------------
CREATE PROCEDURE category_spending(IN p_user INT, IN p_year INT, IN p_month INT)
BEGIN
    SELECT c.category_name, SUM(t.amount) AS spent
      FROM transactions t JOIN accounts a ON a.account_id = t.account_id
      JOIN categories c ON c.category_id = t.category_id
     WHERE a.user_id = p_user AND t.txn_type = 'expense'
       AND YEAR(t.txn_date) = p_year AND MONTH(t.txn_date) = p_month
     GROUP BY c.category_name ORDER BY spent DESC;
END$$

DELIMITER ;
