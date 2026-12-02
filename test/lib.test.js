import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeAccounts, parseListAccounts } from '../src/lib/accounts.js';
import { effectiveAccount, findPin, normalizeDomain, stripAccountFromUrl } from '../src/lib/url.js';

test('normalizeDomain accepts hosts, URLs and wildcards', () => {
  assert.equal(normalizeDomain('Gemini.Google.com'), 'gemini.google.com');
  assert.equal(normalizeDomain('https://console.cloud.google.com/home?x=1'), 'console.cloud.google.com');
  assert.equal(normalizeDomain('*.google.com'), 'google.com');
  assert.equal(normalizeDomain('  '), '');
});

test('stripAccountFromUrl removes path and query account selectors', () => {
  assert.equal(stripAccountFromUrl('https://mail.google.com/mail/u/1/#inbox'), 'https://mail.google.com/mail/#inbox');
  assert.equal(stripAccountFromUrl('https://gemini.google.com/u/2/app'), 'https://gemini.google.com/app');
  assert.equal(stripAccountFromUrl('https://gemini.google.com/u/2'), 'https://gemini.google.com/');
  assert.equal(
    stripAccountFromUrl('https://console.cloud.google.com/home?project=p&authuser=1'),
    'https://console.cloud.google.com/home?project=p',
  );
  assert.equal(stripAccountFromUrl('https://docs.google.com/uploads/x'), 'https://docs.google.com/uploads/x');
});

test('findPin and effectiveAccount prefer the most specific pin', () => {
  const settings = {
    enabled: true,
    defaultAccount: 'work@x.com',
    pins: [
      { domain: 'google.com', account: 'a@x.com' },
      { domain: 'gemini.google.com', account: 'b@x.com' },
    ],
    excludedDomains: ['accounts.google.com'],
  };
  assert.equal(findPin('gemini.google.com', settings.pins).account, 'b@x.com');
  assert.equal(findPin('notgoogle.com', settings.pins), null);
  assert.deepEqual(effectiveAccount('https://gemini.google.com/app', settings), {
    email: 'b@x.com',
    source: 'pin',
    domain: 'gemini.google.com',
  });
  assert.equal(effectiveAccount('https://mail.google.com/', settings).account, undefined);
  assert.equal(effectiveAccount('https://mail.google.com/', settings).email, 'a@x.com');

  const noPins = { ...settings, pins: [] };
  assert.equal(effectiveAccount('https://mail.google.com/', noPins).source, 'default');
  assert.equal(effectiveAccount('https://accounts.google.com/', noPins), null);
  assert.equal(effectiveAccount('https://example.com/', noPins), null);
  assert.equal(effectiveAccount('chrome://extensions', noPins), null);
  assert.equal(effectiveAccount('https://mail.google.com/', { ...noPins, enabled: false }), null);
});

test('parseListAccounts reads emails and authuser indexes', () => {
  const body = JSON.stringify([
    'gaia.l.a.r',
    [
      ['gaia.l.a', 1, 'Me Personal', 'Me@gmail.com', 'https://lh3/p.jpg', 1, 1, 0, null, 1, '111'],
      ['gaia.l.a', 1, 'Me Work', 'me@company.com', 'https://lh3/w.jpg', 1, 1, 0, null, 1, '222'],
      ['gaia.l.a', 1, 'Old', 'old@gmail.com', '', 1, 1, 0, null, 1, '333', null, null, null, 1],
      ['something-else'],
    ],
  ]);
  assert.deepEqual(parseListAccounts(")]}'\n" + body), [
    { email: 'me@gmail.com', name: 'Me Personal', photo: 'https://lh3/p.jpg', index: 0, signedOut: false, source: 'google' },
    { email: 'me@company.com', name: 'Me Work', photo: 'https://lh3/w.jpg', index: 1, signedOut: false, source: 'google' },
    { email: 'old@gmail.com', name: 'Old', photo: '', index: null, signedOut: true, source: 'google' },
  ]);
  assert.deepEqual(parseListAccounts('["gaia.l.a.r",[]]'), []);
});

test('mergeAccounts keeps manual accounts Google does not report', () => {
  const previous = [
    { email: 'a@x.com', index: 0, source: 'google' },
    { email: 'm@x.com', index: 3, source: 'manual' },
    { email: 'b@x.com', index: 1, source: 'manual' },
  ];
  const discovered = [{ email: 'b@x.com', index: 0, source: 'google' }];
  assert.deepEqual(mergeAccounts(previous, discovered), [
    { email: 'b@x.com', index: 0, source: 'google' },
    { email: 'm@x.com', index: 3, source: 'manual' },
  ]);
});
