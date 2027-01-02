'use strict';
// One question ("which rents were paid in advance?") fills both the
// prepayment (right-of-use cost, TFRS 16.24(b)) and the periods with no
// further payment (left out of the liability, TFRS 16.26-27).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('js/lq-prepaid-rents.js');
const lease = { startDate: '2026-02-01', endDate: '2028-01-31', paymentFrequency: 'monthly', paymentTiming: 'advance', payment: 30000, first: 0, last: 0 };
const api = () => { const w = {}; new Function('window', src)(w); return w.LeaseQantPrepaidRents; };
const row = (startDate, endDate) => ({ startDate, endDate, description: 'Peşin ödendi' });
const derive = over => { const { amount, rows, error } = api().derive({ ...lease, ...over }); return error ? { error } : { amount, rows }; };

test('rent due on commencement counts as the first rent but is not a prepayment again', () => {
  assert.deepEqual(derive({ first: 1 }), { amount: 0, rows: [] });
  assert.deepEqual(derive({ first: 2 }), { amount: 30000, rows: [row('2026-03-01', '2026-03-31')] });
  assert.deepEqual(derive({ first: 3 }), { amount: 60000, rows: [row('2026-03-01', '2026-04-30')] });
});
test('last rents paid at the start are taken from the end of the term', () => {
  assert.deepEqual(derive({ last: 1 }), { amount: 30000, rows: [row('2028-01-01', '2028-01-31')] });
  assert.deepEqual(derive({ first: 1, last: 2 }), { amount: 60000, rows: [row('2027-12-01', '2028-01-31')] });
  assert.deepEqual(derive({ last: 1, endDate: '2028-02-01' }), { amount: 30000, rows: [row('2028-01-01', '2028-01-31')] });
});
test('in arrears the first rent itself is a prepayment', () => {
  assert.deepEqual(derive({ paymentTiming: 'arrears', first: 1 }), { amount: 30000, rows: [row('2026-02-01', '2026-02-28')] });
});
test('quarterly rents cover three months each; month-end starts are kept', () => {
  assert.deepEqual(derive({ paymentFrequency: 'quarterly', last: 1 }).rows, [row('2027-11-01', '2028-01-31')]);
  assert.deepEqual(derive({ startDate: '2026-01-31', endDate: '2028-01-30', first: 2 }).rows, [row('2026-02-28', '2026-03-30')]);
});
test('unusable input is explained, not guessed', () => {
  assert.match(derive({ first: 20, last: 5 }).error, /24/);
  assert.match(derive({ paymentFrequency: 'irregular', first: 2 }).error, /takvim/i);
  assert.match(derive({ endDate: '2028-01-15', first: 2 }).error, /tam/i);
  assert.match(derive({ first: 1.5 }).error, /tam sayı/i);
});

const html = read('tfrs16.html');
async function page(values) {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://leaseqant.com/tfrs16.html', runScripts: 'outside-only' });
  const w = dom.window, d = w.document;
  const parsed = new w.DOMParser().parseFromString(html, 'text/html');
  d.body.append(d.importNode(parsed.getElementById('contractForm'), true));
  const el = id => d.getElementById(id);
  Object.entries({ startDate: lease.startDate, endDate: lease.endDate, paymentTiming: 'advance', monthlyPayment: '30000', ...values }).forEach(([k, v]) => { el(k).value = v; });
  w.eval(src); w.LeaseQantPrepaidRents.sync();
  const type = (id, v) => { el(id).value = v; el(id).dispatchEvent(new w.Event('input', { bubbles: true })); };
  return { dom, el, type };
}
test('the form fills both fields, follows the rent and clears again', async () => {
  const { dom, el, type } = await page();
  type('prepaidFirstCount', '3');
  assert.equal(el('prepayments').value, '60000');
  assert.equal(el('rentFreePeriods').value, '2026-03-01 | 2026-04-30 | Peşin ödendi');
  assert.match(el('prepaidRentStatus').textContent, /Mart 2026 – Nisan 2026/);
  type('monthlyPayment', '40000');
  assert.equal(el('prepayments').value, '80000');
  type('prepaidFirstCount', '0');
  assert.equal(el('prepayments').value, '0');
  assert.equal(el('rentFreePeriods').value, '');
  dom.window.close();
});
test('real rent-free periods, other prepayments and a typed amount are kept', async () => {
  const { dom, el, type } = await page({ prepayments: '5000', rentFreePeriods: '2026-06-01 | 2026-06-30 | Dekorasyon' });
  type('prepaidLastCount', '1');
  assert.equal(el('prepayments').value, '35000');
  assert.equal(el('rentFreePeriods').value, '2026-06-01 | 2026-06-30 | Dekorasyon\n2028-01-01 | 2028-01-31 | Peşin ödendi');
  type('prepayments', '37500');
  type('discountRate', '40');
  assert.equal(el('prepayments').value, '37500');
  dom.window.close();
});
test('a saved contract reopens with the same answer and nothing changes until it is edited', async () => {
  const saved = '2026-03-01 | 2026-03-31 | Peşin ödendi\n2028-01-01 | 2028-01-31 | Peşin ödendi';
  const { dom, el, type } = await page({ prepayments: '60000', rentFreePeriods: saved });
  assert.equal(el('prepaidFirstCount').value, '2');
  assert.equal(el('prepaidLastCount').value, '1');
  assert.equal(el('prepayments').value, '60000');
  assert.equal(el('rentFreePeriods').value, saved);
  type('prepaidLastCount', '0');
  assert.equal(el('prepayments').value, '30000');
  dom.window.close();
});
test('a prepayment without its months is flagged as a possible double count', async () => {
  const { dom, el, type } = await page();
  type('prepayments', '30000');
  assert.match(el('prepaidRentStatus').textContent, /iki kez/);
  type('prepaidFirstCount', '2');
  assert.doesNotMatch(el('prepaidRentStatus').textContent, /iki kez/);
  dom.window.close();
});
test('the page loads the helper before the form opens and refreshes it on open', () => {
  assert.match(html, /<script src="js\/lq-prepaid-rents\.js\?v=/);
  assert.match(read('js/tfrs16-ui.js'), /window\.LeaseQantPrepaidRents\?\.sync\(\)/);
  const wizard = read('js/lq-contract-wizard.js');
  assert.match(wizard, /prepaidFirstCount: "payments"/); assert.match(wizard, /prepayments: "payments"/);
});
