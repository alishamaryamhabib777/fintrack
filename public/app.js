/* FinTrack frontend – vanilla JS single-page app */
const API = '/api';
let token = localStorage.getItem('ft_token');
let user = JSON.parse(localStorage.getItem('ft_user') || 'null');
let accounts = [], categories = [], current = 'dashboard';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => 'Rs ' + Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => today().slice(0, 7);

function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.className = '', 3200);
}
async function api(method, path, body) {
  const res = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { logout(); throw new Error('Session expired'); }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
const act = fn => async e => { e.preventDefault(); try { await fn(e); } catch (err) { toast(err.message, true); } };

/* ---------- auth ---------- */
function setSession(d) { token = d.token; user = d.user; localStorage.setItem('ft_token', token); localStorage.setItem('ft_user', JSON.stringify(user)); boot(); }
function logout() { token = null; user = null; localStorage.clear(); boot(); }
document.querySelectorAll('[data-show]').forEach(a => a.onclick = e => {
  e.preventDefault(); ['login-form', 'register-form'].forEach(id => $('#' + id).classList.toggle('hidden', id !== a.dataset.show)); $('#auth-error').textContent = '';
});
async function authSubmit(path, e) {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
  try { setSession(await api('POST', path, f)); } catch (err) { $('#auth-error').textContent = err.message; }
}
$('#login-form').onsubmit = e => authSubmit('/auth/login', e);
$('#register-form').onsubmit = e => authSubmit('/auth/register', e);
$('#logout').onclick = logout;

/* ---------- shell ---------- */
const PAGES = { dashboard: 'Dashboard', transactions: 'Transactions', accounts: 'Accounts', budgets: 'Budgets', subscriptions: 'Subscriptions', alerts: 'Alerts' };
async function boot() {
  $('#auth').classList.toggle('hidden', !!token); $('#app').classList.toggle('hidden', !token);
  if (!token) return;
  $('#user-name').textContent = user.name;
  [accounts, categories] = await Promise.all([api('GET', '/accounts'), api('GET', '/categories')]);
  go(current);
}
async function go(page) {
  current = page;
  const unread = (await api('GET', '/alerts?unread=true')).length;
  $('#nav').innerHTML = Object.entries(PAGES).map(([k, v]) =>
    `<button data-p="${k}" class="${k === page ? 'on' : ''}">${v}${k === 'alerts' && unread ? `<span class="pill">${unread}</span>` : ''}</button>`).join('');
  document.querySelectorAll('#nav button').forEach(b => b.onclick = () => go(b.dataset.p));
  $('#view').innerHTML = '<p class="empty">Loading…</p>';
  try { await VIEWS[page](); } catch (e) { toast(e.message, true); }
}
const view = html => $('#view').innerHTML = html;
const acctOptions = () => accounts.map(a => `<option value="${a.account_id}">${esc(a.acct_name)} (${money(a.balance)})</option>`).join('');
const catOptions = (type) => categories.filter(c => !type || c.category_type === type)
  .map(c => `<option value="${c.category_id}">${c.parent_id ? '— ' : ''}${esc(c.category_name)}</option>`).join('');
const dayDiff = d => Math.round((new Date(d) - new Date(today())) / 864e5);

/* ---------- views ---------- */
const VIEWS = {
  async dashboard() {
    const m = localStorage.getItem('ft_month') || thisMonth(); const [y, mo] = m.split('-');
    const q = `?year=${y}&month=${+mo}`;
    const [d, cats, trend, budgets] = await Promise.all([api('GET', '/dashboard' + q), api('GET', '/reports/categories' + q), api('GET', '/reports/trend'), api('GET', '/budgets?month=' + m)]);
    const max = Math.max(1, ...cats.map(c => +c.spent));
    const colors = ['var(--o)', 'var(--t)', 'var(--u)', 'var(--r)', 'var(--n)'];
    view(`<h2 class="page">Dashboard</h2>
      <div class="row"><label>Month <input type="month" id="dm" value="${m}" style="width:auto;margin:0 0 0 8px"></label></div>
      <div class="row">
        <div class="card stat c-k"><small>Total balance (all accounts)</small><b>${money(d.total_balance)}</b></div>
        <div class="card stat c-t"><small>Income</small><b>${money(d.month.total_income)}</b></div>
        <div class="card stat c-r"><small>Expenses</small><b>${money(d.month.total_expense)}</b></div>
        <div class="card stat c-o"><small>Savings</small><b>${money(d.month.savings)}</b></div>
      </div>
      <div class="row">
        <div class="card grow"><h3>Spending by category</h3>${cats.length ? cats.map((c, i) => `<div class="bar-row"><div class="top"><span>${esc(c.category_name)}</span><b>${money(c.spent)}</b></div><div class="bar"><i style="width:${100 * c.spent / max}%;background:${colors[i % 5]}"></i></div></div>`).join('') : '<p class="empty">No expenses this month.</p>'}</div>
        <div class="card grow"><h3>Income vs expenses by month</h3>${trendChart(trend.slice(-6))}</div>
      </div>
      <div class="card"><h3>Budgets this month</h3>${budgets.length ? budgets.map(budgetBar).join('') : '<p class="empty">No budgets set for this month.</p>'}</div>`);
    $('#dm').onchange = e => { localStorage.setItem('ft_month', e.target.value); go('dashboard'); };
  },

  async transactions() {
    const f = JSON.parse(sessionStorage.getItem('ft_filter') || '{}');
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const txns = await api('GET', '/transactions' + (qs ? '?' + qs : ''));
    view(`<h2 class="page">Transactions</h2>
      <div class="card"><h3>Add transaction</h3>${accounts.length ? `<form id="tf">
        <div class="form-row"><select name="txn_type" id="tt"><option value="expense">Expense</option><option value="income">Income</option><option value="transfer">Transfer</option></select>
        <select name="account_id">${acctOptions()}</select><select name="to_acct_id" id="to" class="hidden">${acctOptions()}</select>
        <select name="category_id" id="tc">${catOptions('expense')}</select></div>
        <div class="form-row"><input name="amount" type="number" step="0.01" min="0.01" placeholder="Amount" required>
        <input name="txn_date" type="date" value="${today()}" required><input name="note" placeholder="Note (optional)"><button class="btn">Add</button></div></form>` : '<p class="empty">Add an account first.</p>'}</div>
      <div class="card" style="margin-top:16px"><h3>History</h3>
        <form id="ff" class="form-row" style="margin-bottom:8px"><input type="date" name="from" value="${f.from || ''}"><input type="date" name="to" value="${f.to || ''}">
        <select name="category_id"><option value="">All categories</option>${catOptions()}</select><button class="btn sm alt">Filter</button></form>
        ${txns.length ? `<table><tr><th>Date</th><th>Account</th><th>Category</th><th>Note</th><th class="num">Amount</th><th></th></tr>${txns.map(t => `<tr><td>${t.txn_date}</td><td>${esc(t.acct_name)}</td><td>${esc(t.category_name || (t.txn_type === 'transfer' ? 'Transfer' : '—'))}</td><td>${esc(t.note)}</td><td class="num ${t.txn_type === 'income' ? 'inc' : t.txn_type === 'expense' ? 'exp' : 'xfer'}">${t.txn_type === 'income' ? '+' : t.txn_type === 'expense' ? '−' : '⇄'} ${money(t.amount)}</td><td class="num"><button class="link" data-del="${t.txn_id}">delete</button></td></tr>`).join('')}</table>` : '<p class="empty">No transactions found.</p>'}</div>`);
    if ($('#tf')) {
      $('#tt').onchange = e => { const x = e.target.value; $('#to').classList.toggle('hidden', x !== 'transfer'); $('#tc').classList.toggle('hidden', x === 'transfer'); $('#tc').innerHTML = x === 'transfer' ? '' : catOptions(x); };
      $('#tf').onsubmit = act(async e => {
        const b = Object.fromEntries(new FormData(e.target)); if (b.txn_type !== 'transfer') delete b.to_acct_id; else delete b.category_id;
        Object.keys(b).forEach(k => b[k] === '' && delete b[k]);
        await api('POST', '/transactions', b); toast('Transaction added'); await refreshAccounts(); go('transactions');
      });
    }
    $('#ff').onsubmit = e => { e.preventDefault(); sessionStorage.setItem('ft_filter', JSON.stringify(Object.fromEntries(new FormData(e.target)))); go('transactions'); };
    document.querySelectorAll('[data-del]').forEach(b => b.onclick = act(async () => {
      if (!confirm('Delete this transaction? The account balance will be reversed.')) return;
      await api('DELETE', '/transactions/' + b.dataset.del); toast('Deleted'); await refreshAccounts(); go('transactions');
    }));
  },

  async accounts() {
    accounts = await api('GET', '/accounts');
    view(`<h2 class="page">Accounts</h2><div class="row">${accounts.map((a, i) => `<div class="card stat ${['c-o', 'c-t', 'c-u', 'c-r'][i % 4]}"><small>${esc(a.acct_type).toUpperCase()}</small><div>${esc(a.acct_name)}</div><b>${money(a.balance)}</b></div>`).join('') || '<p class="empty">No accounts yet.</p>'}</div>
      <div class="card"><h3>Add account</h3><form id="af" class="form-row"><input name="acct_name" placeholder="Account name (e.g. HBL Savings)" required>
      <select name="acct_type"><option value="bank">Bank</option><option value="cash">Cash</option><option value="wallet">Digital wallet</option></select>
      <input name="balance" type="number" step="0.01" min="0" placeholder="Opening balance" value="0"><button class="btn">Add</button></form></div>`);
    $('#af').onsubmit = act(async e => { await api('POST', '/accounts', Object.fromEntries(new FormData(e.target))); toast('Account added'); await refreshAccounts(); go('accounts'); });
  },

  async budgets() {
    const m = localStorage.getItem('ft_bmonth') || thisMonth();
    const list = await api('GET', '/budgets?month=' + m);
    view(`<h2 class="page">Monthly Budgets</h2><div class="row"><label>Month <input type="month" id="bm" value="${m}" style="width:auto;margin:0 0 0 8px"></label></div>
      <div class="card"><h3>Set / update a budget</h3><form id="bf" class="form-row"><select name="category_id">${catOptions('expense')}</select>
      <input name="monthly_limit" type="number" min="1" step="0.01" placeholder="Monthly limit" required><button class="btn">Save</button></form></div>
      <div class="card" style="margin-top:16px"><h3>Progress</h3>${list.length ? list.map(budgetBar).join('') : '<p class="empty">No budgets for this month yet.</p>'}</div>`);
    $('#bm').onchange = e => { localStorage.setItem('ft_bmonth', e.target.value); go('budgets'); };
    $('#bf').onsubmit = act(async e => { await api('POST', '/budgets', { ...Object.fromEntries(new FormData(e.target)), month: m }); toast('Budget saved'); go('budgets'); });
  },

  async subscriptions() {
    const subs = await api('GET', '/subscriptions');
    const yearly = s => s.status !== 'active' ? 0 : s.amount * ({ weekly: 52, monthly: 12, quarterly: 4, yearly: 1 }[s.billing_cycle]);
    view(`<h2 class="page">Subscriptions</h2>
      <div class="row"><div class="card stat c-u"><small>Active subscriptions</small><b>${subs.filter(s => s.status === 'active').length}</b></div>
      <div class="card stat c-k"><small>Total yearly cost</small><b>${money(subs.reduce((a, s) => a + yearly(s), 0))}</b></div></div>
      <div class="card"><h3>Add subscription</h3>${accounts.length ? `<form id="sf"><div class="form-row"><input name="sub_name" placeholder="Service (e.g. Netflix)" required>
      <input name="amount" type="number" step="0.01" min="0.01" placeholder="Amount" required>
      <select name="billing_cycle"><option>monthly</option><option>weekly</option><option>quarterly</option><option>yearly</option></select></div>
      <div class="form-row"><select name="acct_id">${acctOptions()}</select><select name="category_id">${catOptions('expense')}</select>
      <input name="next_due_date" type="date" value="${today()}" required><button class="btn">Add</button></div></form>` : '<p class="empty">Add an account first.</p>'}</div>
      <div style="margin-top:16px">${subs.map(s => { const dd = dayDiff(s.next_due_date); return `<div class="card sub" style="margin-bottom:10px"><div><b>${esc(s.sub_name)}</b> <span class="badge ${s.status === 'active' ? '' : 'gray'}">${s.status}</span><br>
        ${money(s.amount)} / ${s.billing_cycle} · next due <b>${s.next_due_date}</b> ${s.status === 'active' ? `<span class="badge ${dd < 0 ? 'bad' : dd <= 3 ? 'warn' : ''}">${dd < 0 ? Math.abs(dd) + ' days overdue' : dd === 0 ? 'due today' : 'in ' + dd + ' days'}</span>` : ''}
        <div id="h${s.sub_id}"></div></div>
        <div class="actions">${s.status === 'active' ? `<button class="btn sm" data-pay="${s.sub_id}">Mark paid</button>` : ''}<button class="btn sm alt" data-price="${s.sub_id}" data-amt="${s.amount}">Change price</button>
        <button class="btn sm alt" data-hist="${s.sub_id}">History</button><button class="btn sm warn" data-st="${s.sub_id}" data-to="${s.status === 'active' ? 'cancelled' : 'active'}">${s.status === 'active' ? 'Cancel' : 'Reactivate'}</button></div></div>`; }).join('') || '<p class="empty">No subscriptions yet.</p>'}</div>`);
    if ($('#sf')) $('#sf').onsubmit = act(async e => { const b = Object.fromEntries(new FormData(e.target)); await api('POST', '/subscriptions', b); toast('Subscription added'); go('subscriptions'); });
    document.querySelectorAll('[data-pay]').forEach(b => b.onclick = act(async () => { await api('POST', `/subscriptions/${b.dataset.pay}/pay`); toast('Payment recorded, due date moved'); await refreshAccounts(); go('subscriptions'); }));
    document.querySelectorAll('[data-price]').forEach(b => b.onclick = act(async () => {
      const v = prompt('New price:', b.dataset.amt); if (v === null || !(+v > 0)) return;
      await api('PATCH', '/subscriptions/' + b.dataset.price, { amount: +v }); toast('Price updated and logged in history'); go('subscriptions');
    }));
    document.querySelectorAll('[data-st]').forEach(b => b.onclick = act(async () => { await api('PATCH', '/subscriptions/' + b.dataset.st, { status: b.dataset.to }); go('subscriptions'); }));
    document.querySelectorAll('[data-hist]').forEach(b => b.onclick = act(async () => {
      const box = $('#h' + b.dataset.hist); if (box.innerHTML) { box.innerHTML = ''; return; }
      const h = await api('GET', `/subscriptions/${b.dataset.hist}/history`);
      box.innerHTML = h.length ? '<small>' + h.map(x => `${x.changed_on}: ${money(x.old_amount)} → ${money(x.new_amount)}`).join('<br>') + '</small>' : '<small>No price changes yet.</small>';
    }));
  },

  async alerts() {
    const list = await api('GET', '/alerts');
    view(`<h2 class="page">Alerts</h2><div class="row"><button class="btn alt" id="chk">Check upcoming renewals (next 3 days)</button></div>
      ${list.map(a => `<div class="card alert ${a.alert_type} ${a.is_read ? 'read' : ''}"><div><span class="badge ${a.alert_type === 'renewal' ? '' : a.alert_type === 'budget_exceeded' ? 'bad' : 'warn'}">${a.alert_type.replace('_', ' ')}</span>
        <div style="margin-top:6px">${esc(a.message)}</div><small>${new Date(String(a.created_at).replace(' ', 'T')).toLocaleString()}</small></div>
        ${a.is_read ? '' : `<button class="btn sm" data-read="${a.alert_id}">Mark read</button>`}</div>`).join('') || '<p class="empty">No alerts. You are all caught up.</p>'}`);
    $('#chk').onclick = act(async () => { const r = await api('POST', '/alerts/check-renewals', { days_ahead: 3 }); toast(r.created + ' new renewal alert(s)'); go('alerts'); });
    document.querySelectorAll('[data-read]').forEach(b => b.onclick = act(async () => { await api('PATCH', `/alerts/${b.dataset.read}/read`); go('alerts'); }));
  }
};

/* ---------- helpers ---------- */
async function refreshAccounts() { accounts = await api('GET', '/accounts'); }
function budgetBar(b) {
  const p = b.pct_used, col = p >= 100 ? 'var(--r)' : p >= 80 ? 'var(--o)' : 'var(--t)';
  return `<div class="bar-row"><div class="top"><span><b>${esc(b.category_name)}</b> ${p >= 100 ? '<span class="badge bad">over budget</span>' : p >= 80 ? '<span class="badge warn">near limit</span>' : ''}</span><span>${money(b.spent)} / ${money(b.monthly_limit)} (${p}%)</span></div><div class="bar"><i style="width:${Math.min(p, 100)}%;background:${col}"></i></div></div>`;
}
function trendChart(data) {
  if (!data.length) return '<p class="empty">No data yet.</p>';
  const max = Math.max(1, ...data.flatMap(d => [+d.income, +d.expense])), W = 420, H = 190, bw = Math.min(26, W / data.length / 3);
  const gx = i => 20 + (i + .5) * ((W - 30) / data.length);
  return `<svg viewBox="0 0 ${W} ${H + 28}" width="100%" role="img" aria-label="Income vs expenses by month">
    ${data.map((d, i) => { const hi = H * d.income / max, he = H * d.expense / max;
      return `<rect x="${gx(i) - bw - 1}" y="${H - hi}" width="${bw}" height="${hi}" rx="3" fill="#148A7C"/><rect x="${gx(i) + 1}" y="${H - he}" width="${bw}" height="${he}" rx="3" fill="#FF6B35"/><text x="${gx(i)}" y="${H + 16}" font-size="11" text-anchor="middle" fill="#444">${d.month.slice(2)}</text>`; }).join('')}
    <line x1="14" x2="${W}" y1="${H}" y2="${H}" stroke="#999"/></svg>
    <div class="legend"><span><i style="background:#148A7C"></i>Income</span><span><i style="background:#FF6B35"></i>Expenses</span></div>`;
}

boot().catch(e => { console.error(e); logout(); });
