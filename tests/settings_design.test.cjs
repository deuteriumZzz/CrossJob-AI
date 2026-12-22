const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../ui-next/settings-design.js'), 'utf8');
const context = vm.createContext({});
vm.runInContext(source + '\nglobalThis.category = settingsCategory; globalThis.hhCategory = hhLegacyCategory; globalThis.subgroup = settingsSubgroup;', context);

test('equivalent filters share a subgroup across platforms', () => {
  for (const [names, expected] of [
    [['search_positions', 'hh_native_search_positions'], 'keywords'],
    [['locations', 'location_ids', 'search_locations'], 'locations'],
    [['schedule', 'hh_native_schedule'], 'schedule'],
    [['job_types', 'employment_type', 'hh_native_employment_values', 'filter_employment_types'], 'employment'],
    [['salary', 'salary_min', 'min_salary'], 'salaryMin'],
    [['salary_max'], 'salaryMax'],
    [['skill_ids'], 'skills'],
    [['specialization_ids', 'specializations', 'search_tags'], 'specializations'],
    [['company_ids', 'employer_ids'], 'companies'],
    [['careful'], 'requestMode'],
    [['hh_city_any'], 'locations'],
    [['hh_title_only'], 'searchScope'],
    [['hh_skip_tests'], 'exclusions']
  ]) for (const name of names) assert.equal(context.subgroup(name), expected, name);
});

test('legacy HH controls retain their categories', () => {
  for (const [fold, key, expected] of [
    ['city', '', 'location'], ['reloc', '', 'location'], ['fmt', '', 'location'],
    ['emp', '', 'conditions'], ['', 'min_salary', 'salary'],
    ['', 'show_no_salary', 'salary'], ['stop', '', 'control'],
    ['', 'smart', 'control'], ['rating', '', 'expertise'],
    ['excl', '', 'control'], ['', 'accr', 'expertise']
  ]) assert.equal(context.hhCategory(fold, key), expected);
});

test('settings controls are assigned to their own categories', () => {
  const examples = {
    search_positions: 'search',
    hh_native_search_fields: 'search',
    filter_remote: 'conditions',
    hh_native_work_schedule_by_days: 'conditions',
    employment_type: 'conditions',
    experience_codes: 'experience',
    salary_min: 'salary',
    hh_native_currency: 'salary',
    specialization_ids: 'expertise',
    filter_posted_within_days: 'publication',
    careful: 'control',
  };
  for (const [name, expected] of Object.entries(examples)) {
    assert.equal(context.category(name), expected, name);
  }
});
