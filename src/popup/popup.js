import { accountLabel } from '../lib/accounts.js';
import { getAccounts, getSettings, updateSettings } from '../lib/storage.js';
import { findPin, GOOGLE_DOMAIN, hostMatches, hostOf } from '../lib/url.js';
import { accountOption, avatar } from '../ui/avatar.js';

const $ = (id) => document.getElementById(id);

let tab = null;

async function send(message) {
  const response = await chrome.runtime.sendMessage(message);
  $('error').hidden = response?.ok !== false;
  $('error').textContent = response?.error || '';
  return response;
}

function renderAccounts(settings, accounts) {
  const list = $('accounts');
  list.replaceChildren();
  $('no-accounts').hidden = accounts.length > 0;

  for (const account of accounts) {
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = account.index === null;
    button.setAttribute('aria-pressed', String(settings.defaultAccount === account.email));

    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = accountLabel(account, settings.labels);
    const email = document.createElement('span');
    email.className = 'email';
    email.textContent = account.email;
    who.append(email);

    const index = document.createElement('span');
    index.className = 'index';
    index.textContent = account.index === null ? 'signed out' : `#${account.index}`;
    index.title = 'authuser index';

    button.append(avatar(account, settings.labels), who, index);
    button.addEventListener('click', () =>
      send({ type: 'setDefaultAccount', email: account.email, tabId: tab?.id, url: tab?.url }),
    );

    const item = document.createElement('li');
    item.append(button);
    list.append(item);
  }
}

function renderSite(settings, accounts) {
  const host = hostOf(tab?.url);
  const inherited = host ? findPin(host, settings.pins) : null;
  $('site').hidden = !host || !(hostMatches(host, GOOGLE_DOMAIN) || inherited);
  if ($('site').hidden) return;

  $('site-domain').textContent = host;
  const exact = settings.pins.find((pin) => pin.domain === host);
  const select = $('site-pin');
  select.replaceChildren(new Option('Not pinned — use active account', ''));
  const known = new Set(accounts.map((a) => a.email));
  for (const account of accounts) select.append(accountOption(account, settings.labels));
  if (exact && !known.has(exact.account)) select.append(new Option(`${exact.account} (unknown)`, exact.account));
  select.value = exact?.account || '';

  if (inherited && inherited !== exact) {
    $('site-hint').textContent = `Currently pinned via ${inherited.domain} to ${inherited.account}.`;
  } else if (exact) {
    $('site-hint').textContent = `Always opens as ${exact.account}, even if you switch in Google.`;
  } else {
    $('site-hint').textContent = 'Pin to always use one account on this site.';
  }
}

async function render() {
  const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
  $('enabled').checked = settings.enabled;
  renderAccounts(settings, accounts);
  renderSite(settings, accounts);
}

$('site-pin').addEventListener('change', (event) =>
  send({ type: 'setPin', domain: hostOf(tab.url), email: event.target.value || null, tabId: tab.id, url: tab.url }),
);
$('enabled').addEventListener('change', (event) => updateSettings({ enabled: event.target.checked }));
$('refresh').addEventListener('click', () => send({ type: 'refreshAccounts' }));
$('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
chrome.storage.onChanged.addListener(render);

[tab] = await chrome.tabs.query({ active: true, currentWindow: true });
await render();
send({ type: 'refreshAccounts' });
