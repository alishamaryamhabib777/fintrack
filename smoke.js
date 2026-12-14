process.env.DB_PASSWORD='pw'; process.env.DB_USER='root';
const app = require('./server'); const { pool } = require('./db'); const { JSDOM } = require('jsdom');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = app.listen(3113); const base = 'http://127.0.0.1:3113/';
  const errors = [];
  const dom = await JSDOM.fromURL(base, { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) { w.fetch = (u, o) => fetch(new URL(u, base), o); w.confirm = () => true; w.prompt = () => '2000'; w.addEventListener('error', e => errors.push(e.message)); } });
  const w = dom.window, d = w.document; await sleep(800);
  console.log('auth visible:', !d.querySelector('#auth').classList.contains('hidden'));
  const f = d.querySelector('#register-form'); f.querySelector('[name=name]').value = 'UI Tester'; f.querySelector('[name=email]').value = 'ui' + Date.now() + '@x.com'; f.querySelector('[name=password]').value = 'secret1';
  f.dispatchEvent(new w.Event('submit', { cancelable: true })); await sleep(1500);
  console.log('app visible:', !d.querySelector('#app').classList.contains('hidden'), '| nav:', [...d.querySelectorAll('#nav button')].map(b => b.textContent).join(','));
  const click = async p => { d.querySelector(`[data-p=${p}]`).click(); await sleep(900); };
  await click('accounts'); const af = d.querySelector('#af'); af.querySelector('[name=acct_name]').value = 'Bank'; af.querySelector('[name=balance]').value = 5000; af.dispatchEvent(new w.Event('submit', { cancelable: true })); await sleep(1000);
  console.log('accounts page:', d.querySelector('#view').textContent.includes('Bank'));
  await click('transactions'); const tf = d.querySelector('#tf'); tf.querySelector('[name=amount]').value = 250; tf.querySelector('[name=note]').value = '<b>x</b>'; tf.dispatchEvent(new w.Event('submit', { cancelable: true })); await sleep(1200);
  console.log('txn listed:', d.querySelector('#view').textContent.includes('250'), '| XSS escaped:', !d.querySelector('#view b'));
  await click('budgets'); await click('subscriptions'); await click('alerts'); await click('dashboard');
  console.log('dashboard:', d.querySelector('#view').textContent.replace(/\s+/g, ' ').slice(0, 160));
  console.log('JS errors:', errors);
  srv.close(); await pool.end(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
