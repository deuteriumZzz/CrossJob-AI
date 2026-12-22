const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../ui-next/polish.js'), 'utf8');
const start = source.indexOf('function platShow(anim)');
const end = source.indexOf("addEventListener('resize', () => platShow(false));", start);
assert.ok(start >= 0 && end > start);

test('switching shows only the selected platform and mounts its settings once', () => {
  const sections = ['hh', 'habr', 'linkedin'].map(plat => ({ dataset: { plat }, hidden: false }));
  const buttons = sections.map(({ dataset }) => ({
    dataset: { platTab: dataset.plat },
    setAttribute(key, value) { this[key] = value; },
  }));
  const auth = { dataset: {} };
  const host = { dataset: { platformSettings: 'habr_career' } };
  const wrap = { dataset: {}, style: { setProperty() {} } };
  const lens = { style: {} };
  const mounts = [];
  const context = {
    setPlat: 'habr', REDUCE: true,
    $: selector => {
      if (selector === '#set .wrap') return wrap;
      if (selector === '.platform-context') return null;
      if (selector === '.plens') return lens;
      if (selector.startsWith('[data-plat-tab=')) return { offsetWidth: 80, offsetLeft: 90 };
      if (selector.includes('[data-platform-auth]')) return auth;
      if (selector.includes('[data-platform-settings]')) return host;
      if (selector === '#set') return { scrollTo() {} };
      return {};
    },
    $$: selector => selector.startsWith('.plats') ? buttons : sections,
    window: { renderPlatformAuth: element => mounts.push(element) },
    ACT: { 'platform-filters': async (element, site) => { mounts.push(site); } },
    settingsNav() {},
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end) + '\nglobalThis.showPlatform = platShow;', context);
  context.showPlatform(false);
  assert.deepEqual(sections.map(s => s.hidden), [true, false, true]);
  assert.deepEqual(buttons.map(b => b['aria-selected']), [false, true, false]);
  assert.equal(mounts[0], auth);
  assert.equal(mounts[1], 'habr_career');
  context.showPlatform(false);
  assert.equal(mounts.length, 2);
});
