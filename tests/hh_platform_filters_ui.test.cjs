const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../ui-next/live.js'), 'utf8');
function section(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, 'Expected UI source section');
  return source.slice(first, last);
}
const nativeCode = section('const HH_NATIVE_FILTERS =', 'function hhPlatformFilterFields()');
const loadCode = section('async function schLoad()', 'async function schSync()');

test('HH filters preserve coordinates, lists and premium on save', () => {
  const context = { ST: { emp: 'full', title_only: true } };
  vm.createContext(context);
  vm.runInContext(nativeCode + '\nglobalThis.filters = HH_NATIVE_FILTERS; globalThis.save = saveHHNativeFilters; globalThis.read = hhNativeValues;', context);
  assert.equal(context.read().employment_values[0], 'full');
  assert.equal(context.read().search_fields[0], 'name');
  const values = {
    hh_native_top_lat: { value: '0' },
    hh_native_bottom_lat: { value: '' },
    hh_native_left_lng: { value: '-12.5' },
    hh_native_premium: { checked: false },
    hh_native_no_magic: { checked: true },
    hh_native_employer_ids: { value: '123, 456, ' },
  };
  const form = {
    elements: { namedItem: name => values[name] || { value: '', checked: false } },
    querySelectorAll: selector => selector.includes('employment_values') ? [{ value: 'full' }, { value: 'part' }] : [],
  };
  context.save(form);
  assert.equal(context.ST.top_lat, 0);
  assert.equal(context.ST.bottom_lat, null);
  assert.equal(context.ST.left_lng, -12.5);
  assert.equal(context.ST.premium, null);
  assert.equal(context.ST.no_magic, true);
  assert.equal(JSON.stringify(context.ST.employer_ids), '["123","456"]');
  assert.equal(JSON.stringify(context.ST.employment_values), '["full","part"]');
  values.hh_native_premium.checked = true;
  context.save(form);
  assert.equal(context.ST.premium, true);
});

test('HH server settings restore only keys absent from local storage', async () => {
  const context = {
    ST: { city: ['local'] },
    LETTER_KEYS: [],
    localStorage: { getItem: () => JSON.stringify({ city: ['local'] }) },
    hhApi: async () => ({ params: { city: ['server'], salary: 120000, only_with_salary: true, careful: true, period: 7, top_lat: 0, premium: true } }),
    schPayload: () => ({}),
  };
  vm.createContext(context);
  vm.runInContext(nativeCode + loadCode + '\nglobalThis.load = schLoad;', context);
  await context.load();
  assert.equal(context.ST.city[0], 'local');
  assert.equal(context.ST.min_salary, '120000');
  assert.equal(context.ST.show_no_salary, false);
  assert.equal(context.ST.tempo, 'careful');
  assert.equal(context.ST.period, '7');
  assert.equal(context.ST.top_lat, 0);
  assert.equal(context.ST.premium, true);
});
