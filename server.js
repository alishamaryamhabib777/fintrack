require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { q } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
const SECRET = process.env.JWT_SECRET || 'dev-secret';

// MySQL constraint / trigger errors become 400 responses
const CLIENT_ERRORS = ['ER_DUP_ENTRY', 'ER_CHECK_CONSTRAINT_VIOLATED', 'ER_NO_REFERENCED_ROW_2', 'ER_BAD_NULL_ERROR',
  'ER_SIGNAL_EXCEPTION', 'ER_TRUNCATED_WRONG_VALUE', 'ER_WARN_DATA_OUT_OF_RANGE', 'ER_DATA_TOO_LONG', 'WARN_DATA_TRUNCATED', 'ER_ROW_IS_REFERENCED_2'];
const wrap = fn => (req, res) => fn(req, res).catch(e => {
  if (CLIENT_ERRORS.includes(e.code)) {
    const msg = e.code === 'ER_DUP_ENTRY' ? 'That record already exists' : (e.sqlMessage || e.message);
    return res.status(400).json({ error: msg });
  }
  console.error(e); res.status(500).json({ error: 'Server error' });
});
const auth = (req, res, next) => {
  try { req.uid = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET).uid; next(); }
  catch { res.status(401).json({ error: 'Login required' }); }
};
const owns = async (table, col, id, uid) =>
  (await q(`SELECT 1 FROM ${table} WHERE ${col}=? AND user_id=?`, [id, uid])).length > 0;
const one = async (sql, p) => (await q(sql, p))[0];

// ---------- UC1 Register / Login ----------
app.post('/api/auth/register', wrap(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 6) return res.status(400).json({ error: 'name, email and password (min 6) required' });
  const r = await q('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)', [name, email, await bcrypt.hash(password, 10)]);
  const user = await one('SELECT user_id,name,email FROM users WHERE user_id=?', [r.insertId]);
  res.status(201).json({ user, token: jwt.sign({ uid: user.user_id }, SECRET, { expiresIn: '7d' }) });
}));
app.post('/api/auth/login', wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE email=?', [req.body.email]);
  if (!u || !u.password_hash || !(await bcrypt.compare(req.body.password || '', u.password_hash)))
    return res.status(401).json({ error: 'Invalid email or password' });
  res.json({ user: { user_id: u.user_id, name: u.name, email: u.email }, token: jwt.sign({ uid: u.user_id }, SECRET, { expiresIn: '7d' }) });
}));
app.get('/api/me', auth, wrap(async (req, res) =>
  res.json(await one('SELECT user_id,name,email,created_at FROM users WHERE user_id=?', [req.uid]))));

// ---------- UC2 Accounts ----------
app.get('/api/accounts', auth, wrap(async (req, res) =>
  res.json(await q('SELECT * FROM accounts WHERE user_id=? ORDER BY account_id', [req.uid]))));
app.post('/api/accounts', auth, wrap(async (req, res) => {
  const { acct_name, acct_type, balance = 0 } = req.body;
  const r = await q('INSERT INTO accounts(user_id,acct_name,acct_type,balance) VALUES(?,?,?,?)', [req.uid, acct_name, acct_type, balance]);
  res.status(201).json(await one('SELECT * FROM accounts WHERE account_id=?', [r.insertId]));
}));

// ---------- Categories ----------
app.get('/api/categories', auth, wrap(async (req, res) =>
  res.json(await q('SELECT * FROM categories ORDER BY category_type, category_name'))));
app.post('/api/categories', auth, wrap(async (req, res) => {
  const { category_name, category_type, parent_id = null } = req.body;
  const r = await q('INSERT INTO categories(category_name,category_type,parent_id) VALUES(?,?,?)', [category_name, category_type, parent_id]);
  res.status(201).json(await one('SELECT * FROM categories WHERE category_id=?', [r.insertId]));
}));

// ---------- UC3 Transactions ----------
app.get('/api/transactions', auth, wrap(async (req, res) => {
  const { from = '0001-01-01', to = '9999-12-31', category_id, account_id } = req.query;
  let sql = `SELECT t.*, c.category_name, a.acct_name FROM transactions t
      JOIN accounts a ON a.account_id=t.account_id LEFT JOIN categories c ON c.category_id=t.category_id
      WHERE a.user_id=? AND t.txn_date BETWEEN ? AND ?`;
  const p = [req.uid, from, to];
  if (category_id) { sql += ' AND t.category_id=?'; p.push(category_id); }
  if (account_id) { sql += ' AND t.account_id=?'; p.push(account_id); }
  res.json(await q(sql + ' ORDER BY t.txn_date DESC, t.txn_id DESC', p));
}));
app.post('/api/transactions', auth, wrap(async (req, res) => {
  const { account_id, to_acct_id = null, category_id = null, txn_type, amount, txn_date = new Date().toISOString().slice(0, 10), note = null } = req.body;
  if (!(await owns('accounts', 'account_id', account_id, req.uid)) ||
      (to_acct_id && !(await owns('accounts', 'account_id', to_acct_id, req.uid))))
    return res.status(403).json({ error: 'Account does not belong to you' });
  const r = await q('INSERT INTO transactions(account_id,to_acct_id,category_id,txn_type,amount,txn_date,note) VALUES(?,?,?,?,?,?,?)',
    [account_id, to_acct_id, category_id, txn_type, amount, txn_date, note]);
  res.status(201).json(await one('SELECT * FROM transactions WHERE txn_id=?', [r.insertId]));
}));
app.delete('/api/transactions/:id', auth, wrap(async (req, res) => {
  const r = await q(`DELETE t FROM transactions t JOIN accounts a ON a.account_id=t.account_id WHERE t.txn_id=? AND a.user_id=?`, [req.params.id, req.uid]);
  r.affectedRows ? res.json({ deleted: true }) : res.status(404).json({ error: 'Not found' });
}));

// ---------- UC4 Budgets (with usage) ----------
app.get('/api/budgets', auth, wrap(async (req, res) => {
  const month = (req.query.month || new Date().toISOString().slice(0, 7)) + '-01';
  const rows = await q(`SELECT b.*, c.category_name,
      COALESCE((SELECT SUM(t.amount) FROM transactions t JOIN accounts a ON a.account_id=t.account_id
         WHERE a.user_id=b.user_id AND t.category_id=b.category_id AND t.txn_type='expense'
           AND t.txn_date >= b.month_start AND t.txn_date < DATE_ADD(b.month_start, INTERVAL 1 MONTH)),0) AS spent
      FROM budgets b JOIN categories c ON c.category_id=b.category_id
      WHERE b.user_id=? AND b.month_start=? ORDER BY c.category_name`, [req.uid, month]);
  res.json(rows.map(b => ({ ...b, pct_used: Math.round(100 * b.spent / b.monthly_limit) })));
}));
app.post('/api/budgets', auth, wrap(async (req, res) => {
  const { category_id, monthly_limit, month } = req.body;  // month = 'YYYY-MM'
  await q(`INSERT INTO budgets(user_id,category_id,monthly_limit,month_start) VALUES(?,?,?,?)
      ON DUPLICATE KEY UPDATE monthly_limit=VALUES(monthly_limit)`, [req.uid, category_id, monthly_limit, month + '-01']);
  res.status(201).json(await one('SELECT * FROM budgets WHERE user_id=? AND category_id=? AND month_start=?', [req.uid, category_id, month + '-01']));
}));

// ---------- UC5 / UC6 Subscriptions ----------
app.get('/api/subscriptions', auth, wrap(async (req, res) =>
  res.json(await q('SELECT * FROM subscriptions WHERE user_id=? ORDER BY next_due_date', [req.uid]))));
app.post('/api/subscriptions', auth, wrap(async (req, res) => {
  const { acct_id, category_id = null, sub_name, amount, billing_cycle = 'monthly', next_due_date } = req.body;
  if (!(await owns('accounts', 'account_id', acct_id, req.uid))) return res.status(403).json({ error: 'Account does not belong to you' });
  const r = await q('INSERT INTO subscriptions(user_id,acct_id,category_id,sub_name,amount,billing_cycle,next_due_date) VALUES(?,?,?,?,?,?,?)',
    [req.uid, acct_id, category_id, sub_name, amount, billing_cycle, next_due_date]);
  res.status(201).json(await one('SELECT * FROM subscriptions WHERE sub_id=?', [r.insertId]));
}));
app.patch('/api/subscriptions/:id', auth, wrap(async (req, res) => {   // price change fires the history trigger
  const { amount = null, status = null, next_due_date = null } = req.body;
  const r = await q(`UPDATE subscriptions SET amount=COALESCE(?,amount), status=COALESCE(?,status),
      next_due_date=COALESCE(?,next_due_date) WHERE sub_id=? AND user_id=?`, [amount, status, next_due_date, req.params.id, req.uid]);
  if (!r.affectedRows && !(await owns('subscriptions', 'sub_id', req.params.id, req.uid))) return res.status(404).json({ error: 'Not found' });
  res.json(await one('SELECT * FROM subscriptions WHERE sub_id=?', [req.params.id]));
}));
app.get('/api/subscriptions/:id/history', auth, wrap(async (req, res) =>
  res.json(await q(`SELECT h.* FROM subscription_history h JOIN subscriptions s ON s.sub_id=h.sub_id
      WHERE s.sub_id=? AND s.user_id=? ORDER BY h.changed_on, h.history_id`, [req.params.id, req.uid]))));
app.post('/api/subscriptions/:id/pay', auth, wrap(async (req, res) => {
  if (!(await owns('subscriptions', 'sub_id', req.params.id, req.uid))) return res.status(404).json({ error: 'Not found' });
  await q('CALL pay_subscription(?, NULL)', [req.params.id]);
  res.json(await one('SELECT * FROM subscriptions WHERE sub_id=?', [req.params.id]));
}));

// ---------- UC6 / UC7 Alerts ----------
app.get('/api/alerts', auth, wrap(async (req, res) =>
  res.json(await q(`SELECT * FROM alerts WHERE user_id=? ${req.query.unread === 'true' ? 'AND is_read=FALSE' : ''} ORDER BY created_at DESC, alert_id DESC`, [req.uid]))));
app.patch('/api/alerts/:id/read', auth, wrap(async (req, res) => {
  if (!(await owns('alerts', 'alert_id', req.params.id, req.uid))) return res.status(404).json({ error: 'Not found' });
  await q('UPDATE alerts SET is_read=TRUE WHERE alert_id=? AND user_id=?', [req.params.id, req.uid]);
  res.json(await one('SELECT * FROM alerts WHERE alert_id=?', [req.params.id]));
}));
const renewals = async days => (await q('CALL generate_renewal_alerts(?)', [days]))[0][0].created;
app.post('/api/alerts/check-renewals', auth, wrap(async (req, res) =>
  res.json({ created: await renewals(req.body.days_ahead || 3) })));
if (require.main === module) setInterval(() => renewals(3).catch(console.error), 24 * 3600 * 1000);

// ---------- UC8 Reports ----------
const ym = req => { const d = new Date(); return [+(req.query.year || d.getFullYear()), +(req.query.month || d.getMonth() + 1)]; };
const summary = async (uid, y, m) => (await q('CALL monthly_summary(?,?,?)', [uid, y, m]))[0][0];
app.get('/api/reports/summary', auth, wrap(async (req, res) => { const [y, m] = ym(req); res.json(await summary(req.uid, y, m)); }));
app.get('/api/reports/categories', auth, wrap(async (req, res) => {
  const [y, m] = ym(req);
  res.json((await q('CALL category_spending(?,?,?)', [req.uid, y, m]))[0]);
}));
app.get('/api/reports/trend', auth, wrap(async (req, res) =>
  res.json(await q(`SELECT DATE_FORMAT(t.txn_date,'%Y-%m') AS month,
      COALESCE(SUM(CASE WHEN t.txn_type='income' THEN t.amount END),0) AS income,
      COALESCE(SUM(CASE WHEN t.txn_type='expense' THEN t.amount END),0) AS expense
      FROM transactions t JOIN accounts a ON a.account_id=t.account_id WHERE a.user_id=? GROUP BY month ORDER BY month`, [req.uid]))));
app.get('/api/dashboard', auth, wrap(async (req, res) => {
  const [y, m] = ym(req);
  const [acc, unread, month] = await Promise.all([
    one('SELECT COALESCE(SUM(balance),0) AS total FROM accounts WHERE user_id=?', [req.uid]),
    one('SELECT COUNT(*) AS n FROM alerts WHERE user_id=? AND is_read=FALSE', [req.uid]),
    summary(req.uid, y, m)]);
  res.json({ total_balance: acc.total, unread_alerts: +unread.n, month });
}));

const port = process.env.PORT || 3000;
if (require.main === module) app.listen(port, () => console.log(`FinTrack on http://localhost:${port}`));
module.exports = app;
