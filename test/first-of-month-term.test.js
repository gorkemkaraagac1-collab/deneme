'use strict';
// A lease ending on an anniversary day (01.02.2026-01.02.2028) has the same
// 24-month term as one entered to the day before, as in the server calendar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8');
const fn = (src, name) => {
  const start = src.indexOf(`  function ${name}(`);
  return new Function(`${src.slice(start, src.indexOf('\n  }\n', start) + 4)}\nreturn ${name};`)();
};
const CASES = [['2026-02-01', '2028-01-31', 24], ['2026-02-01', '2028-02-01', 24], ['2026-02-15', '2028-02-14', 24],
  ['2026-02-15', '2028-02-15', 24], ['2026-01-01', '2026-12-31', 12], ['2026-01-01', '2027-01-01', 12],
  ['2026-01-31', '2028-01-31', 24], ['2026-02-01', '2028-02-02', 25], ['2026-01-01', '2026-01-31', 1]];

for (const [file, name] of [['lq-contract-view.js', 'monthsBetween'], ['lq-contract-wizard.js', 'months'], ['tfrs16-ui.js', 'datedTermMonths']]) {
  test(`${file}: term months match the server calendar`, () => {
    const months = fn(read(file), name);
    for (const [start, end, expected] of CASES) assert.equal(months(start, end), expected, `${start} - ${end}`);
  });
}

test('the short-term exemption check uses the contractual term, not calendar months touched', () => {
  const ui = read('tfrs16-ui.js');
  assert.match(ui, /const termMonths =\s*datedTermMonths\(\s*normalizeDate\(contract\.startDate\),\s*normalizeDate\(contract\.endDate\)\s*\)/);
  assert.doesNotMatch(ui, /\bmonthsBetween\(/);
});

test('a zero payment is shown as 0,00, never as -0,00', () => {
  const src = read('lq-contract-view.js');
  const money = new Function(`${src.match(/ {2}const isNum = .*\n/)[0]}${src.match(/ {2}const nf2 = .*\n/)[0]}${src.match(/ {2}const money = .*\n/)[0]}return money;`)();
  assert.equal(money(-Math.abs(0)), '0,00');
  assert.equal(money(-30000), '(30.000,00)');
  assert.equal(money(30000), '30.000,00');
});
