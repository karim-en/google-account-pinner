import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRules } from '../src/lib/rules.js';
import { withAccount } from '../src/lib/url.js';
import { navigate } from './dnr-sim.js';

const PERSONAL = 'me@gmail.com';
const WORK = 'me@company.com';
const ACCOUNTS = [
  { email: PERSONAL, index: 0, source: 'google' },
  { email: WORK, index: 1, source: 'google' },
];

const settings = (overrides) => ({
  enabled: true,
  defaultAccount: null,
  pins: [],
  labels: {},
  excludedDomains: ['accounts.google.com'],
  ...overrides,
});

test('disabled or empty settings produce no rules', () => {
  assert.deepEqual(buildRules(settings({ enabled: false, defaultAccount: WORK }), ACCOUNTS), []);
  assert.deepEqual(buildRules(settings(), ACCOUNTS), []);
  // Account #0 is Google's own default, nothing to do.
  assert.deepEqual(buildRules(settings({ defaultAccount: PERSONAL }), ACCOUNTS), []);
});

test('rule ids are unique and regexes compile', () => {
  const rules = buildRules(
    settings({
      defaultAccount: WORK,
      pins: [
        { domain: 'gemini.google.com', account: PERSONAL },
        { domain: 'google.com', account: WORK },
      ],
    }),
    ACCOUNTS,
  );
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
  for (const rule of rules) if (rule.condition.regexFilter) new RegExp(rule.condition.regexFilter);
});

test('active account is added to Google pages that do not name an account', () => {
  const rules = buildRules(settings({ defaultAccount: WORK }), ACCOUNTS);
  assert.equal(navigate(rules, 'https://console.cloud.google.com/home'), 'https://console.cloud.google.com/home?authuser=1');
  assert.equal(navigate(rules, 'https://gemini.google.com/app'), 'https://gemini.google.com/u/1/app');
  assert.equal(navigate(rules, 'https://mail.google.com/mail/'), 'https://mail.google.com/mail/u/1/');
});

test('active account leaves explicit selections, sign-in and other sites alone', () => {
  const rules = buildRules(settings({ defaultAccount: WORK }), ACCOUNTS);
  for (const url of [
    'https://mail.google.com/mail/u/0/#inbox',
    'https://console.cloud.google.com/?authuser=0',
    'https://docs.google.com/document/d/abc/edit?authuser=me@gmail.com',
    'https://accounts.google.com/ServiceLogin?continue=x',
    'https://example.com/',
  ]) {
    assert.equal(navigate(rules, url), url);
  }
  assert.equal(
    navigate(rules, 'https://console.cloud.google.com/', { initiator: 'accounts.google.com' }),
    'https://console.cloud.google.com/',
  );
});

test('pinned site is forced to its account', () => {
  const rules = buildRules(
    settings({ defaultAccount: WORK, pins: [{ domain: 'gemini.google.com', account: PERSONAL }] }),
    ACCOUNTS,
  );
  assert.equal(navigate(rules, 'https://gemini.google.com/app'), 'https://gemini.google.com/u/0/app');
  assert.equal(navigate(rules, 'https://gemini.google.com/u/1/app'), 'https://gemini.google.com/u/0/app');
  assert.equal(navigate(rules, 'https://gemini.google.com/u/0/app/abc'), 'https://gemini.google.com/u/0/app/abc');
  assert.equal(navigate(rules, 'https://gemini.google.com/app?authuser=1'), 'https://gemini.google.com/u/0/app');
  // The rest of Google still follows the active account.
  assert.equal(navigate(rules, 'https://console.cloud.google.com/'), 'https://console.cloud.google.com/?authuser=1');
});

test('pin to a non-default account works when the active account is #0', () => {
  const rules = buildRules(
    settings({ defaultAccount: PERSONAL, pins: [{ domain: 'console.cloud.google.com', account: WORK }] }),
    ACCOUNTS,
  );
  assert.equal(navigate(rules, 'https://console.cloud.google.com/'), 'https://console.cloud.google.com/?authuser=1');
  assert.equal(
    navigate(rules, 'https://console.cloud.google.com/iam?project=p&authuser=0'),
    'https://console.cloud.google.com/iam?project=p&authuser=1',
  );
  assert.equal(
    navigate(rules, `https://console.cloud.google.com/?authuser=${encodeURIComponent(WORK)}`),
    `https://console.cloud.google.com/?authuser=${encodeURIComponent(WORK)}`,
  );
  assert.equal(navigate(rules, 'https://gemini.google.com/app'), 'https://gemini.google.com/app');
  // /u/10/ is a different account than /u/1/.
  assert.equal(navigate(rules, 'https://console.cloud.google.com/u/10/x'), 'https://console.cloud.google.com/u/1/x');
});

test('the most specific pin wins', () => {
  const rules = buildRules(
    settings({
      pins: [
        { domain: 'google.com', account: WORK },
        { domain: 'gemini.google.com', account: PERSONAL },
      ],
    }),
    ACCOUNTS,
  );
  assert.equal(navigate(rules, 'https://gemini.google.com/u/1/app'), 'https://gemini.google.com/u/0/app');
  assert.equal(navigate(rules, 'https://mail.google.com/mail/u/0/'), 'https://mail.google.com/mail/u/1/');
  assert.equal(navigate(rules, 'https://accounts.google.com/x'), 'https://accounts.google.com/x');
});

test('pins whose account is not signed in are skipped', () => {
  const rules = buildRules(
    settings({ defaultAccount: WORK, pins: [{ domain: 'gemini.google.com', account: 'gone@example.com' }] }),
    ACCOUNTS,
  );
  assert.equal(navigate(rules, 'https://gemini.google.com/app'), 'https://gemini.google.com/u/1/app');
});

test('pins follow the account when its index changes', () => {
  const reordered = [
    { email: WORK, index: 0, source: 'google' },
    { email: PERSONAL, index: 1, source: 'google' },
  ];
  const rules = buildRules(settings({ pins: [{ domain: 'gemini.google.com', account: PERSONAL }] }), reordered);
  assert.equal(navigate(rules, 'https://gemini.google.com/app'), 'https://gemini.google.com/u/1/app');
});

test('the tab fallback (withAccount) picks the same URL as the rules', () => {
  const urls = [
    'https://gemini.google.com/app',
    'https://gemini.google.com/',
    'https://gemini.google.com/u/1/app',
    'https://gemini.google.com/u/0/app',
    'https://console.cloud.google.com/home?project=p',
    'https://console.cloud.google.com/?authuser=0',
    'https://mail.google.com/mail/u/0/',
    'https://mail.google.com/mail/',
  ];
  const cases = [
    { settings: settings({ defaultAccount: WORK }), index: 1, email: WORK, force: false },
    {
      settings: settings({ pins: [{ domain: 'google.com', account: WORK }] }),
      index: 1,
      email: WORK,
      force: true,
    },
  ];
  for (const { settings: s, ...target } of cases) {
    const rules = buildRules(s, ACCOUNTS);
    for (const url of urls) {
      const viaRules = navigate(rules, url, { server: () => null });
      assert.equal(withAccount(url, target) ?? url, viaRules, `${url} force=${target.force}`);
    }
  }
});
