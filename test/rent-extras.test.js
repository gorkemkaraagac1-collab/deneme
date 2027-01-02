'use strict';
// Withholding / VAT (GVK 94) and refundable deposit (IFRS 9.B5.1.1, 16.24(b)).
// The stored rent stays gross and without VAT; the deposit difference is kept
// inside the prepayments of the contract but never shown in that field.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('js/lq-rent-extras.js'), prepaid = read('js/lq-prepaid-rents.js'), html = read('tfrs16.html'), ui = read('js/tfrs16-ui.js');
const contract = { startDate: '2026-02-01', endDate: '2028-01-31', paymentTiming: 'advance', monthlyPayment: 37500 };
function page(saved = contract) {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://leaseqant.com/tfrs16.html', runScripts: 'outside-only' });
  const w = dom.window, d = w.document;
  d.body.append(d.importNode(new w.DOMParser().parseFromString(html, 'text/html').getElementById('contractForm'), true));
  const el = id => d.getElementById(id);
  w.eval(src); w.eval(prepaid);
  const fill = c => {
    for (const k of ['startDate', 'endDate', 'paymentTiming', 'monthlyPayment']) el(k).value = c[k];
    el('prepayments').value = c.prepayments || 0;
    w.LeaseQantRentExtras.fill(c); w.LeaseQantPrepaidRents.sync();
  };
  fill(saved);
  const type = (id, v) => { el(id).value = v; el(id).dispatchEvent(new w.Event('input', { bubbles: true })); };
  return { el, type, fill, read: () => JSON.parse(JSON.stringify(w.LeaseQantRentExtras.read())) };
}
const deposit = { amount: 100000, refundDate: '2028-01-31', marketRate: 25, rouAddition: 36000 };

test('blank answers leave the contract as it is', () => {
  assert.deepEqual(page().read(), { rentTax: null, refundableDeposit: null, rouAddition: 0, errors: [] });
  assert.equal(page().el('monthlyPayment').readOnly, false);
});
test('a net rent is grossed up, and the prepaid rents follow the gross rent', () => {
  const p = page();
  p.type('prepaidFirstCount', '2');
  p.type('rentBasis', 'NET');
  assert.equal(p.el('withholdingRate').value, '20');
  assert.equal(p.el('monthlyPayment').readOnly, true);
  p.type('rentNetPayment', '40000');
  assert.equal(p.el('monthlyPayment').value, '50000');
  assert.equal(p.el('prepayments').value, '50000');
  assert.match(p.el('rentTaxStatus').textContent, /50\.000,00.*10\.000,00/s);
  assert.deepEqual(p.read().rentTax, { basis: 'NET', withholdingRate: 20, vatRate: 0, vatDeductible: true });
});
test('VAT is shown but never enters the rent', () => {
  const p = page();
  p.type('vatRate', '20'); p.type('vatDeductible', 'no');
  assert.equal(p.el('monthlyPayment').value, '37500');
  assert.deepEqual(p.read().rentTax, { basis: 'GROSS', withholdingRate: 0, vatRate: 20, vatDeductible: false });
  assert.match(p.el('rentTaxStatus').textContent, /7\.500,00/);
});
test('a saved net rent reopens with the net amount', () => {
  const p = page({ ...contract, monthlyPayment: 12048.19, rentTax: { basis: 'NET', withholdingRate: 17, vatRate: 0, vatDeductible: true } });
  assert.equal(p.el('rentNetPayment').value, '10000');
  assert.equal(p.el('monthlyPayment').value, '12048.19');
});
test('deposit: 64.000 receivable, 36.000 right of use; the prepayment field stays the rents', () => {
  const p = page({ ...contract, prepayments: 37500 });
  p.type('depositAmount', '100000'); p.type('depositRefundDate', '2028-01-31'); p.type('depositMarketRate', '25');
  assert.deepEqual(p.read(), { rentTax: null, refundableDeposit: deposit, rouAddition: 36000, errors: [] });
  assert.match(p.el('depositStatus').textContent, /64\.000,00.*36\.000,00/s);
  assert.equal(p.el('prepayments').value, '37500');
});
test('a saved deposit reopens without the difference in the prepayments, and the next contract is blank', () => {
  const p = page({ ...contract, prepayments: 73500, refundableDeposit: deposit });
  assert.equal(p.el('prepayments').value, '37500');
  assert.equal(p.read().rouAddition, 36000);
  p.fill(contract);
  assert.deepEqual(p.read(), { rentTax: null, refundableDeposit: null, rouAddition: 0, errors: [] });
});
test('incomplete or unsupported input is explained', () => {
  const p = page();
  p.type('depositAmount', '100000');
  assert.match(p.read().errors[0], /iade tarihi/);
  p.type('depositRefundDate', '2028-01-31'); p.type('depositMarketRate', '25');
  p.el('shortTermLease').checked = true;
  assert.match(p.read().errors[0], /muaf/i);
  const q = page(); q.type('rentBasis', 'NET'); q.type('withholdingRate', '100');
  assert.match(q.read().errors[0], /stopaj/i);
  const r = page(); r.el('paymentFrequency').value = 'irregular'; r.type('rentBasis', 'NET');
  assert.match(r.read().errors[0], /düzensiz/i);
});
test('the page wires the helper before the prepaid-rent helper and the save keeps both facts', () => {
  assert.ok(html.indexOf('js/lq-rent-extras.js?v=') > 0 && html.indexOf('js/lq-rent-extras.js?v=') < html.indexOf('js/lq-prepaid-rents.js?v='));
  assert.ok(ui.indexOf('LeaseQantRentExtras?.fill(contract)') < ui.indexOf('LeaseQantPrepaidRents?.sync()'));
  for (const field of ['rentTax', 'refundableDeposit']) {
    assert.match(ui, new RegExp(`${field}: details\\.${field} \\|\\| null`));
    assert.match(ui, new RegExp(`${field}: contract\\.${field} \\|\\| null`));
  }
  assert.match(ui, /base\.prepayments = data\.prepayments \+ \(Number\(base\.refundableDeposit\?\.rouAddition\) \|\| 0\)/);
  const wizard = read('js/lq-contract-wizard.js');
  assert.match(wizard, /rentBasis: "payments"/); assert.match(wizard, /depositAmount: "payments"/);
  for (const m of ['DEPOSIT_PAYMENT', 'DEPOSIT_INTEREST', 'DEPOSIT_REFUND', 'DEPOSIT_RECLASSIFICATION', 'TMS29_MONETARY_POSITION']) assert.match(read('js/tfrs16-disclosure-ui.js'), new RegExp(`${m}: "`));
});
