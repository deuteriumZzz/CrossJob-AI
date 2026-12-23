// Восстановление hh-настроек с сервера: локальные значения главнее.
// Запуск: node --test tests/hh_schedule_load.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../ui-next/live.js'), 'utf8');
function section(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, 'Expected UI source section: ' + start);
  return source.slice(first, last);
}
const nativeCode = section('const HH_NATIVE_FILTERS =', '\n];') + '\n];\n';
const loadCode = section('async function schLoad()', 'async function schSync()');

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
  assert.equal(context.ST.period, '7');
  assert.equal(context.ST.top_lat, 0);
  assert.equal(context.ST.premium, true);
});
