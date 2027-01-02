'use strict';
// Depreciation split by function (TMS 1.103, TMS 2.12): optional, percent, total 100.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ui = read('js/tfrs16-ui.js');
const source = ui.match(/function parseDepreciationAllocation\(read\) \{[\s\S]*?\n {2}\}\n/)?.[0];
const parse = values => new Function(`${source}; return parseDepreciationAllocation;`)()(id => values[id] ?? '');
const ids = (p, s, a) => ({ depreciationAllocationProduction: p, depreciationAllocationSelling: s, depreciationAllocationAdministrative: a });

test('blank means no split; 100% in total is accepted', () => {
  assert.deepEqual(parse({}), { value: null, error: null });
  assert.deepEqual(parse(ids('0', '', '')), { value: null, error: null });
  assert.deepEqual(parse(ids('50', '30', '20')), { value: { production: 50, selling: 30, administrative: 20 }, error: null });
  assert.deepEqual(parse(ids('33.33', '33.33', '33.34')).error, null);
  assert.deepEqual(parse(ids('', '', '100')).value, { administrative: 100 });
});
test('a total other than 100% is refused with the total shown', () => {
  assert.match(parse(ids('50', '30', '')).error, /%80/);
  assert.match(parse(ids('120', '-20', '')).error, /0.*100/);
  assert.match(parse(ids('33.333', '66.667', '')).error, /ondalık/);
});
test('the split is read, saved, restored and part of the calculation cache key', () => {
  assert.match(ui, /depreciationAllocation: details\.depreciationAllocation \|\| null/);
  assert.match(ui, /depreciationAllocation: contract\.depreciationAllocation \|\| null/);
  assert.match(ui, /parseDepreciationAllocation\(getInput\)/);
  for (const key of ['Production', 'Selling', 'Administrative']) {
    assert.match(read('tfrs16.html'), new RegExp(`id="depreciationAllocation${key}"`));
    assert.match(ui, new RegExp(`setInput\\("depreciationAllocation${key}"`));
  }
  assert.match(read('js/tfrs16-reporting-date-cache.js'), /depreciationAllocation: contract\.depreciationAllocation/);
  assert.match(read('js/lq-contract-wizard.js'), /depreciationAllocationProduction: "measure"/);
});
